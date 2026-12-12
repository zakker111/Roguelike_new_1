/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback } from 'react';
import {
  Enemy,
  CraftedWeapon,
  CatalystType,
  OverworldChunk
} from '../types';
import { STARTING_WEAPON } from '../utils/spellsAndEquipment';
import { isPlayerInvincible } from '../utils/invincibility';
import { getEffectiveStats } from '../utils/scars';
import { COMBAT_FLAVOR_TEXTS, FALLBACK_FLAVORS } from '../data/combatFlavors';
import { checkBossPhaseEnrage } from '../utils/combatArchetypes';
import { formatGameTime } from '../utils/overworld';
import { getRandomRelicDraft } from '../utils/relics';
import { applyPlayerXpAndLevelUps } from '../utils/levelUp';
import { getUpdatedTerritoriesOnKill } from '../utils/caravanAndTerritory';
import { evaluateActiveOutpostCombat } from '../world/outposts';
import {
  UsePlayerAttackParams,
  calculatePlayerCombatHit,
  generateCombatLoot,
  incrementDefeatedEnemyCount,
  updateWeaponDurability,
  updateShieldDurability
} from './combat';
import { triggerSquadMoraleBreakOnLeaderDeath } from './ai/factionMorale';
import { ChunkBackgroundCache } from '../canvas/chunkBackgroundCache';
import { gameEventBus } from '../events/core/EventBus';
import { entityInterpolationManager } from '../canvas/entityInterpolationManager';
import { spriteAnimationManager } from '../canvas/spriteAnimationManager';
import { QuestEngine } from '../engine/quests';
import {
  setRunRngState,
  getRunRngState,
  nextRunInt,
  runChance,
} from '../engine/rules/DeterministicRng';
import {
  hasLuggageCompanion,
  isLuggageBoss,
  isLuggageBossSubdued,
  subdueLuggageBossToCompanion,
} from '../utils/luggageCompanion';

export type { UsePlayerAttackParams };

export function usePlayerAttack({
  gameState,
  setGameState,
  addLogMessage,
  playSound,
  selectedSpellId,
  interactWithFollower,
  setUnlawfulGuardTarget,
  setActiveRelicDraft,
  gameConfig
}: UsePlayerAttackParams) {
  const getCombatFlavorText = useCallback(
    (weapon: CraftedWeapon, enemyName: string, isCrit: boolean): string => {
      const base = weapon.baseType;
      const pool = COMBAT_FLAVOR_TEXTS[base] || FALLBACK_FLAVORS;
      const array = isCrit ? pool.crit : pool.normal;
      const index = nextRunInt(0, array.length - 1);
      return array[index].replace(/{name}/g, enemyName);
    },
    []
  );

  const performPlayerAttack = useCallback(
    (enemy: Enemy, index: number, pathPoints: { x: number; y: number }[]): boolean => {
      try {
        if (!enemy) return false;
        if (enemy.isFollower || (enemy.isCaptive && enemy.isFreed)) {
          interactWithFollower(enemy);
          return false;
        }

      const weapon = gameState.currentWeapon || STARTING_WEAPON;
      const stats = getEffectiveStats(gameState.playerStats);
      if (gameState.rngState !== undefined) {
        setRunRngState(gameState.rngState);
      }

      const hitCalc = calculatePlayerCombatHit(
        gameState,
        enemy,
        selectedSpellId,
        addLogMessage,
        playSound
      );
      if (!hitCalc) {
        return false;
      }

      const {
        isMagic,
        activeSpell,
        spentMp,
        finalDmg,
        rollCrit,
        comboTriggered,
        comboLog,
        comboEffectText,
        archetypeAdjLog,
        isPhased,
        thornsDmg
      } = hitCalc;
      let nextDebuffs = hitCalc.nextDebuffs;

      // Emit combat:attack event across Event Bus
      gameEventBus.emit('combat:attack', {
        attackerId: 'player',
        targetId: (enemy as any).id || String(enemy.name),
        isPlayerAttacker: true,
        rawDamage: finalDmg,
        isCrit: rollCrit,
      });

      // Trigger kinetic attack lunge and sprite attack animation
      const atkDx = enemy.x - gameState.playerX;
      const atkDy = enemy.y - gameState.playerY;
      let atkFacing: 'north' | 'south' | 'east' | 'west' = 'south';
      if (Math.abs(atkDx) >= Math.abs(atkDy)) {
        atkFacing = atkDx > 0 ? 'east' : 'west';
      } else {
        atkFacing = atkDy > 0 ? 'south' : 'north';
      }

      entityInterpolationManager.triggerAttackLunge('player', enemy.x, enemy.y, 180);
      spriteAnimationManager.setAnimationState('player', 'attack', atkFacing);

      // Spawns ballistic projectile for ranged weapons
      if ((weapon.range > 1 || pathPoints.length > 1) && Math.hypot(atkDx, atkDy) > 1.5) {
        const projEv = new CustomEvent('spawn-projectile', {
          detail: {
            startX: gameState.playerX,
            startY: gameState.playerY,
            targetX: enemy.x,
            targetY: enemy.y,
            color: isMagic ? '#a855f7' : '#f59e0b',
            projectileType: isMagic ? 'magic_bolt' : 'arrow',
            impactText: `-${finalDmg}${rollCrit ? ' CRIT!' : ''}`,
            impactType: rollCrit ? 'crit' : 'dmg',
          }
        });
        window.dispatchEvent(projEv);
      }

      if (isMagic) {
        playSound('spell');
      } else {
        playSound('slash');
      }

      if (archetypeAdjLog) {
        addLogMessage(archetypeAdjLog, 'info');
      }

      if (isPhased) {
        addLogMessage(
          `👻 [ETHEREAL PHASING]: ${enemy.name} shifted out of phase, evading your physical attack!`,
          'info'
        );
        playSound('bump');
        const ev = new CustomEvent('spawn-game-effect', {
          detail: { x: enemy.x, y: enemy.y, text: `👻 PHASE DODGE!`, type: 'heal' }
        });
        window.dispatchEvent(ev);
        return true;
      }

      if (thornsDmg > 0) {
        if (isPlayerInvincible(gameState, gameState.playerStats)) {
          addLogMessage(
            `🛡️ [GOD MODE]: ${enemy.name}'s spiked thorns shatter against your invulnerable shield! (0 damage)`,
            'info'
          );
        } else {
          setGameState((prev) => ({
            ...prev,
            playerStats: {
              ...prev.playerStats,
              hp: Math.max(0, prev.playerStats.hp - thornsDmg)
            }
          }));
          addLogMessage(
            `🛡️ [THORNS REFLECTION]: ${enemy.name}'s spiked hide reflects -${thornsDmg} HP back to you!`,
            'danger'
          );
          const ev = new CustomEvent('spawn-game-effect', {
            detail: {
              x: gameState.playerX,
              y: gameState.playerY,
              text: `-${thornsDmg} Thorns`,
              type: 'dmg'
            }
          });
          window.dispatchEvent(ev);
        }
      }

      if (rollCrit && weapon.materialUsed?.extraProperty === 'DRAGON_FORCE') {
        addLogMessage(`🔥 Crimson DragonScale sparks circular fire ring! Nearby targets crackle!`, 'craft');
      }

      if (comboTriggered) {
        addLogMessage(comboLog, 'craft');
        setTimeout(() => {
          const comboEvent = new CustomEvent('spawn-game-effect', {
            detail: {
              x: enemy.x,
              y: enemy.y,
              text: comboEffectText,
              type: 'heal'
            }
          });
          window.dispatchEvent(comboEvent);
        }, 100);
      }

      if (!comboTriggered) {
        if (isMagic && activeSpell.id === 'frostbite_lance') {
          const alreadyAfflicted = nextDebuffs.some((d) => d.type === CatalystType.Frost);
          if (!alreadyAfflicted) {
            nextDebuffs.push({
              type: CatalystType.Frost,
              turnsLeft: 3,
              damagePerTurn: 3
            });
            addLogMessage(`❄️ [FROSTBITE]: ${enemy.name} was encased in frost! (Slowed & Frost Debuff)`, 'info');
          }
        } else if (isMagic && activeSpell.id === 'pyroblast') {
          const alreadyAfflicted = nextDebuffs.some((d) => d.type === CatalystType.Fire);
          if (!alreadyAfflicted) {
            nextDebuffs.push({
              type: CatalystType.Fire,
              turnsLeft: 3,
              damagePerTurn: 4
            });
            addLogMessage(`🔥 [IGNITION]: ${enemy.name} caught fire! (Burning Debuff -4 HP/turn)`, 'danger');
          }
        } else if (weapon.catalystUsed) {
          const cat = weapon.catalystUsed;
          const alreadyAfflicted = nextDebuffs.some((d) => d.type === cat.type);
          if (!alreadyAfflicted) {
            nextDebuffs.push({
              type: cat.type,
              turnsLeft: 3,
              damagePerTurn: cat.type === CatalystType.Fire ? 4 : cat.type === CatalystType.Poison ? 3 : 2
            });
            addLogMessage(`✨ [CATALYST INFUSION]: Your weapon inflicted ${cat.type} on ${enemy.name}!`, 'info');
          }
        }
      }

      const flavor = getCombatFlavorText(weapon, enemy.name, rollCrit);
      addLogMessage(`${flavor} (Dealt ${finalDmg} damage${rollCrit ? ' CRITICAL!' : ''})`, 'combat');
      if (enemy.isSurrendered) {
        addLogMessage(`⚔️ [EXECUTION STRIKE]: You mercilessly cut down the defenseless, surrendered ${enemy.name}!`, 'danger');
      }

      const hitEvent = new CustomEvent('spawn-game-effect', {
        detail: {
          x: enemy.x,
          y: enemy.y,
          text: `-${finalDmg}${rollCrit ? ' CRIT!' : ''}`,
          type: rollCrit ? 'crit' : 'dmg',
          sourceX: gameState.playerX,
          sourceY: gameState.playerY,
          weaponType: weapon.type || weapon.baseType,
          element: isMagic ? (activeSpell?.element || activeSpell?.id) : weapon.catalystUsed?.type,
        }
      });
      window.dispatchEvent(hitEvent);

      const isGuard = enemy.isTownGuard;
      const guardWasAttacked = isGuard && !gameState.areGuardsHostile;

      let levelUpScheduled = false;

      setGameState((prev) => {
        let nextEnemies = [...prev.enemies];
        let nextLootPiles = prev.lootPiles ? [...prev.lootPiles] : [];
        let nextCorpses = prev.corpses ? [...prev.corpses] : [];
        let nextSplatters = prev.bloodSplatters ? [...prev.bloodSplatters] : [];
        let nextDefeatedCounts = prev.defeatedEnemiesCount;
        let nextQuests = prev.quests;
        const updatedLogs = [...prev.logs];

        let nextFollowers = prev.followers;

        const targetEnemyIndex = nextEnemies.findIndex((e) => e.id === enemy.id);
        if (targetEnemyIndex === -1) return prev;

        let updatedEnemy = {
          ...nextEnemies[targetEnemyIndex],
          hp: Math.max(0, nextEnemies[targetEnemyIndex].hp - finalDmg),
          debuffs: nextDebuffs
        };

        let gainedXp = 0;
        let extraXpGained = 0;
        let luggageRecruited = false;
        if (isLuggageBoss(updatedEnemy) && isLuggageBossSubdued(updatedEnemy) && !hasLuggageCompanion(nextFollowers)) {
          const subdued = subdueLuggageBossToCompanion(updatedEnemy, nextFollowers, prev.playerStats.level);
          if (subdued) {
            nextFollowers = [...nextFollowers, subdued.follower];
            nextEnemies[targetEnemyIndex] = subdued.allyEnemy;
            extraXpGained += subdued.xpReward;
            luggageRecruited = true;
            addLogMessage(subdued.logText, 'loot');
            playSound('victory');
            window.dispatchEvent(new CustomEvent('spawn-game-effect', {
              detail: { x: updatedEnemy.x, y: updatedEnemy.y, text: '🧳 TAMED!', color: '#fbbf24', type: 'heal' }
            }));
          }
        }

        if (!luggageRecruited && updatedEnemy.isBoss && updatedEnemy.hp > 0) {
          const enrageResult = checkBossPhaseEnrage(updatedEnemy);
          if (enrageResult.isEnragedNow && enrageResult.logMessage) {
            addLogMessage(enrageResult.logMessage, 'danger');
            playSound('roar');
            updatedEnemy = enrageResult.updatedEnemy;
          }
        }

        // Chain Lightning secondary arcs
        if (isMagic && activeSpell.id === 'chain_lightning') {
          const chainRadius = 3;
          const chainTargets = nextEnemies.filter(
            (e) =>
              e.id !== updatedEnemy.id &&
              !e.isFollower &&
              e.hp > 0 &&
              Math.abs(e.x - updatedEnemy.x) <= chainRadius &&
              Math.abs(e.y - updatedEnemy.y) <= chainRadius
          );

          chainTargets.slice(0, 2).forEach((chainEnemy) => {
            const chainDmg = Math.max(1, Math.floor(finalDmg * 0.65));
            chainEnemy.hp = Math.max(0, chainEnemy.hp - chainDmg);

            addLogMessage(`⚡ [CHAIN LIGHTNING]: Arc jolts to ${chainEnemy.name} for ${chainDmg} shock damage!`, 'combat');

            const arcEv = new CustomEvent('spawn-game-effect', {
              detail: {
                x: chainEnemy.x,
                y: chainEnemy.y,
                text: `⚡ -${chainDmg}`,
                type: 'dmg'
              }
            });
            window.dispatchEvent(arcEv);

            if (chainEnemy.hp <= 0) {
              const chainIdx = nextEnemies.findIndex((e) => e.id === chainEnemy.id);
              if (chainIdx !== -1) {
                nextEnemies.splice(chainIdx, 1);
                nextDefeatedCounts = incrementDefeatedEnemyCount(
                  nextDefeatedCounts,
                  chainEnemy.name,
                  chainEnemy.type as string,
                  !!chainEnemy.isBoss
                );
                const chainQuestProgress = QuestEngine.getInstance().updateProgress(nextQuests, {
                  type: chainEnemy.isBoss ? 'defeat_boss' : 'kill_enemy',
                  targetId: chainEnemy.name || (chainEnemy.type as string),
                });
                if (chainQuestProgress.updatedQuests !== nextQuests) {
                  nextQuests = chainQuestProgress.updatedQuests;
                }
                chainQuestProgress.logMessages.forEach((msg) => {
                  updatedLogs.push({
                    id: `quest_chain_${Date.now()}_${Math.random()}`,
                    text: msg,
                    type: 'loot',
                    timestamp: formatGameTime(prev.gameTime).timeStr,
                  });
                });
                const chainGold = nextRunInt(2, 7);
                nextLootPiles.push({
                  id: `loot_chain_${prev.playerStats.turnsPlayed}_${chainEnemy.id}`,
                  x: chainEnemy.x,
                  y: chainEnemy.y,
                  gold: chainGold,
                  materials: [],
                  catalysts: [],
                  equipment: []
                });
                updatedLogs.push({
                  id: `chain_kill_${prev.playerStats.turnsPlayed}_${chainEnemy.id}`,
                  text: `💀 ${chainEnemy.name} was electrocuted by the chain! (+15 XP)`,
                  type: 'loot',
                  timestamp: formatGameTime(prev.gameTime).timeStr
                });
                extraXpGained += 15;
              }
            }
          });
        }

        // Emit combat:damage event
        gameEventBus.emit('combat:damage', {
          attackerId: 'player',
          targetId: (enemy as any).id || String(enemy.name),
          damage: finalDmg,
          isCrit: rollCrit,
          absorbedDamage: 0,
          remainingTargetHp: Math.max(0, updatedEnemy.hp),
          isCancelled: false,
          cancel: () => {},
        });

        if (luggageRecruited) {
          // Converted Angry Luggage boss into ally companion already above
        } else if (updatedEnemy.hp <= 0) {
          const lootData = generateCombatLoot(prev, updatedEnemy, gameConfig);
          gainedXp = lootData.gainedXp;
          if (lootData.newCorpse) {
            nextCorpses.push(lootData.newCorpse);
          }
          nextSplatters.push(...lootData.splatters);
          nextLootPiles.push(lootData.newLootPile);
          updatedLogs.push(...lootData.extraLogs);
          addLogMessage(lootData.killLog, 'loot');

          // Emit combat:kill event
          gameEventBus.emit('combat:kill', {
            killerId: 'player',
            victimId: (enemy as any).id || String(enemy.name),
            victimName: enemy.name,
            isVictimBoss: Boolean(enemy.isBoss),
            xpAwarded: gainedXp,
            goldAwarded: lootData.newLootPile?.gold || 0,
          });

          const currentPrimaryIndexForSplice = nextEnemies.findIndex((e) => e.id === enemy.id);
          if (currentPrimaryIndexForSplice !== -1) {
            nextEnemies.splice(currentPrimaryIndexForSplice, 1);
          }
        } else {
          const currentPrimaryIndexForUpdate = nextEnemies.findIndex((e) => e.id === enemy.id);
          if (currentPrimaryIndexForUpdate !== -1) {
            nextEnemies[currentPrimaryIndexForUpdate] = updatedEnemy;
          }

          nextSplatters.push({
            id: `splatter_dmg_${prev.playerStats.turnsPlayed}_${updatedEnemy.id}`,
            x: updatedEnemy.x,
            y: updatedEnemy.y,
            intensity: runChance(0.5) ? 2 : 1,
            color: updatedEnemy.char === 'r' ? '#22c55e' : '#dc2626'
          });
        }

        gainedXp += extraXpGained;

        const nextWeapon = updateWeaponDurability(prev.currentWeapon, addLogMessage);
        const nextShield = updateShieldDurability(prev.equippedShield, addLogMessage);

        let nextExhaustion = prev.playerStats.exhaustion || 0;
        if (!isMagic && runChance(0.25)) {
          const vigorSaveChance = stats.dex * 0.015 + stats.str * 0.01;
          if (!runChance(vigorSaveChance)) {
            nextExhaustion = Math.min(100, nextExhaustion + 2);
            if (nextExhaustion >= 80 && (prev.playerStats.exhaustion || 0) < 80) {
              updatedLogs.push({
                id: `extreme_fatigue_${Date.now()}`,
                text: `⚠️ [CRITICAL EXHAUSTION]: Heavy weapon swings have pushed you to severe physical fatigue (${nextExhaustion}%)! Rest at a campsite or town tavern to recover.`,
                type: 'danger',
                timestamp: formatGameTime(prev.gameTime).timeStr
              });
            }
          }
        }

        const currentRep = prev.townReputation !== undefined ? prev.townReputation : 100;
        let nextRep = currentRep;
        let nextGuardsHostile = prev.areGuardsHostile !== undefined ? prev.areGuardsHostile : false;
        let nextChests = prev.chests;
        let updatedGold = prev.playerStats.gold;
        let nextOverworldChunks = prev.overworldChunks;

        if (enemy.isTownGuard) {
          let decrease = 25;
          if (updatedEnemy.hp <= 0) {
            decrease += 35;
          }
          nextRep = Math.max(0, currentRep - decrease);
        }

        if (guardWasAttacked) {
          nextGuardsHostile = true;
        }

        let nextFactionReputation = prev.factionReputation
          ? { ...prev.factionReputation }
          : { syndicate: 0, vanguard: 0, bandits: 0 };
        if (
          enemy.faction === 'syndicate' ||
          enemy.faction === 'vanguard' ||
          enemy.faction === 'bandits' ||
          enemy.faction === 'outlaw'
        ) {
          const repFaction =
            enemy.faction === 'outlaw' || enemy.faction === 'bandits' ? 'bandits' : enemy.faction;
          const curFacRep = nextFactionReputation[repFaction] ?? 0;
          let decrease = 20;
          if (updatedEnemy.hp <= 0) {
            decrease += 30;
          }
          const nextFacRep = Math.max(-100, curFacRep - decrease);
          nextFactionReputation[repFaction] = nextFacRep;

          updatedLogs.push({
            id: `faction_assault_${Date.now()}`,
            text: `⚠️ [REPUTATION FALLOUT]: Assaulting a member of the ${
              repFaction === 'syndicate'
                ? 'Moonshadow Syndicate'
                : repFaction === 'vanguard'
                ? 'Dawn Vanguard'
                : 'Rust-Raider Bandits'
            } reduced your standing by -${decrease}! (Standing: ${nextFacRep})`,
            type: 'danger',
            timestamp: formatGameTime(prev.gameTime).timeStr
          });
        }

        let nextFactionTerritories = prev.factionTerritories;
        if (updatedEnemy.hp <= 0 && prev.isOverworld) {
          const playerFaction =
            prev.faction === 'syndicate' || prev.faction === 'vanguard' ? prev.faction : 'neutral';
          const { territories, logText } = getUpdatedTerritoriesOnKill(
            prev.factionTerritories,
            prev.currentChunkX,
            prev.currentChunkY,
            playerFaction,
            updatedEnemy
          );
          nextFactionTerritories = territories;
          if (logText) {
            updatedLogs.push({
              id: `conquest_kill_${Date.now()}_${Math.random()}`,
              text: logText,
              type: 'info',
              timestamp: formatGameTime(prev.gameTime).timeStr
            });
          }
        }

        // Outpost Siege Assist & Combat Outcome Evaluation
        if (prev.isOverworld) {
          const currentChunkKey = `${prev.currentChunkX},${prev.currentChunkY}`;
          const activeChunk = prev.overworldChunks[currentChunkKey];
          if (activeChunk?.watchtower?.siegeState?.isUnderSiege) {
            const wt = activeChunk.watchtower;
            const sState = wt.siegeState!;
            const isSiegeAttacker =
              enemy.id?.startsWith('siege_attacker_') || enemy.id?.startsWith('siege_att_');
            const isSiegeDefender =
              enemy.id?.startsWith('siege_defender_') || enemy.id?.startsWith('siege_def_');

            let updatedWt = { ...wt, siegeState: { ...sState } };
            let siegeModified = false;

            if (isSiegeAttacker && !sState.playerAssistedDefender) {
              updatedWt.siegeState!.playerAssistedDefender = true;
              siegeModified = true;
              const defFaction = sState.defender;
              if (defFaction && defFaction !== 'neutral') {
                nextFactionReputation[defFaction] = Math.min(
                  100,
                  (nextFactionReputation[defFaction] || 0) + 15
                );
                gameEventBus.emit('combat:faction_assist', {
                  assistedFaction: defFaction,
                  opposedFaction: sState.attacker,
                  chunkX: prev.currentChunkX,
                  chunkY: prev.currentChunkY,
                  reputationBonus: 15
                });
                updatedLogs.push({
                  id: `assist_def_${Date.now()}`,
                  text: `🛡️ [FACTION ASSIST]: Defending the garrison! +15 Standing with the ${
                    defFaction === 'vanguard'
                      ? 'Dawn Vanguard'
                      : defFaction === 'syndicate'
                      ? 'Moonshadow Syndicate'
                      : 'Outpost Defenders'
                  }!`,
                  type: 'quest',
                  timestamp: formatGameTime(prev.gameTime).timeStr
                });
              }
            } else if (isSiegeDefender && !sState.playerAssistedAttacker) {
              updatedWt.siegeState!.playerAssistedAttacker = true;
              siegeModified = true;
              const attFaction = sState.attacker;
              if (attFaction) {
                nextFactionReputation[attFaction] = Math.min(
                  100,
                  (nextFactionReputation[attFaction] || 0) + 15
                );
                gameEventBus.emit('combat:faction_assist', {
                  assistedFaction: attFaction,
                  opposedFaction: sState.defender,
                  chunkX: prev.currentChunkX,
                  chunkY: prev.currentChunkY,
                  reputationBonus: 15
                });
                updatedLogs.push({
                  id: `assist_att_${Date.now()}`,
                  text: `⚔️ [FACTION ASSIST]: Joining the assault! +15 Standing with the ${
                    attFaction === 'vanguard'
                      ? 'Dawn Vanguard'
                      : attFaction === 'syndicate'
                      ? 'Moonshadow Syndicate'
                      : 'Rust-Raider Bandits'
                  }!`,
                  type: 'quest',
                  timestamp: formatGameTime(prev.gameTime).timeStr
                });
              }
            }

            if (updatedEnemy.hp <= 0 && (isSiegeAttacker || isSiegeDefender)) {
              const chunkToEval: OverworldChunk = {
                ...activeChunk,
                watchtower: updatedWt,
                enemies: nextEnemies
              };
              const evalResult = evaluateActiveOutpostCombat(
                chunkToEval,
                prev.faction || 'neutral'
              );
              if (evalResult) {
                if (nextOverworldChunks === prev.overworldChunks) {
                  nextOverworldChunks = { ...prev.overworldChunks };
                }
                nextOverworldChunks[currentChunkKey] = evalResult.updatedChunk;
                if (evalResult.narrativeLog) {
                  updatedLogs.push({
                    id: `outpost_eval_${Date.now()}`,
                    text: evalResult.narrativeLog.text,
                    type: evalResult.narrativeLog.type,
                    timestamp: formatGameTime(prev.gameTime).timeStr
                  });
                }
                if (evalResult.bountyAwarded) {
                  updatedGold += evalResult.bountyAwarded;
                }
                if (evalResult.reputationGain) {
                  const fac = evalResult.reputationGain.faction;
                  if (fac && (fac as string) !== 'neutral') {
                    nextFactionReputation[fac] = Math.min(
                      100,
                      (nextFactionReputation[fac] || 0) + evalResult.reputationGain.delta
                    );
                  }
                }
                playSound('victory');
              } else if (siegeModified) {
                if (nextOverworldChunks === prev.overworldChunks) {
                  nextOverworldChunks = { ...prev.overworldChunks };
                }
                nextOverworldChunks[currentChunkKey] = {
                  ...activeChunk,
                  watchtower: updatedWt
                };
              }
            } else if (siegeModified) {
              if (nextOverworldChunks === prev.overworldChunks) {
                nextOverworldChunks = { ...prev.overworldChunks };
              }
              nextOverworldChunks[currentChunkKey] = {
                ...activeChunk,
                watchtower: updatedWt
              };
            }
          }
        }

        if (updatedEnemy.hp <= 0) {
          nextDefeatedCounts = incrementDefeatedEnemyCount(
            nextDefeatedCounts,
            updatedEnemy.name,
            updatedEnemy.type as string,
            !!updatedEnemy.isBoss
          );

          // Update quest objective progression (both partial progress and completion)
          const questProgress = QuestEngine.getInstance().updateProgress(nextQuests, {
            type: updatedEnemy.isBoss ? 'defeat_boss' : 'kill_enemy',
            targetId: updatedEnemy.name || (updatedEnemy.type as string),
          });
          if (questProgress.updatedQuests !== nextQuests || questProgress.logMessages.length > 0) {
            nextQuests = questProgress.updatedQuests;
            questProgress.logMessages.forEach((msg) => {
              updatedLogs.push({
                id: `quest_prog_${Date.now()}_${Math.random()}`,
                text: msg,
                type: 'loot',
                timestamp: formatGameTime(prev.gameTime).timeStr,
              });
            });
          }

          // Phase E2: Squad & Pack morale break on leader death
          const squadMorale = triggerSquadMoraleBreakOnLeaderDeath(
            updatedEnemy,
            nextEnemies,
            (msg, logType) => {
              updatedLogs.push({
                id: `morale_${Date.now()}_${Math.random()}`,
                text: msg,
                type: (logType as any) || 'combat',
                timestamp: formatGameTime(prev.gameTime).timeStr,
              });
            },
            (fx, fy, txt, col) => {
              const ev = new CustomEvent('spawn-game-effect', {
                detail: { x: fx, y: fy, text: txt, color: col, type: 'heal' },
              });
              window.dispatchEvent(ev);
            },
            playSound
          );
          nextEnemies = squadMorale.updatedEnemies;
          if (squadMorale.droppedPiles.length > 0) {
            squadMorale.droppedPiles.forEach((p) => {
              nextLootPiles.push({
                id: `morale_drop_${Date.now()}_${Math.random()}`,
                x: p.x,
                y: p.y,
                gold: p.gold,
                materials: p.materials,
                catalysts: [],
                equipment: [],
              });
            });
          }

          // Phase 5.3: Unlock Faction War Chests and Camp Caches upon Warlord / Boss Defeat
          const updatedNameLower = (updatedEnemy.name || '').toLowerCase();
          if (
            updatedEnemy.isBoss ||
            updatedEnemy.factionRank === 'warlord' ||
            updatedNameLower.includes('warlord') ||
            updatedNameLower.includes('chieftain')
          ) {
            let unlockedCount = 0;
            nextChests = (prev.chests || []).map((chest) => {
              if (chest.isLocked && !chest.isOpened) {
                const dist = Math.hypot(chest.x - updatedEnemy.x, chest.y - updatedEnemy.y);
                if (dist <= 15 || (chest.id && chest.id.includes(`_${prev.currentChunkX}_${prev.currentChunkY}`))) {
                  unlockedCount++;
                  return { ...chest, isLocked: false };
                }
              }
              return chest;
            });

            if (unlockedCount > 0) {
              updatedLogs.push({
                id: `chest_unlocked_${Date.now()}`,
                text: `🔓 [TERRITORY LIBERATED]: With the defeat of ${updatedEnemy.name}, the garrison's locked Faction War Chest clicks open! Collect your hard-earned spoils!`,
                type: 'loot',
                timestamp: formatGameTime(prev.gameTime).timeStr,
              });
              const ev = new CustomEvent('spawn-game-effect', {
                detail: { x: updatedEnemy.x, y: updatedEnemy.y, text: '🔓 WAR CHEST UNLOCKED!', color: '#22c55e', type: 'heal' },
              });
              window.dispatchEvent(ev);
              playSound('loot');
            }
          }
        }

        let nextCaravanTravel = prev.caravanTravel;
        let restoredSkirmishOverworld = undefined;
        if (nextCaravanTravel?.active && nextCaravanTravel.isTacticalCombat) {
          const hostilesAlive = nextEnemies.filter(
            (e) => !e.isFollower && !e.isTownGuard && e.hp > 0
          );
          if (hostilesAlive.length === 0) {
            const curEnc = nextCaravanTravel.currentEncounter;
            if (curEnc && !curEnc.resolved) {
              const bonusGold = curEnc.isBossAmbush ? 250 : 125;
              const bonusXp = curEnc.isBossAmbush ? 200 : 100;
              updatedLogs.push({
                id: `caravan_tactical_win_${Date.now()}`,
                text: `🏆 [TACTICAL VICTORY]: All attackers defeated! The merchant wagon was triumphantly defended! (+${bonusGold} Gold, +${bonusXp} XP)`,
                type: 'combat',
                timestamp: formatGameTime(prev.gameTime).timeStr
              });
              playSound('victory');
              gainedXp += bonusXp;

              restoredSkirmishOverworld = nextCaravanTravel.savedOverworldState;
              nextCaravanTravel = {
                ...nextCaravanTravel,
                isTacticalCombat: false,
                rewardGold: nextCaravanTravel.rewardGold + bonusGold,
                savedOverworldState: undefined,
                currentEncounter: {
                  ...curEnc,
                  resolved: true,
                  resultLog: `🏆 TACTICAL VICTORY! Slew all ambushers on the skirmish map! Hull HP preserved: ${
                    nextCaravanTravel.wagonHp || 100
                  }/${nextCaravanTravel.maxWagonHp || 100}`
                }
              };
            }
          }
        }

        const { nextStats: leveledStats, levelsGained, levelUpLogs } = applyPlayerXpAndLevelUps(
          {
            ...prev.playerStats,
            gold: updatedGold,
            mp: Math.max(0, prev.playerStats.mp - spentMp),
            exhaustion: nextExhaustion,
          },
          gainedXp
        );

        if (levelsGained > 0) {
          levelUpLogs.forEach((msg, idx) => {
            updatedLogs.push({
              id: `lvl_atk_${Date.now()}_${idx}`,
              text: msg,
              type: 'craft',
              timestamp: formatGameTime(prev.gameTime).timeStr,
            });
          });
          const draft = getRandomRelicDraft(3, prev.playerStats.relics || []);
          if (!levelUpScheduled) {
            levelUpScheduled = true;
            setTimeout(() => {
              playSound('levelUp');
            }, 120);
            setTimeout(() => {
              setActiveRelicDraft(draft);
            }, 300);
          }
        }

        if (restoredSkirmishOverworld) {
          ChunkBackgroundCache.getInstance().invalidate();
        }

        return {
          ...prev,
          ...(restoredSkirmishOverworld ? {
            map: restoredSkirmishOverworld.map,
            levelWidth: restoredSkirmishOverworld.levelWidth || restoredSkirmishOverworld.map[0]?.length || 64,
            levelHeight: restoredSkirmishOverworld.levelHeight || restoredSkirmishOverworld.map.length || 40,
            discovered: restoredSkirmishOverworld.discovered,
            visible: restoredSkirmishOverworld.visible,
            enemies: restoredSkirmishOverworld.enemies,
            dungeonProps: restoredSkirmishOverworld.dungeonProps,
            corpses: restoredSkirmishOverworld.corpses || [],
            bloodSplatters: restoredSkirmishOverworld.bloodSplatters || [],
            lootPiles: restoredSkirmishOverworld.lootPiles || [],
            playerX: restoredSkirmishOverworld.playerX,
            playerY: restoredSkirmishOverworld.playerY,
            currentChunkX: restoredSkirmishOverworld.currentChunkX,
            currentChunkY: restoredSkirmishOverworld.currentChunkY,
          } : {
            enemies: nextEnemies,
            lootPiles: nextLootPiles,
            corpses: nextCorpses,
            bloodSplatters: nextSplatters,
            chests: nextChests,
          }),
          caravanTravel: nextCaravanTravel,
          followers: nextFollowers,
          currentWeapon: nextWeapon,
          equippedShield: nextShield,
          townReputation: nextRep,
          areGuardsHostile: nextGuardsHostile,
          factionReputation: nextFactionReputation,
          factionTerritories: nextFactionTerritories,
          overworldChunks: nextOverworldChunks,
          defeatedEnemiesCount: nextDefeatedCounts,
          quests: nextQuests,
          logs: updatedLogs,
          rngState: getRunRngState(),
          playerStats: leveledStats
        };
      });

        return true;
      } catch (err: any) {
        console.error("Combat Runtime Exception in performPlayerAttack:", err);
        const errObj = err instanceof Error ? err : new Error(String(err));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('show-error-gump', {
            detail: {
              error: errObj,
              context: `Combat Action: Player attacking [${enemy?.name || 'Unknown Enemy'}] (ID: ${enemy?.id || '?'})`
            }
          }));
        }
        addLogMessage(`⚠️ [COMBAT ERROR INTERCEPTED]: ${errObj.message}. Error Gump opened.`, 'danger');
        return false;
      }
    },
    [
      gameState,
      selectedSpellId,
      setGameState,
      addLogMessage,
      playSound,
      interactWithFollower,
      getCombatFlavorText,
      setActiveRelicDraft,
      gameConfig
    ]
  );

  return {
    performPlayerAttack,
    getCombatFlavorText
  };
}
