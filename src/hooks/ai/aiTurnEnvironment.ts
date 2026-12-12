import {
  GameState,
  Enemy,
  EnemyState,
  EnemyType,
  TileType,
  PlayerEffect
} from '../../types';
import { LEVEL_WIDTH, LEVEL_HEIGHT } from '../../utils/gameUtils';
import { getEnemyTemplate } from '../../utils/dungeon';
import { SpawnTableRegistry } from '../../engine/entities/SpawnTable';
import { tickActiveGMStoryteller } from '../../utils/gmStoryteller';
import { getGMPointOfInterestNudge } from '../../utils/gmNarrator';
import { getCompanionAdvice } from '../../utils/companionAdvice';
import { BIOME_VALID_WEATHERS, getValidWeatherForBiome } from '../../utils/weatherEngine';
import { isPlayerInvincible } from '../../utils/invincibility';
import { advanceElementalPropagation } from '../../utils/elemental';
import { SeasonEngine } from '../../engine/environment/SeasonEngine';
import { isLuggageFollower, tryTriggerLuggageBossEvent } from '../../utils/luggageCompanion';
import { TurnEnvironmentResult, FoodBuff } from './types';
import { nextRunInt, nextRunRandom, runChance } from '../../engine/rules/DeterministicRng';

function safeDispatchEffect(detail: any) {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    const ev = new CustomEvent('spawn-game-effect', { detail });
    window.dispatchEvent(ev);
  }
}

export function resolvePlayerStatusAndEnvironment(
  prev: GameState,
  px: number,
  py: number,
  hasEquippedTrait: (gs: GameState, traitKey: string) => boolean
): TurnEnvironmentResult {
  let nextEnemies = [...prev.enemies];
  let playerHp = prev.playerStats.hp;
  let playerMp = prev.playerStats.mp;
  const staticLogs: string[] = [];
  const updatedStats = { ...prev.playerStats, turnsPlayed: prev.playerStats.turnsPlayed + 1 };

  // Process Player Status Effects (Active Effects)
  const nextActiveEffects = prev.playerStats.activeEffects ? [...prev.playerStats.activeEffects] : [];
  const updatedEffects: PlayerEffect[] = [];

  for (const eff of nextActiveEffects) {
    const turnsLeft = eff.turnsRemaining - 1;

    // Ticking effect values
    if (eff.damagePerTurn) {
      let tickDmg = eff.damagePerTurn;
      if (isPlayerInvincible(prev, prev.playerStats)) {
        tickDmg = 0;
      } else {
        if (prev.factionTerritories?.['swamp_of_whispers']?.controller === prev.faction) {
          tickDmg = Math.max(1, tickDmg - 3);
        }
        playerHp = Math.max(0, playerHp - tickDmg);
        staticLogs.push(`🤢 You suffer -${tickDmg} toxic damage from ${eff.name}.`);
        safeDispatchEffect({ x: px, y: py, text: `-${tickDmg} Poison`, type: 'dmg' });
      }
    }
    if (eff.healPerTurn) {
      if (playerHp < updatedStats.maxHp) {
        const actualHeal = Math.min(eff.healPerTurn, updatedStats.maxHp - playerHp);
        playerHp = Math.min(updatedStats.maxHp, playerHp + eff.healPerTurn);
        if (eff.healPerTurn >= 5 || updatedStats.turnsPlayed % 5 === 0 || turnsLeft === 1) {
          staticLogs.push(`✨ You heal +${actualHeal} HP from ${eff.name}.`);
          safeDispatchEffect({ x: px, y: py, text: `+${actualHeal} HP`, type: 'heal' });
        }
      }
    }

    if (turnsLeft > 0) {
      updatedEffects.push({
        ...eff,
        turnsRemaining: turnsLeft
      });
    } else {
      staticLogs.push(`✨ [EFFECT EXPIRED]: Your ${eff.name} effect has expired.`);
    }
  }

  let nextFoodBuff: FoodBuff | undefined = prev.activeFoodBuff;
  if (nextFoodBuff) {
    if (nextFoodBuff.turnsRemaining <= 1) {
      nextFoodBuff = undefined;
      staticLogs.push(`🍴 [BUFF EXPIRED]: Your culinary buff "${prev.activeFoodBuff?.name}" has expired.`);
    } else {
      nextFoodBuff = {
        ...nextFoodBuff,
        turnsRemaining: nextFoodBuff.turnsRemaining - 1
      };
    }
  }
  const activeScars = updatedStats.scars ? [...updatedStats.scars] : [];

  // Crimson Heart Relic regeneration check (batched to 20 HP per 10 turns)
  if (updatedStats.relics?.includes('crimson_heart') && playerHp > 0 && playerHp < updatedStats.maxHp) {
    if (updatedStats.turnsPlayed % 10 === 0) {
      const healAmt = Math.min(20, updatedStats.maxHp - playerHp);
      playerHp = Math.min(updatedStats.maxHp, playerHp + 20);
      staticLogs.push(`❤️ [CRIMSON HEART]: A concentrated surge of blood magic pulses from your Sanctum Relic, restoring +${healAmt} HP!`);
      safeDispatchEffect({ x: px, y: py, text: `+${healAmt} HP`, type: 'heal' });
    }
  }

  // Passive Mana (MP) Meditation & Mental Recovery (1 MP every 8 turns, scaled faster with Intelligence)
  const intStat = updatedStats.int || 10;
  const mpRegenInterval = Math.max(4, 10 - Math.floor((intStat - 10) / 4));
  if (playerMp < updatedStats.maxMp && updatedStats.turnsPlayed % mpRegenInterval === 0) {
    playerMp = Math.min(updatedStats.maxMp, playerMp + 1);
    if (updatedStats.turnsPlayed % (mpRegenInterval * 4) === 0) {
      safeDispatchEffect({ x: px, y: py, text: `+1 MP 💧`, type: 'heal' });
    }
  }

  const currentRep = prev.townReputation !== undefined ? prev.townReputation : 100;
  let nextRep = currentRep;
  if (currentRep < 100) {
    nextRep = Math.min(100, currentRep + 0.35);
  }
  let nextGuardsHostile = prev.areGuardsHostile !== undefined ? prev.areGuardsHostile : false;
  if (nextGuardsHostile && nextRep >= 100) {
    nextGuardsHostile = false;
    staticLogs.push(`⚖️ [TOWN NOTICE]: Your crimes have been pardoned over time. The town guards are no longer hostile.`);
  }

  // Instant Death Aura - Sandbox Tweak
  if (typeof window !== 'undefined' && (window as any).arenaDeathAuraActive) {
    nextEnemies = nextEnemies.filter((e) => {
      const dist = Math.abs(e.x - px) + Math.abs(e.y - py);
      if (dist <= 2 && !e.isFollower && !e.isTownGuard) {
        staticLogs.push(`⚡ DEATH AURA: ${e.name} was smitten dead instantly!`);
        safeDispatchEffect({ x: e.x, y: e.y, text: "Smite!", type: 'dmg' });
        return false;
      }
      return true;
    });
  }

  const nextCorpses = (prev.corpses || [])
    .map((c) => {
      const turns = (c.decayTurns !== undefined ? c.decayTurns : 70) - 1;
      return { ...c, decayTurns: turns };
    })
    .filter((c) => c.decayTurns > 0);
  const nextSplatters = (prev.bloodSplatters || [])
    .map((spl, idx) => {
      const curIntensity = typeof spl.intensity === 'number' ? spl.intensity : 2;
      const id = spl.id || `splatter_${spl.x}_${spl.y}_${idx}`;
      if (runChance(0.04)) {
        return { ...spl, id, intensity: curIntensity - 1 };
      }
      return { ...spl, id, intensity: curIntensity };
    })
    .filter((spl) => spl.intensity > 0);

  let timeCost = 4;
  if (prev.isOverworld) {
    if (hasEquippedTrait(prev, 'SWAMP_GLIDE') && prev.biome === 'swamp') {
      timeCost = 2;
    } else if (hasEquippedTrait(prev, 'DESERT_IMMUNITY') && prev.biome === 'desert') {
      timeCost = 2;
    } else if (hasEquippedTrait(prev, 'STALLION_SPEED')) {
      timeCost = 3;
    }
  }
  const nextTimeVal = (prev.gameTime + timeCost) % 1440;

  const lastRestock = prev.lastRestockTime !== undefined ? prev.lastRestockTime : 480;
  let nextRestockTime = lastRestock;
  let merchantGoldUpdate = prev.merchantGold ? { ...prev.merchantGold } : {};
  let merchantStockUpdate = prev.merchantStock ? { ...prev.merchantStock } : {};

  let restockDiff = 0;
  if (nextTimeVal >= lastRestock) {
    restockDiff = nextTimeVal - lastRestock;
  } else {
    restockDiff = (1440 - lastRestock) + nextTimeVal;
  }
  if (restockDiff >= 300) {
    nextRestockTime = nextTimeVal;
    merchantGoldUpdate = {};
    merchantStockUpdate = {};
  }

  let gmStateUpdates: Partial<GameState> = {};
  if (prev.gmAutonomousWeather ?? true) {
    const gmRes = tickActiveGMStoryteller(prev);
    if (gmRes.didIntervene) {
      if (gmRes.logMessages && gmRes.logMessages.length > 0) {
        gmRes.logMessages.forEach(msg => staticLogs.push(msg.text));
      } else if (gmRes.logMessage) {
        staticLogs.push(gmRes.logMessage.text);
      }
    }
    if (gmRes.stateUpdates) {
      gmStateUpdates = gmRes.stateUpdates;
    }
    if (gmRes.effectSpawn) {
      safeDispatchEffect(gmRes.effectSpawn);
    }
  }

  let nextWeather = prev.weather;
  const currentBiome = prev.biome || 'forest';
  if (prev.isOverworld && (prev.gmAutonomousWeather ?? true) && updatedStats.turnsPlayed > 0 && updatedStats.turnsPlayed % (prev.gmWeatherInterval || 120) === 0) {
    const allowedWeathers = BIOME_VALID_WEATHERS[currentBiome] || BIOME_VALID_WEATHERS.forest;
    const candidates = allowedWeathers.filter(w => w !== prev.weather);
    const randomWeather = candidates.length > 0 
      ? candidates[nextRunInt(0, candidates.length - 1)]
      : allowedWeathers[0];
    nextWeather = randomWeather;
    
    const wLabel = nextWeather === 'clear' ? '☀️ Clear Skies'
                 : nextWeather === 'rainy' ? '🌧️ Pouring Rain & Storms'
                 : nextWeather === 'foggy' ? '🌫️ Dense Fog'
                 : nextWeather === 'snowy' ? '❄️ Gentle Snow'
                 : nextWeather === 'sandstorm' ? '🌪️ Swirling Sandstorm'
                 : '🌨️ Frostbite Blizzard';
                 
    const ritualNames: Record<string, string> = {
      clear: '☀️ Divine Solar Cleansing Ritual',
      rainy: '🌧️ Cosmic Torrent Storm Calling',
      foggy: '🌫️ Ethereal Shadow-Weave Fog Chant',
      snowy: '❄️ Celestial Gentle Frostfall',
      sandstorm: '🌪️ Arid Great Dune Sandstorm',
      blizzard: '🌨️ Glacial Eternal Blizzard Channelling'
    };
    const rName = ritualNames[nextWeather] || 'Divine Weather Alteration';

    staticLogs.push(`🌌 SOVEREIGN GM RITUAL: The autonomous Game Master has invoked "${rName}"! The regional ${currentBiome.toUpperCase()} climate transitioned to ${wLabel}.`);
  } else if (prev.isOverworld && !prev.gmAutonomousWeather && updatedStats.turnsPlayed % (prev.gmWeatherInterval || 120) === 0) {
    const roll = nextRunRandom();
    if (currentBiome === 'desert') {
      nextWeather = roll > 0.70 ? 'sandstorm' : (roll > 0.50 ? 'foggy' : 'clear');
    } else if (currentBiome === 'tundra') {
      nextWeather = roll > 0.75 ? 'blizzard' : (roll > 0.40 ? 'snowy' : 'clear');
    } else if (currentBiome === 'swamp') {
      nextWeather = roll > 0.60 ? 'rainy' : (roll > 0.40 ? 'foggy' : 'clear');
    } else if (currentBiome === 'town') {
      nextWeather = roll > 0.70 ? 'rainy' : (roll > 0.45 ? 'foggy' : 'clear');
    } else {
      nextWeather = roll > 0.70 ? 'rainy' : (roll > 0.50 ? 'foggy' : 'clear');
    }
    nextWeather = getValidWeatherForBiome(currentBiome, nextWeather);

    if (nextWeather !== prev.weather) {
      const wLabel = nextWeather === 'clear' ? '☀️ Clear Skies'
                   : nextWeather === 'rainy' ? '🌧️ Pouring Rain & Storms'
                   : nextWeather === 'foggy' ? '🌫️ Dense Fog'
                   : nextWeather === 'snowy' ? '❄️ Gentle Snow'
                   : nextWeather === 'sandstorm' ? '🌪️ Swirling Sandstorm'
                   : '🌨️ Frostbite Blizzard';
      staticLogs.push(`☁️ The weather shifts! The area is now covered in ${wLabel}.`);
    }
  }

  const seasonEngine = SeasonEngine.getInstance();
  const nextSeason = seasonEngine.getSeasonForTurns(updatedStats.turnsPlayed);
  const transition = seasonEngine.checkTransition(prev.playerStats.turnsPlayed, updatedStats.turnsPlayed);

  if (transition) {
    staticLogs.push(transition.transitionMessage);
    safeDispatchEffect({ x: px, y: py, text: transition.vfxBadge, type: 'heal' });
  }

  const dehydration = seasonEngine.checkDehydrationTick(nextSeason, updatedStats.turnsPlayed, prev.isOverworld);
  if (dehydration.shouldDrain) {
    playerMp = Math.max(0, playerMp - 1);
    if (dehydration.message) {
      staticLogs.push(dehydration.message);
    }
    safeDispatchEffect({ x: px, y: py, text: `-1 MP (Heat) ☀️`, type: 'dmg' });
  }

  const hoursPrev = Math.floor(prev.gameTime / 60);
  const hoursNext = Math.floor(nextTimeVal / 60);
  if (hoursPrev !== hoursNext) {
    if (hoursNext === 18) {
      staticLogs.push(`🌇 Sunset approaches. The skies burn with warm amber twilight.`);
    } else if (hoursNext === 20) {
      staticLogs.push(`🌙 Night has fallen. Wilderness shadows grow deep, and town gates close.`);
    } else if (hoursNext === 4) {
      staticLogs.push(`🌅 Dawn rises with soft lavender hues. Light begins to bleed into the horizon.`);
    } else if (hoursNext === 6) {
      staticLogs.push(`☀️ Morning has arrived. A fresh day of overworld travel begins!`);
    }
  }

  if (prev.isOverworld && updatedStats.turnsPlayed > 0 && updatedStats.turnsPlayed % 55 === 22) {
    const nudgeMsg = getGMPointOfInterestNudge(prev.currentChunkX, prev.currentChunkY, updatedStats.turnsPlayed);
    if (nudgeMsg) {
      staticLogs.push(nudgeMsg);
    }
  }

  // Periodic Companion Tactical Bark
  if (prev.followers && prev.followers.length > 0 && updatedStats.turnsPlayed > 0 && updatedStats.turnsPlayed % 60 === 35) {
    const activeFol = prev.followers[0];
    const tempGs: GameState = { ...prev, playerStats: updatedStats };
    const advice = getCompanionAdvice(tempGs, activeFol);
    if (advice) {
      staticLogs.push(advice);
    }
  }

  // Roaming Monster Procedural Spawn Logic
  const pLevel = updatedStats.level || 1;
  const weaponVal = prev.currentWeapon ? Math.max(0, prev.currentWeapon.damage) : 0;
  const armorVal = (prev.equippedArmor?.defense || 0) + 
                   (prev.equippedHelmet?.defense || 0) + 
                   (prev.equippedGloves?.defense || 0) + 
                   (prev.equippedBoots?.defense || 0) + 
                   (prev.equippedShield?.defense || 0);

  const gearRating = weaponVal + armorVal;
  const totalStats = (updatedStats.str || 10) + 
                      (updatedStats.dex || 10) + 
                      (updatedStats.int || 10) + 
                      (updatedStats.cha || 10) + 
                      (updatedStats.lck || 10);
  const statExcess = Math.max(0, totalStats - 50);

  const gearBonusFactor = Math.max(0, gearRating - 4) * 0.03;
  const statBonusFactor = statExcess * 0.01;
  const levelBonusFactor = Math.max(0, pLevel - 1) * 0.05;

  const playerScaleCoeff = 1.0 + levelBonusFactor + gearBonusFactor + statBonusFactor;
  const atkScaleCoeff = 1.0 + (playerScaleCoeff - 1.0) * 0.35;

  const activeMonstersCount = nextEnemies.filter(e => !e.isFollower && !e.isTownGuard).length;
  const gmSpawnInterval = updatedStats.turnsPlayed > 300 ? 35 : 45;
  const maxActiveRoaming = updatedStats.turnsPlayed > 300 ? 8 : 6;

  if (updatedStats.turnsPlayed % gmSpawnInterval === 0 && activeMonstersCount < maxActiveRoaming) {
    let spawnedCoordinate: { x: number; y: number } | null = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      const dx = (runChance(0.5) ? 1 : -1) * nextRunInt(20, 30);
      const dy = (runChance(0.5) ? 1 : -1) * nextRunInt(20, 30);
      const rx = px + dx;
      const ry = py + dy;

      if (rx >= 0 && rx < LEVEL_WIDTH && ry >= 0 && ry < LEVEL_HEIGHT) {
        const levelTile = prev.map[ry]?.[rx];
        const isBlocked = nextEnemies.some(e => e.x === rx && e.y === ry) || (px === rx && py === ry);
        if (!isBlocked && (levelTile === TileType.Floor || levelTile === TileType.Grass || levelTile === TileType.Path)) {
          spawnedCoordinate = { x: rx, y: ry };
          break;
        }
      }
    }

    if (spawnedCoordinate) {
      const curDepth = prev.playerStats.depth || 1;
      const roll = nextRunRandom();
      let spawnedType = EnemyType.Rat;
      if (roll < 0.08) {
        spawnedType = EnemyType.LootGoblin;
      } else {
        const rolled = SpawnTableRegistry.rollEnemy('dungeon_standard', curDepth, 1, nextRunRandom);
        spawnedType = (rolled as EnemyType) || EnemyType.Rat;
      }

      const enemyTemplate = getEnemyTemplate(spawnedType);
      const isBoss = spawnedType === EnemyType.Otso || spawnedType === EnemyType.Louhi || spawnedType === EnemyType.IkuTurso;
      const hpMult = isBoss ? 2.8 : 1.0;
      const atkMult = isBoss ? 1.8 : 1.0;

      const enemyHpMultiplier = typeof window !== 'undefined' ? ((window as any).arenaEnemyHpMultiplier || 1.0) : 1.0;
      const enemyDmgMultiplier = typeof window !== 'undefined' ? ((window as any).arenaEnemyDamageMultiplier || 1.0) : 1.0;

      const newRoamingEnemy: Enemy = {
        id: `gm_spawned_${updatedStats.turnsPlayed}_${nextRunInt(1000, 9999)}`,
        x: spawnedCoordinate.x,
        y: spawnedCoordinate.y,
        type: spawnedType,
        name: isBoss ? `👑 Roaming ${enemyTemplate.name}` : `Roaming ${enemyTemplate.name}`,
        hp: Math.round(enemyTemplate.baseHp * playerScaleCoeff * hpMult * enemyHpMultiplier),
        maxHp: Math.round(enemyTemplate.baseHp * playerScaleCoeff * hpMult * enemyHpMultiplier),
        atk: Math.round(enemyTemplate.baseAtk * atkScaleCoeff * atkMult * enemyDmgMultiplier),
        def: Math.round((enemyTemplate.baseDef + (isBoss ? 3 : 0)) * Math.min(1.4, atkScaleCoeff)),
        range: enemyTemplate.range || 1,
        speed: enemyTemplate.speed || 1,
        color: enemyTemplate.color,
        char: enemyTemplate.char,
        state: EnemyState.Chasing,
        isElite: runChance(0.20) || isBoss,
        isBoss: isBoss,
        patrolPath: [{ x: spawnedCoordinate.x, y: spawnedCoordinate.y }],
        patrolIndex: 0,
        debuffs: []
      };

      nextEnemies.push(newRoamingEnemy);
      if (isBoss) {
        staticLogs.push(`🚨 [GM WARN]: The Game Master has spawned a roaming BOSS: ${enemyTemplate.name}! Defeat it for legendary drops!`);
      } else {
        staticLogs.push(`⚠️ [GM SYSTEM]: A hostile Roaming ${enemyTemplate.name} has spawned far away (20-30 tiles)! Adaptive scaling sets its HP to ${newRoamingEnemy.hp} due to your strength!`);
      }
    }
  }

  // 9.4 Decrement Guild Companion Expedition Quests
  if (prev.activeCompanionQuests && prev.activeCompanionQuests.length > 0) {
    const nextCompanionQuests = prev.activeCompanionQuests.map((quest) => {
      if (quest.durationTurns > 0) {
        const remaining = quest.durationTurns - 1;
        if (remaining === 0) {
          const folName = prev.followers?.find((f) => f && f.id === quest.followerId)?.name || 'Companion';
          staticLogs.push(`📬 [EXPEDITION COMPLETE]: ${folName} has returned from [${quest.title}]! Open the Guild tab to claim rewards.`);
        }
        return { ...quest, durationTurns: remaining };
      }
      return quest;
    });
    gmStateUpdates = {
      ...gmStateUpdates,
      activeCompanionQuests: nextCompanionQuests,
    };
  }

  // 9.5 Random Event: Angry Luggage Minor Boss Encounter (occurs until subdued as rare companion)
  if (updatedStats.turnsPlayed >= 80 && updatedStats.turnsPlayed % 60 === 0 && runChance(0.14)) {
    const lugEvent = tryTriggerLuggageBossEvent({
      followers: prev.followers,
      enemies: nextEnemies,
      playerX: px,
      playerY: py,
      map: prev.map,
      playerStats: updatedStats,
      chaosScore: prev.chaosScore,
      biome: prev.biome,
      caravanTravel: prev.caravanTravel,
    });
    if (lugEvent.spawned && lugEvent.enemy) {
      nextEnemies.push(lugEvent.enemy);
      if (lugEvent.logText) {
        staticLogs.push(lugEvent.logText);
      }
      safeDispatchEffect({ x: lugEvent.enemy.x, y: lugEvent.enemy.y, text: '🧳 ANGRY CHEST!', type: 'dmg' });
    }
  }

  // 10. Cellular Elemental Propagation (Fire spread, Ice freeze/melt, Gas deflagration, Steam, Shock)
  const elemRes = advanceElementalPropagation(prev, px, py);
  if (elemRes.playerDamage > 0) {
    playerHp = Math.max(0, playerHp - elemRes.playerDamage);
  }
  if (elemRes.entityDamages.length > 0) {
    for (const ed of elemRes.entityDamages) {
      const targetIdx = nextEnemies.findIndex((e) => e.id === ed.entityId);
      if (targetIdx !== -1) {
        const target = nextEnemies[targetIdx];
        const minHp = target.isFollower && isLuggageFollower(target) ? 1 : 0;
        nextEnemies[targetIdx] = {
          ...target,
          hp: Math.max(minHp, target.hp - ed.damage),
        };
      }
    }
  }
  for (const log of elemRes.logs) {
    staticLogs.push(log.text);
  }
  for (const fl of elemRes.floaters) {
    safeDispatchEffect(fl);
  }

  return {
    playerHp,
    playerMp,
    updatedStats,
    updatedEffects,
    nextFoodBuff,
    activeScars,
    nextWeather,
    nextSeason,
    nextTimeVal,
    nextRep,
    nextGuardsHostile,
    nextRestockTime,
    merchantGoldUpdate,
    merchantStockUpdate,
    nextCorpses,
    nextSplatters,
    gmStateUpdates,
    staticLogs,
    nextEnemies,
    nextElementalFields: elemRes.updatedFields,
    mapModifications: elemRes.mapModifications,
  };
}
