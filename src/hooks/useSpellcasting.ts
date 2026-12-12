import React, { useState, useCallback } from 'react';
import { SPELLS } from '../utils/spellsAndEquipment';
import { SPELL_SCROLLS, getSpellScrollAsEquipmentItem } from '../utils/spellScrolls';
import { GameState, GameLogMessage, EquipmentItem, LogCallback } from '../types';
import { CatalystType } from '../types/items';
import { consumeItemFromInventory } from '../utils/scrollUtils';
import { playSound } from '../utils/audio';
import { formatGameTime } from '../utils/overworld';
import { hasLineOfSight } from '../utils/ai';
import { calculateArchetypeDamageAdjustment, checkBossPhaseEnrage } from '../utils/combatArchetypes';
import { igniteTile, freezeWaterAt, electrifyConnectedWater, spawnPoisonGasAt } from '../utils/elemental';
import { gameEventBus } from '../events/core/EventBus';
import { executeSpellPipeline } from '../events/pipeline/pipelines/spellPipeline';
import { incrementDefeatedEnemyCount } from '../utils/bestiary';
import { QuestEngine } from '../engine/quests';
import { applyPlayerXpAndLevelUps } from '../utils/levelUp';
import { nextRunInt, getRunRngState, setRunRngState } from '../engine/rules/DeterministicRng';
import {
  hasLuggageCompanion,
  isLuggageBoss,
  isLuggageBossSubdued,
  isLuggageFollower,
  subdueLuggageBossToCompanion,
} from '../utils/luggageCompanion';

export interface UseSpellcastingProps {
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  addLogMessage: LogCallback;
}

export function useSpellcasting({ setGameState, addLogMessage }: UseSpellcastingProps) {
  const [selectedSpellId, setSelectedSpellId] = useState<string>('arcane_bolt');

  const activeSpell = SPELLS.find((s) => s.id === selectedSpellId) || SPELLS[0];

  /**
   * Crafts a spell scroll using raw materials & catalysts in inventory
   */
  const handleCraftSpellScroll = useCallback((scrollTemplateId: string) => {
    setGameState((prev) => {
      const template = SPELL_SCROLLS.find((t) => t.id === scrollTemplateId || t.id.includes(scrollTemplateId));
      if (!template) {
        return prev;
      }

      const normTime = prev.gameTime % 1440;
      const { timeStr } = formatGameTime(normTime);
      const truncatedLogs = prev.logs.length > 40 ? prev.logs.slice(1) : prev.logs;

      const nextMats = { ...prev.inventoryMaterials };
      const nextCatalysts = { ...prev.inventoryCatalysts };

      // Check materials and catalysts dynamically
      let hasRequired = true;
      for (const [matId, matReq] of Object.entries(template.recipe.materials)) {
        if ((prev.inventoryMaterials[matId] || 0) < matReq.required) {
          hasRequired = false;
        }
      }
      for (const [catId, catReq] of Object.entries(template.recipe.catalysts)) {
        if ((prev.inventoryCatalysts[catId] || 0) < catReq.required) {
          hasRequired = false;
        }
      }

      if (!hasRequired) {
        const matListStr = [
          ...Object.entries(template.recipe.materials).map(([_, req]) => `${req.required}x ${req.name}`),
          ...Object.entries(template.recipe.catalysts).map(([_, req]) => `${req.required}x ${req.name}`),
        ].join(', ');

        const errorMsg: GameLogMessage = {
          id: `log_${Date.now()}_${nextRunInt(1000, 9999)}`,
          text: `❌ You lack the materials (${matListStr}) to craft a ${template.name}!`,
          type: 'system',
          timestamp: timeStr,
        };
        return {
          ...prev,
          logs: [...truncatedLogs, errorMsg],
        };
      }

      // Deduct materials
      for (const [matId, matReq] of Object.entries(template.recipe.materials)) {
        nextMats[matId] = Math.max(0, (nextMats[matId] || 0) - matReq.required);
      }
      for (const [catId, catReq] of Object.entries(template.recipe.catalysts)) {
        nextCatalysts[catId] = Math.max(0, (nextCatalysts[catId] || 0) - catReq.required);
      }

      const newScroll = getSpellScrollAsEquipmentItem(template, Date.now());

      playSound('spell');

      const successMsg: GameLogMessage = {
        id: `log_${Date.now()}_${nextRunInt(1000, 9999)}`,
        text: template.successMsgText,
        type: 'craft',
        timestamp: timeStr,
      };

      return {
        ...prev,
        inventoryMaterials: nextMats,
        inventoryCatalysts: nextCatalysts,
        equipmentInventory: [...prev.equipmentInventory, newScroll],
        logs: [...truncatedLogs, successMsg],
      };
    });
  }, [setGameState]);

  /**
   * Casts a targeted spell scroll against an enemy on tile (tx, ty)
   */
  const executeSpellScrollCast = useCallback(
    (
      tx: number,
      ty: number,
      gameState: GameState,
      activeTargetedScroll: EquipmentItem | null,
      requiredMp: number
    ): boolean => {
      if (!activeTargetedScroll || !activeTargetedScroll.id) return false;
      if (gameState.rngState !== undefined) {
        setRunRngState(gameState.rngState);
      }

      const template = activeTargetedScroll.scrollTemplateId
        ? SPELL_SCROLLS.find((t) => t.id === activeTargetedScroll.scrollTemplateId)
        : null;

      const dx = tx - gameState.playerX;
      const dy = ty - gameState.playerY;

      const targetEnemyIdx = gameState.enemies.findIndex((e) => e.x === tx && e.y === ty);
      if (targetEnemyIdx === -1) {
        addLogMessage(`❌ You must click on an enemy on the battlefield to unleash the scroll magic!`, 'system');
        return false;
      }

      const enemy = gameState.enemies[targetEnemyIdx];
      const distance = Math.floor(Math.sqrt(dx ** 2 + dy ** 2));
      const castRange = 6;
      if (distance > castRange) {
        addLogMessage(`❌ ${enemy.name} is too far away! Spell Scroll casting range is ${castRange} tiles.`, 'system');
        return false;
      }

      // Check line of sight with zero allocations
      const hasClearPath = hasLineOfSight(gameState.playerX, gameState.playerY, tx, ty, gameState.map);

      if (!hasClearPath) {
        addLogMessage(`❌ Spell trajectory to ${enemy.name} is obscured by solid barriers.`, 'system');
        return false;
      }

      const spellCtx = executeSpellPipeline({
        casterId: 'player',
        spellId: activeTargetedScroll.id,
        spellName: template?.name || activeTargetedScroll.name || 'Scroll Spell',
        baseManaCost: requiredMp,
        manaCostMultiplier: 1.0,
        targetX: tx,
        targetY: ty,
        elementalEmpowerment: template?.debuff?.type,
      });

      if (spellCtx.cancelled || spellCtx.prevented) {
        addLogMessage(
          `❌ ${spellCtx.preventReason || spellCtx.cancelReason || 'Arcane interference prevented the spell!'}`,
          'system'
        );
        return false;
      }

      if (gameState.playerStats.mp < spellCtx.finalManaCost) {
        addLogMessage(`❌ Not enough Mana! Requires ${spellCtx.finalManaCost} MP.`, 'system');
        return false;
      }

      // Player casting spell scroll!
      // 1. Consume scroll from equipmentInventory
      const nextEquip = consumeItemFromInventory(gameState.equipmentInventory, activeTargetedScroll.id, 1);

      // 2. Reduce MP
      const nextMp = Math.max(0, gameState.playerStats.mp - spellCtx.finalManaCost);

      // 3. Determine spell scroll traits/type and deal damage & debuffs
      let baseDmg = 35 + gameState.playerStats.int * 2;
      let effectText = '🔥 PYROBLAST!';
      let msgText = '';
      let debuffToApply: { type: CatalystType; duration: number; damagePerTurn: number } | null = null;

      let nextDebuffs = enemy.debuffs ? [...enemy.debuffs] : [];
      let comboTriggered = false;
      let comboDmgBonus = 0;
      let comboLog = '';
      let comboEffectText = '';

      if (template) {
        const isMasterwork = activeTargetedScroll.isMasterwork || activeTargetedScroll.name?.includes('Masterwork');
        const dmgMultiplier = isMasterwork ? 1.3 : 1.0;
        baseDmg = Math.round((template.baseDamage * dmgMultiplier) + gameState.playerStats.int * 2);
        const icon = template.name.split(' ').slice(-1)[0] || '✨';
        const rawName = template.name.replace('Scroll of ', '');
        effectText = isMasterwork ? `🌟 MASTERWORK ${rawName.toUpperCase()}!` : `${icon} ${rawName.toUpperCase()}!`;
        debuffToApply = {
          type: template.debuff.type,
          duration: template.debuff.duration + (isMasterwork ? 1 : 0),
          damagePerTurn: template.debuff.damagePerTurn + (isMasterwork ? 2 : 0),
        };
        msgText = isMasterwork
          ? `🌟 [MASTERWORK SCROLL SPELL]: You read the ${activeTargetedScroll.name}, unleashing amplified arcanum at ${enemy.name}! Deals ${baseDmg} damage!`
          : `📜 [SCROLL SPELL]: You read the ${template.name}, unleashing its arcanum at ${enemy.name}! Deals ${baseDmg} elemental damage and afflicts them!`;

        // Check current debuffs on enemy for combo triggers!
        const activeCombo = template.combos.find((c) => nextDebuffs.some((d) => d.type === c.onDebuff));
        if (activeCombo) {
          comboTriggered = true;
          comboDmgBonus = activeCombo.bonusDamage;
          nextDebuffs = nextDebuffs.filter((d) => d.type !== activeCombo.onDebuff);
          comboLog = `✨ SPELL COMBO: ${enemy.name} ${activeCombo.logMessage}`;
          comboEffectText = activeCombo.effectText;
        }
      } else {
        // Fallback for custom basic scrolls
        effectText = '⚡ SCROLL LIGHTNING!';
        debuffToApply = { type: CatalystType.Lightning, duration: 3, damagePerTurn: 4 };
        msgText = `📜 [SCROLL SPELL]: You read a spell scroll, striking ${enemy.name} with magic! Deals ${baseDmg} damage.`;
      }

      // Apply new debuff if not consumed/combo-wiped
      if (debuffToApply && !comboTriggered) {
        const existIdx = nextDebuffs.findIndex((d) => d.type === debuffToApply!.type);
        if (existIdx !== -1) {
          nextDebuffs[existIdx].duration = debuffToApply.duration;
        } else {
          nextDebuffs.push(debuffToApply);
        }
      }

      let rawSpellDmg = baseDmg + comboDmgBonus;
      const archetypeAdj = calculateArchetypeDamageAdjustment(
        null,
        { archetype: enemy.archetype, def: enemy.def },
        rawSpellDmg
      );
      const totalDmg = archetypeAdj.damage;
      if (archetypeAdj.logNote) {
        addLogMessage(archetypeAdj.logNote, 'info');
      }

      let targetEnemyState = {
        ...enemy,
        hp: isLuggageFollower(enemy) && enemy.isFollower
          ? Math.max(1, enemy.hp - totalDmg)
          : Math.max(0, enemy.hp - totalDmg),
        debuffs: nextDebuffs,
      };

      const luggageSubdued = isLuggageBoss(targetEnemyState) && isLuggageBossSubdued(targetEnemyState) && !hasLuggageCompanion(gameState.followers);

      if (!luggageSubdued && targetEnemyState.hp > 0) {
        const enrageCheck = checkBossPhaseEnrage(targetEnemyState);
        if (enrageCheck.isEnragedNow && enrageCheck.logMessage) {
          addLogMessage(enrageCheck.logMessage, 'danger');
        }
        targetEnemyState = enrageCheck.updatedEnemy;
      }

      const nextHp = targetEnemyState.hp;

      playSound('spell');

      // Emit spell:cast event across the Unified Event Bus
      gameEventBus.emit('spell:cast', {
        casterId: 'player',
        spellId: activeTargetedScroll.id,
        spellName: template?.name || activeTargetedScroll.name || 'Arcane Scroll',
        manaCost: requiredMp,
        targetX: tx,
        targetY: ty,
        damage: totalDmg,
        effectType: debuffToApply?.type || 'arcane',
      });

      // Dispatch arcane scroll projectile
      let scrollProjType = 'magic_staff';
      let scrollProjColor = '#38bdf8';
      if (debuffToApply?.type === CatalystType.Fire || /fire|flame|pyro|meteor/i.test(template?.name || '')) {
        scrollProjType = 'fireball';
        scrollProjColor = '#f97316';
      } else if (debuffToApply?.type === CatalystType.Frost || /frost|ice|blizzard|glacier/i.test(template?.name || '')) {
        scrollProjType = 'frostbolt';
        scrollProjColor = '#38bdf8';
      } else if (debuffToApply?.type === CatalystType.Lightning || /lightning|thunder|shock|storm/i.test(template?.name || '')) {
        scrollProjType = 'electric_wand';
        scrollProjColor = '#fbbf24';
      } else if (debuffToApply?.type === CatalystType.Poison || /poison|venom|toxic|decay/i.test(template?.name || '')) {
        scrollProjType = 'nature_dart';
        scrollProjColor = '#4ade80';
      } else if (/void|shadow|dark|chaos/i.test(template?.name || '')) {
        scrollProjType = 'void_siphon';
        scrollProjColor = '#c084fc';
      }

      window.dispatchEvent(
        new CustomEvent('spawn-projectile', {
          detail: {
            startX: gameState.playerX,
            startY: gameState.playerY,
            targetX: enemy.x,
            targetY: enemy.y,
            color: scrollProjColor,
            projectileType: scrollProjType,
            impactText: `-${totalDmg} Spell Dmg 📜`,
            impactType: 'dmg',
          },
        })
      );

      window.dispatchEvent(
        new CustomEvent('spawn-game-effect', {
          detail: { x: enemy.x, y: enemy.y, text: effectText, type: 'status' },
        })
      );

      addLogMessage(msgText, 'craft');

      if (comboTriggered) {
        addLogMessage(comboLog, 'craft');
        window.dispatchEvent(
          new CustomEvent('spawn-game-effect', {
            detail: { x: enemy.x, y: enemy.y, text: comboEffectText, type: 'status' },
          })
        );
      }

      // Check if enemy subdued or slain by scroll
      let xpAwarded = 0;
      let goldLooted = 0;
      let recruitedLuggageFollower: ReturnType<typeof subdueLuggageBossToCompanion> | null = null;
      const updatedEnemies = [...gameState.enemies];

      if (luggageSubdued) {
        recruitedLuggageFollower = subdueLuggageBossToCompanion(
          targetEnemyState,
          gameState.followers || [],
          gameState.playerStats.level
        );
        if (recruitedLuggageFollower) {
          xpAwarded = recruitedLuggageFollower.xpReward;
          updatedEnemies[targetEnemyIdx] = recruitedLuggageFollower.allyEnemy;
          addLogMessage(recruitedLuggageFollower.logText, 'loot');
          playSound('victory');
          window.dispatchEvent(
            new CustomEvent('spawn-game-effect', {
              detail: { x: enemy.x, y: enemy.y, text: '🧳 TAMED!', color: '#fbbf24', type: 'heal' },
            })
          );
        }
      } else if (nextHp <= 0) {
        xpAwarded = (enemy as any).xpValue || Math.max(10, Math.floor(enemy.maxHp * 0.35));
        goldLooted = nextRunInt(5, 14);
        updatedEnemies.splice(targetEnemyIdx, 1);

        addLogMessage(`☠️ ${enemy.name} was reduced to elemental ash by your scroll magic! (+${xpAwarded} XP, +${goldLooted} Gold)`, 'combat');
        playSound('kill');
      } else {
        updatedEnemies[targetEnemyIdx] = targetEnemyState;
      }

      const updatedRngState = getRunRngState();
      const killedByScroll = !luggageSubdued && nextHp <= 0;

      // Apply state update
      setGameState((prev) => {
        const nextGold = prev.playerStats.gold + goldLooted;
        const { nextStats, levelsGained, levelUpLogs } = applyPlayerXpAndLevelUps(
          {
            ...prev.playerStats,
            mp: nextMp,
            gold: nextGold,
            enemiesDefeated: prev.playerStats.enemiesDefeated + (killedByScroll ? 1 : 0),
          },
          xpAwarded
        );

        let nextDefeatedCounts = prev.defeatedEnemiesCount || {};
        let nextQuests = prev.quests || [];
        const extraLogs: GameLogMessage[] = [];
        const timeStr = formatGameTime(prev.gameTime).timeStr;

        if (levelsGained > 0) {
          playSound('levelUp');
          levelUpLogs.forEach((msg) => {
            addLogMessage(msg, 'craft');
          });
        }

        if (killedByScroll) {
          nextDefeatedCounts = incrementDefeatedEnemyCount(
            nextDefeatedCounts,
            enemy.name,
            enemy.type as string,
            !!enemy.isBoss
          );

          const questProgress = QuestEngine.getInstance().updateProgress(nextQuests, {
            type: enemy.isBoss ? 'defeat_boss' : 'kill_enemy',
            targetId: enemy.name || (enemy.type as string),
          });
          if (questProgress.updatedQuests !== nextQuests || questProgress.logMessages.length > 0) {
            nextQuests = questProgress.updatedQuests;
            questProgress.logMessages.forEach((msg) => {
              extraLogs.push({
                id: `quest_prog_${Date.now()}_${nextRunInt(1000, 9999)}`,
                text: msg,
                type: 'loot',
                timestamp: timeStr,
              });
            });
          }
        }

        // Apply elemental field effects on target tile
        let nextElemental = prev.elementalFields || [];
        let nextMap = prev.map;

        if (debuffToApply?.type === CatalystType.Fire || /fire|flame|pyro|meteor/i.test(template?.name || '')) {
          nextElemental = igniteTile(nextElemental, enemy.x, enemy.y, 5, 2);
        } else if (debuffToApply?.type === CatalystType.Frost || /frost|ice|blizzard/i.test(template?.name || '')) {
          const freezeRes = freezeWaterAt(nextMap, nextElemental, enemy.x, enemy.y, 10);
          nextMap = freezeRes.updatedMap;
          nextElemental = freezeRes.updatedFields;
        } else if (debuffToApply?.type === CatalystType.Lightning || /lightning|thunder|shock/i.test(template?.name || '')) {
          const shockRes = electrifyConnectedWater(nextMap, nextElemental, enemy.x, enemy.y, 8);
          nextElemental = shockRes.updatedFields;
        } else if (debuffToApply?.type === CatalystType.Poison || /poison|venom|toxic/i.test(template?.name || '')) {
          nextElemental = spawnPoisonGasAt(nextElemental, enemy.x, enemy.y, 5);
        }

        const nextFollowers =
          recruitedLuggageFollower && !hasLuggageCompanion(prev.followers)
            ? [...(prev.followers || []), recruitedLuggageFollower.follower]
            : prev.followers;

        const nextLogs = extraLogs.length > 0 ? [...prev.logs, ...extraLogs] : prev.logs;

        return {
          ...prev,
          map: nextMap,
          elementalFields: nextElemental,
          equipmentInventory: nextEquip,
          followers: nextFollowers,
          defeatedEnemiesCount: nextDefeatedCounts,
          quests: nextQuests,
          logs: nextLogs,
          rngState: updatedRngState,
          playerStats: nextStats,
          enemies: updatedEnemies,
          activeTargetedScroll: null, // clear active scroll target state
        };
      });

      return true;
    },
    [addLogMessage, setGameState]
  );

  return {
    selectedSpellId,
    setSelectedSpellId,
    activeSpell,
    handleCraftSpellScroll,
    executeSpellScrollCast,
  };
}
