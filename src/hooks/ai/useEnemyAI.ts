import { useCallback } from 'react';
import { Enemy, EnemyState, EnemyType } from '../../types';
import { syncCaravanState } from '../../utils/caravanAndTerritory';
import { UseEnemyAIParams } from './types';
import { resolvePlayerStatusAndEnvironment } from './aiTurnEnvironment';
import { processFollowerTurn } from './useFollowerAI';
import { processTownGuardTurn } from './useTownGuardAI';
import { processHostileTurn } from './useHostileAI';
import { resolveCivilianNpcTurns } from './useCivilianAI';
import { emitAggregatedDamageFloater, checkTacticalCaravanVictory } from './aiCombatAggregator';
import { appendBoundedLogs } from '../../utils/logBuffer';
import { ChunkBackgroundCache } from '../../canvas/chunkBackgroundCache';
import { QuestEngine } from '../../engine/quests';
import { scheduleTurnActors } from './turnScheduler';
import {
  getRunRngState,
  setRunRngState,
  nextRunInt,
  runChance,
} from '../../engine/rules/DeterministicRng';
import {
  isLuggageFollower,
  isLuggageBoss,
  isLuggageBossSubdued,
  subdueLuggageBossToCompanion,
  LUGGAGE_LOW_HP_RATIO,
} from '../../utils/luggageCompanion';
import { processFollowerPassiveRegenAndAutoHeal } from '../../utils/followerCare';
import { applyPlayerXpAndLevelUps } from '../../utils/levelUp';

export function useEnemyAI({
  setGameState,
  playSound,
  hasEquippedTrait,
}: UseEnemyAIParams) {

  // Pathfinding and AI solver for dungeon monsters, followers, guards, and Overworld villagers
  const executeEnemiesTurn = useCallback((px: number, py: number) => {
    setGameState((prev) => {
      try {
        if (prev.rngState !== undefined) {
          setRunRngState(prev.rngState);
        }
        // 1. Resolve Player Status Effects, Environment, Weather, Seasons, and Roaming Monster Spawns
        const envRes = resolvePlayerStatusAndEnvironment(prev, px, py, hasEquippedTrait);
      let {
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
        nextElementalFields,
        mapModifications
      } = envRes;

      let nextMap = prev.map;
      if (mapModifications && mapModifications.length > 0) {
        nextMap = prev.map.map((row) => [...row]);
        for (const mod of mapModifications) {
          if (nextMap[mod.y] && nextMap[mod.y][mod.x] !== undefined) {
            nextMap[mod.y][mod.x] = mod.newTile;
          }
        }
      }

      let nextCaravanTravel = prev.caravanTravel;
      let nextDefeatedCounts = prev.defeatedEnemiesCount ? { ...prev.defeatedEnemiesCount } : {};
      let nextQuests = prev.quests;
      let nextArmor = prev.equippedArmor;
      let nextHelmet = prev.equippedHelmet;
      let nextGloves = prev.equippedGloves;
      let nextBoots = prev.equippedBoots;
      let nextShield = prev.equippedShield;
      let nextNpcs = prev.npcs ? [...prev.npcs] : [];
      let nextFollowers = prev.followers ? prev.followers.map(f => ({ ...f })) : [];
      const nextTraps = prev.traps ? [...prev.traps] : [];

      // 2. Sync Caravan and Roaming Merchants
      const caravanState = syncCaravanState(prev, nextTimeVal, nextNpcs, nextEnemies);
      nextNpcs = caravanState.npcs;
      nextEnemies = caravanState.enemies;

      // 3. Tavern Brawl Random Encounters
      const nextTurnsPlayed = updatedStats.turnsPlayed;
      if (prev.isOverworld && nextTurnsPlayed % 160 === 0 && runChance(0.15)) {
        const eventId = nextRunInt(0, 4);
        if (eventId === 0) {
          const brawlX = nextRunInt(20, 24);
          const brawlY = nextRunInt(4, 6);
          nextEnemies.push({
            id: `brawler_${nextTurnsPlayed}_${brawlX}_${brawlY}`,
            name: "Drunk Brawler (Bandit)",
            char: "B",
            color: "#f43f5e",
            type: EnemyType.Bandit,
            hp: 20,
            maxHp: 20,
            atk: 4,
            def: 1,
            x: brawlX,
            y: brawlY,
            state: EnemyState.Chasing,
            isElite: false,
            patrolPath: [],
            patrolIndex: 0,
            debuffs: [],
            speed: 1.0,
            range: 1
          });
          staticLogs.push(`🍺 EVENT: A loud brawling fight breaks out at the Inn Tavern! Angry drunkards take to the floor!`);
        }
      }

      // 4. Enemy, Follower & Town Guard Action Processing
      const updatedEnemiesList: Enemy[] = [];
      const nextLootPiles = [...(prev.lootPiles || [])];
      let incomingPlayerDamage = 0;
      let incomingPlayerHits = 0;
      let hadPlayerCrit = false;
      let hadPlayerBrace = false;
      let lastAttackerX: number | undefined = undefined;
      let lastAttackerY: number | undefined = undefined;

      // Helper to apply damage to an enemy and synchronously update both nextEnemies, updatedEnemiesList, and followers
      const applyDamageToEnemy = (target: Enemy, damage: number): boolean => {
        if (target.isFollower && isLuggageFollower(target)) {
          target.hp = Math.max(1, target.hp - damage);
          const ne = nextEnemies.find(item => item.id === target.id);
          if (ne) ne.hp = target.hp;
          const ue = updatedEnemiesList.find(item => item.id === target.id);
          if (ue) ue.hp = target.hp;
          const fol = nextFollowers.find(f => f.id === target.followerId || (Boolean(target.id) && Boolean(f.id) && target.id.includes(f.id)));
          if (fol) {
            fol.hp = Math.max(1, target.hp);
          }
          if (target.hp <= Math.max(1, Math.floor((target.maxHp || 140) * LUGGAGE_LOW_HP_RATIO)) && target.state !== EnemyState.Retreating) {
            target.state = EnemyState.Retreating;
            if (ne) ne.state = EnemyState.Retreating;
            if (ue) ue.state = EnemyState.Retreating;
            staticLogs.push(`🧳💨 [LUGGAGE FLEEING]: Rattled by heavy blows, The Luggage snaps shut and bolts out of combat on a blur of tiny legs!`);
          }
          return false; // The Luggage cannot die
        }

        const nextHp = target.hp - damage;
        if (isLuggageBoss(target) && isLuggageBossSubdued({ ...target, hp: nextHp })) {
          const subdued = subdueLuggageBossToCompanion(target, nextFollowers, updatedStats.level);
          if (subdued) {
            nextFollowers.push(subdued.follower);
            staticLogs.push(subdued.logText);
            const lvlRes = applyPlayerXpAndLevelUps(
              { ...updatedStats, hp: playerHp, mp: playerMp },
              subdued.xpReward
            );
            updatedStats = lvlRes.nextStats;
            playerHp = lvlRes.nextStats.hp;
            playerMp = lvlRes.nextStats.mp;
            if (lvlRes.levelsGained > 0) {
              staticLogs.push(...lvlRes.levelUpLogs);
              playSound('levelUp');
            }
            const ueIndex = updatedEnemiesList.findIndex(item => item.id === target.id);
            if (ueIndex !== -1) {
              updatedEnemiesList[ueIndex] = subdued.allyEnemy;
            }
            const neIdx = nextEnemies.findIndex(item => item.id === target.id);
            if (neIdx !== -1) {
              nextEnemies[neIdx] = subdued.allyEnemy;
            }
            target.hp = subdued.allyEnemy.hp;
            return false;
          }
        }

        target.hp = nextHp;
        const ne = nextEnemies.find(item => item.id === target.id);
        if (ne) ne.hp = target.hp;
        const ueIndex = updatedEnemiesList.findIndex(item => item.id === target.id);
        if (ueIndex !== -1) {
          updatedEnemiesList[ueIndex].hp = target.hp;
          if (target.hp <= 0) {
            updatedEnemiesList.splice(ueIndex, 1);
          }
        }
        if (target.isFollower) {
          const fol = nextFollowers.find(f => f.id === target.followerId || (Boolean(target.id) && Boolean(f.id) && target.id.includes(f.id)));
          if (fol) {
            fol.hp = target.hp;
          }
        }

        if (target.hp <= 0) {
          if (!target.isFollower && !target.isTownGuard) {
            const qProg = QuestEngine.getInstance().updateProgress(nextQuests, {
              type: target.isBoss ? 'defeat_boss' : 'kill_enemy',
              targetId: target.name || (target.type as string),
            });
            if (qProg.updatedQuests !== nextQuests) {
              nextQuests = qProg.updatedQuests;
            }
            if (qProg.logMessages.length > 0) {
              staticLogs.push(...qProg.logMessages);
            }
          }
          // Autonomous Skirmish & Combat Death: Leave corpse, blood splatter, and battlefield debris!
          const targetNameLower = (target.name || '').toLowerCase();
          const corpseColor = target.char === 'r' ? '#22c55e' :
                              target.char === 'S' || targetNameLower.includes('skeleton') ? '#38bdf8' :
                              target.isTownGuard ? '#3b82f6' :
                              '#94a3b8';
          const splatterColor = target.char === 'r' ? '#22c55e' :
                                target.char === 'S' || targetNameLower.includes('skeleton') ? '#38bdf8' :
                                '#dc2626';

          nextCorpses.push({
            id: `corpse_${target.id}_${nextTurnsPlayed}_${target.x}_${target.y}`,
            x: target.x,
            y: target.y,
            char: '%',
            color: corpseColor,
            name: `${target.name} (Fallen Combatant)`,
            type: target.isFollower ? 'follower' : target.isAnimal ? 'animal' : 'enemy',
          });
          nextSplatters.push({
            id: `splatter_skirmish_${target.id}_${nextTurnsPlayed}_${target.x}_${target.y}`,
            x: target.x,
            y: target.y,
            intensity: 3,
            color: splatterColor
          });

          // Drop battlefield debris / loot pile from clash
          const droppedGold = nextRunInt(3, 10);
          const factionScrap = target.faction === 'orc_clans' ? 'iron_scrap' :
                               target.faction === 'outlaw_bandits' ? 'lockpick_salvage' :
                               target.isAnimal ? 'raw_meat' : 'scrap_metal';
          nextLootPiles.push({
            id: `debris_${target.id}_${nextTurnsPlayed}_${target.x}_${target.y}`,
            x: target.x,
            y: target.y,
            gold: droppedGold,
            materials: [factionScrap],
            catalysts: [],
            equipment: []
          });
        } else if (target.hp <= Math.max(4, Math.round(target.maxHp * 0.25))) {
          // Wounded survivors from skirmishes can panic or surrender amidst the debris
          if (target.faction && target.state !== EnemyState.Fleeing && target.state !== EnemyState.Surrendered) {
            target.state = runChance(0.5) ? EnemyState.Surrendered : EnemyState.Fleeing;
            if (ne) ne.state = target.state;
            if (ueIndex !== -1) updatedEnemiesList[ueIndex].state = target.state;
          }
        }
        return target.hp <= 0;
      };

      const turnSchedule = scheduleTurnActors(
        {
          activeFoodBuff: nextFoodBuff,
          playerStats: updatedStats,
          playerTurnEnergy: prev.playerTurnEnergy,
        },
        nextEnemies
      );

      for (let i = 0; i < nextEnemies.length; i++) {
        let currentEnemy: Enemy | null = {
          ...nextEnemies[i],
          energy: turnSchedule.energiesByIndex[i] ?? 0,
        };
        if (currentEnemy.hp <= 0) {
          continue;
        }

        const actionCount = turnSchedule.actionCountsByIndex[i] ?? 1;
        if (actionCount <= 0) {
          nextEnemies[i] = currentEnemy;
          updatedEnemiesList.push(currentEnemy);
          continue;
        }

        for (let act = 0; act < actionCount; act++) {
          if (!currentEnemy || currentEnemy.hp <= 0) {
            break;
          }

          if (currentEnemy.isFollower) {
            // Process Follower Turn
            const folRes = processFollowerTurn({
              e: currentEnemy,
              i,
              px,
              py,
              prev,
              nextGuardsHostile,
              nextEnemies,
              updatedEnemiesList,
              updatedStats,
              nextDefeatedCounts,
              staticLogs,
              playSound,
              applyDamageToEnemy,
            });
            nextDefeatedCounts = folRes.nextDefeatedCounts;
            currentEnemy = folRes.e;
          } else if (currentEnemy.isTownGuard && !nextGuardsHostile) {
            // Process Town Guard Turn
            const guardRes = processTownGuardTurn({
              e: currentEnemy,
              i,
              px,
              py,
              prev,
              nextEnemies,
              updatedEnemiesList,
              nextDefeatedCounts,
              staticLogs,
              playSound,
              applyDamageToEnemy,
            });
            nextDefeatedCounts = guardRes.nextDefeatedCounts;
            currentEnemy = guardRes.e;
          } else {
            // Process Hostile Monster Turn
            const hostileRes = processHostileTurn({
              e: currentEnemy,
              i,
              px,
              py,
              playerHp,
              prev,
              nextGuardsHostile,
              nextEnemies,
              updatedEnemiesList,
              updatedStats,
              nextArmor,
              nextHelmet,
              nextGloves,
              nextBoots,
              nextShield,
              activeScars,
              updatedEffects,
              nextCaravanTravel,
              nextDefeatedCounts,
              incomingPlayerDamage,
              incomingPlayerHits,
              hadPlayerCrit,
              hadPlayerBrace,
              lastAttackerX,
              lastAttackerY,
              staticLogs,
              playSound,
              applyDamageToEnemy,
            });

            playerHp = hostileRes.playerHp;
            nextArmor = hostileRes.nextArmor;
            nextHelmet = hostileRes.nextHelmet;
            nextGloves = hostileRes.nextGloves;
            nextBoots = hostileRes.nextBoots;
            nextShield = hostileRes.nextShield;
            activeScars = hostileRes.activeScars;
            updatedEffects = hostileRes.updatedEffects;
            nextCaravanTravel = hostileRes.nextCaravanTravel;
            nextDefeatedCounts = hostileRes.nextDefeatedCounts;
            incomingPlayerDamage = hostileRes.incomingPlayerDamage;
            incomingPlayerHits = hostileRes.incomingPlayerHits;
            hadPlayerCrit = hostileRes.hadPlayerCrit;
            hadPlayerBrace = hostileRes.hadPlayerBrace;
            lastAttackerX = hostileRes.lastAttackerX;
            lastAttackerY = hostileRes.lastAttackerY;

            currentEnemy = hostileRes.e;
          }

          if (currentEnemy) {
            nextEnemies[i] = currentEnemy;
          }
        }

        if (currentEnemy && currentEnemy.hp > 0) {
          updatedEnemiesList.push(currentEnemy);
        }
      }

      nextEnemies = updatedEnemiesList;

      // 4b. Follower Passive Regeneration & Low-HP Auto-Heal Consumables
      const followerCareRes = processFollowerPassiveRegenAndAutoHeal(
        nextFollowers,
        nextEnemies,
        nextTurnsPlayed
      );
      nextFollowers = followerCareRes.nextFollowers;
      nextEnemies = followerCareRes.nextEnemies;
      if (followerCareRes.logs.length > 0) {
        staticLogs.push(...followerCareRes.logs);
      }
      if (followerCareRes.floaters.length > 0 && typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
        followerCareRes.floaters.forEach((fl) => {
          window.dispatchEvent(new CustomEvent('spawn-game-effect', { detail: fl }));
        });
      }

      // 5. Aggregated Incoming Combat Floater Dispatch
      emitAggregatedDamageFloater({
        px,
        py,
        incomingPlayerDamage,
        incomingPlayerHits,
        hadPlayerCrit,
        hadPlayerBrace,
        lastAttackerX,
        lastAttackerY
      });

      // 6. NPC & Civilian Schedule & Routine Movement
      nextNpcs = resolveCivilianNpcTurns({
        nextNpcs,
        nextEnemies,
        updatedEnemiesList,
        prev,
        px,
        py,
        nextGuardsHostile,
        staticLogs,
        applyDamageToEnemy
      });

      // 7. Tactical Caravan Combat Victory Check
      const caravanVictory = checkTacticalCaravanVictory(
        nextCaravanTravel,
        nextEnemies,
        updatedStats,
        staticLogs,
        playSound
      );
      nextCaravanTravel = caravanVictory.nextCaravanTravel;
      updatedStats = caravanVictory.updatedStats;
      const restoredOverworld = caravanVictory.savedOverworldState;

      // 8. Format Game Event Logs
      let finalLogs = prev.logs;
      if (staticLogs.length > 0) {
        const formattedLogs = staticLogs.map((text, idx) => ({
          id: `ai_log_${Date.now()}_${idx}_${nextRunInt(1000, 9999)}`,
          text,
          type: 'system' as const,
          timestamp: 'TURN'
        }));
        finalLogs = appendBoundedLogs(prev.logs, formattedLogs, 200);
      }

      if (restoredOverworld) {
        ChunkBackgroundCache.getInstance().invalidate();
      }

      return {
        ...prev,
        map: restoredOverworld ? restoredOverworld.map : nextMap,
        levelWidth: restoredOverworld?.levelWidth || (restoredOverworld ? (restoredOverworld.map[0]?.length || 64) : prev.levelWidth),
        levelHeight: restoredOverworld?.levelHeight || (restoredOverworld ? (restoredOverworld.map.length || 40) : prev.levelHeight),
        elementalFields: nextElementalFields || prev.elementalFields || [],
        ...gmStateUpdates,
        ...(restoredOverworld ? {
          discovered: restoredOverworld.discovered,
          visible: restoredOverworld.visible,
          enemies: restoredOverworld.enemies,
          dungeonProps: restoredOverworld.dungeonProps,
          corpses: restoredOverworld.corpses || [],
          bloodSplatters: restoredOverworld.bloodSplatters || [],
          lootPiles: restoredOverworld.lootPiles || [],
          playerX: restoredOverworld.playerX,
          playerY: restoredOverworld.playerY,
          currentChunkX: restoredOverworld.currentChunkX,
          currentChunkY: restoredOverworld.currentChunkY,
        } : {
          corpses: nextCorpses,
          bloodSplatters: nextSplatters,
          lootPiles: nextLootPiles,
          enemies: nextEnemies,
        }),
        isBraced: false,
        equippedArmor: nextArmor,
        equippedHelmet: nextHelmet,
        equippedGloves: nextGloves,
        equippedBoots: nextBoots,
        equippedShield: nextShield,
        defeatedEnemiesCount: nextDefeatedCounts,
        quests: nextQuests,
        gameTime: nextTimeVal,
        weather: nextWeather,
        season: nextSeason,
        townReputation: nextRep,
        areGuardsHostile: nextGuardsHostile,
        lastRestockTime: nextRestockTime,
        merchantGold: merchantGoldUpdate,
        merchantStock: merchantStockUpdate,
        activeFoodBuff: nextFoodBuff,
        caravanTravel: nextCaravanTravel,
        followers: nextFollowers.filter(f => f && (f.hp > 0 || isLuggageFollower(f))),
        npcs: nextNpcs,
        traps: nextTraps,
        logs: finalLogs,
        rngState: getRunRngState(),
        playerTurnEnergy: turnSchedule.nextPlayerTurnEnergy,
        playerStats: {
          ...updatedStats,
          hp: Math.max(0, playerHp),
          mp: Math.min(updatedStats.maxMp, Math.max(0, playerMp)),
          scars: activeScars,
          activeEffects: updatedEffects,
        },
      };
    } catch (err: any) {
      console.error("Enemy AI Runtime Error in executeEnemiesTurn:", err);
      const errObj = err instanceof Error ? err : new Error(String(err));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('show-error-gump', {
          detail: {
            error: errObj,
            context: `Enemy AI Turn Resolution at (${px}, ${py}) with ${prev.enemies.length} active entities`
          }
        }));
      }
      return prev;
    }
    });
  }, [setGameState, hasEquippedTrait]);

  return {
    executeEnemiesTurn,
  };
}
