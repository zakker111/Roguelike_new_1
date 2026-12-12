import React, { useState, useCallback } from 'react';
import { GameState, EquipmentItem } from '../../types';
import { spawnFollowersOnLevelLoadByReset } from '../../utils/dungeon';
import { isLuggageFollower } from '../../utils/luggageCompanion';
import { applyPlayerXpAndLevelUps } from '../../utils/levelUp';
import { COMPANION_QUEST_BOARD, FactionGear } from '../../utils/tradeEconomy';

export function useGuildWarAndExpeditions(
  gameState: GameState,
  setGameState: React.Dispatch<React.SetStateAction<GameState>>,
  addLogMessage: (text: string, type: 'system' | 'combat' | 'loot' | 'danger' | 'craft') => void,
  playSound: (soundName: string) => void
) {
  const [selectedFollowerId, setSelectedFollowerId] = useState<string>('');
  const [selectedQuestId, setSelectedQuestId] = useState<string>('');

  // 10. Forge Faction Armaments
  const handleForgeFactionGear = useCallback((gear: FactionGear) => {
    const gearFaction = gear.id.includes('syndicate') ? 'syndicate' : (gear.id.includes('vanguard') ? 'vanguard' : 'bandits');
    if (gameState.faction !== gearFaction) {
      playSound('bump');
      addLogMessage('❌ Blueprint Locked: You must join the corresponding faction to craft this heavy gear.', 'system');
      return;
    }

    if (gameState.playerStats.gold < gear.costGold) {
      playSound('bump');
      addLogMessage(`❌ Insufficient gold! Forging requires ${gear.costGold} Gold.`, 'system');
      return;
    }

    for (const [matId, qty] of Object.entries(gear.costMaterials)) {
      const playerQty = gameState.inventoryMaterials[matId] || 0;
      if (playerQty < qty) {
        playSound('bump');
        addLogMessage(`❌ Insufficient materials! Forging requires ${qty}x ${matId.replace('mat_', '').toUpperCase()}.`, 'system');
        return;
      }
    }

    playSound('craft');
    setGameState(prev => {
      const nextMats = { ...prev.inventoryMaterials };
      for (const [matId, qty] of Object.entries(gear.costMaterials)) {
        nextMats[matId] = Math.max(0, (nextMats[matId] || 0) - qty);
      }

      const item: EquipmentItem = {
        id: `${gear.id}_${Date.now()}`,
        name: gear.name,
        type: (gear.type === 'shield' ? 'armor' : gear.type) as EquipmentItem['type'],
        subType: gear.subType as EquipmentItem['subType'],
        damage: gear.damage || 0,
        defense: gear.defense || 0,
        critChance: gear.critChance || 0,
        range: gear.range || 0,
        color: gear.color,
        description: gear.desc,
        value: Math.round(gear.costGold * 0.8)
      };

      return {
        ...prev,
        inventoryMaterials: nextMats,
        equipmentInventory: [...prev.equipmentInventory, item],
        playerStats: {
          ...prev.playerStats,
          gold: prev.playerStats.gold - gear.costGold
        }
      };
    });
    addLogMessage(`🔨 Arcane Faction Gear Forged: [${gear.name}] added to your equipment backpack!`, 'craft');
  }, [gameState.faction, gameState.playerStats.gold, gameState.inventoryMaterials, playSound, addLogMessage, setGameState]);

  // 11. Claim Regional Taxes
  const handleClaimTaxes = useCallback((territoryId: string) => {
    const territory = gameState.factionTerritories?.[territoryId];
    if (!territory) return;

    if (territory.controller !== gameState.faction) {
      playSound('bump');
      addLogMessage(`❌ You can only claim taxes from territories controlled by your faction (${gameState.faction?.toUpperCase()}).`, 'system');
      return;
    }

    const goldAmt = territory.taxGoldAccumulated || 0;
    const matId = territory.taxMaterialIdAccumulated;
    const matAmt = territory.taxMaterialCountAccumulated || 0;

    if (goldAmt <= 0 && (matAmt <= 0 || !matId)) {
      playSound('bump');
      addLogMessage(`❌ There are no accumulated tax revenues to claim from ${territory.name} at this time.`, 'system');
      return;
    }

    playSound('loot');
    setGameState(prev => {
      const nextTerritories = { ...(prev.factionTerritories || {}) };
      if (nextTerritories[territoryId]) {
        nextTerritories[territoryId] = {
          ...nextTerritories[territoryId],
          taxGoldAccumulated: 0,
          taxMaterialCountAccumulated: 0
        };
      }

      const nextMats = { ...prev.inventoryMaterials };
      if (matId && matAmt > 0) {
        nextMats[matId] = (nextMats[matId] || 0) + matAmt;
      }

      return {
        ...prev,
        factionTerritories: nextTerritories,
        inventoryMaterials: nextMats,
        playerStats: {
          ...prev.playerStats,
          gold: prev.playerStats.gold + goldAmt
        }
      };
    });

    const matLabel = matAmt > 0 ? `, and +${matAmt}x ${matId?.replace('mat_', '').toUpperCase()}` : '';
    addLogMessage(`🪙 [TAX CLAIMED]: Collected 🪙 ${goldAmt} Gold Coins${matLabel} from the local coffers of ${territory.name}!`, 'loot');
  }, [gameState.faction, gameState.factionTerritories, playSound, addLogMessage, setGameState]);

  // 12. Contribute to Faction War Coffers
  const handleContributeGold = useCallback((amount: number) => {
    if (!gameState.faction) {
      playSound('bump');
      addLogMessage('❌ You must join a faction first before contributing to the war treasury.', 'system');
      return;
    }

    if (gameState.playerStats.gold < amount) {
      playSound('bump');
      addLogMessage(`❌ You do not have ${amount} Gold Coins to contribute to the war effort.`, 'system');
      return;
    }

    playSound('levelUp');
    const repReward = amount === 100 ? 5 : 30;

    setGameState(prev => {
      const nextTreasury = { ...(prev.factionWarTreasury || { syndicateGold: 200, vanguardGold: 200, playerContributionSyndicate: 0, playerContributionVanguard: 0, activeTactics: [] }) };
      const currentRep = prev.factionReputation || { syndicate: 0, vanguard: 0, bandits: 0 };
      const nextRep = {
        syndicate: currentRep.syndicate ?? 0,
        vanguard: currentRep.vanguard ?? 0,
        bandits: currentRep.bandits ?? 0
      };

      if (prev.faction === 'syndicate') {
        nextTreasury.syndicateGold = (nextTreasury.syndicateGold || 0) + amount;
        nextTreasury.playerContributionSyndicate = (nextTreasury.playerContributionSyndicate || 0) + amount;
        nextRep.syndicate = nextRep.syndicate + repReward;
      } else if (prev.faction === 'vanguard') {
        nextTreasury.vanguardGold = (nextTreasury.vanguardGold || 0) + amount;
        nextTreasury.playerContributionVanguard = (nextTreasury.playerContributionVanguard || 0) + amount;
        nextRep.vanguard = nextRep.vanguard + repReward;
      }

      return {
        ...prev,
        factionWarTreasury: nextTreasury,
        factionReputation: nextRep,
        playerStats: {
          ...prev.playerStats,
          gold: prev.playerStats.gold - amount
        }
      };
    });

    addLogMessage(`⚔️ [CONTRIBUTION]: You contributed 🪙 ${amount} Gold to the ${gameState.faction.toUpperCase()} War Chest! Reputation increased by +${repReward}!`, 'craft');
  }, [gameState.faction, gameState.playerStats.gold, playSound, addLogMessage, setGameState]);

  // 13. Deploy Tactical Campaign Directives
  const handleBuyTactic = useCallback((tacticName: string, costGold: number, territoryId: string) => {
    if (!gameState.faction || gameState.faction === 'neutral') {
      playSound('bump');
      addLogMessage('❌ Pledge allegiance to a faction before deploying tactical directives.', 'system');
      return;
    }

    const treasury = gameState.factionWarTreasury || { syndicateGold: 200, vanguardGold: 200, playerContributionSyndicate: 0, playerContributionVanguard: 0, activeTactics: [] };
    const factionGold = gameState.faction === 'syndicate' ? (treasury.syndicateGold || 0) : (treasury.vanguardGold || 0);

    if (factionGold < costGold) {
      playSound('bump');
      addLogMessage(`❌ The Faction War Treasury does not have enough Gold reserves (${costGold} required). Contribute gold to fund this directive!`, 'system');
      return;
    }

    playSound('loot');
    setGameState(prev => {
      if (!prev.faction || prev.faction === 'neutral') return prev;
      const nextTreasury = { ...(prev.factionWarTreasury || { syndicateGold: 200, vanguardGold: 200, playerContributionSyndicate: 0, playerContributionVanguard: 0, activeTactics: [] }) };
      const nextTerritories = { ...(prev.factionTerritories || {}) };

      if (prev.faction === 'syndicate') {
        nextTreasury.syndicateGold = Math.max(0, (nextTreasury.syndicateGold || 0) - costGold);
      } else {
        nextTreasury.vanguardGold = Math.max(0, (nextTreasury.vanguardGold || 0) - costGold);
      }

      nextTreasury.activeTactics = [...(nextTreasury.activeTactics || []), `${tacticName} (${prev.faction.toUpperCase()})`].slice(-4);

      if (nextTerritories[territoryId]) {
        const terr = nextTerritories[territoryId];
        const alliedController = (prev.faction === 'bandits' ? 'outlaw' : prev.faction) as 'syndicate' | 'vanguard' | 'outlaw' | 'neutral';
        if (terr.controller === alliedController) {
          const boosted = Math.min(100, terr.controlPercent + 20);
          nextTerritories[territoryId] = {
            ...terr,
            controlPercent: boosted,
            contested: boosted < 75,
          };
        } else {
          const reduced = terr.controlPercent - 20;
          if (reduced <= 0) {
            nextTerritories[territoryId] = {
              ...terr,
              controller: alliedController,
              controlPercent: Math.max(10, Math.abs(reduced) || 15),
              contested: true,
            };
          } else {
            nextTerritories[territoryId] = {
              ...terr,
              controlPercent: reduced,
              contested: true,
            };
          }
        }
      }

      return {
        ...prev,
        factionWarTreasury: nextTreasury,
        factionTerritories: nextTerritories
      };
    });

    addLogMessage(`⚔️ [DIRECTIVE DEPLOYED]: Ordered "${tacticName}" using Faction Funds! Control of ${gameState.factionTerritories?.[territoryId]?.name || territoryId} shifted!`, 'combat');
  }, [gameState.faction, gameState.factionWarTreasury, gameState.factionTerritories, playSound, addLogMessage, setGameState]);

  // 14. Follower Expedition Dispatch
  const handleDispatchFollower = useCallback(() => {
    if (!selectedFollowerId || !selectedQuestId) {
      playSound('bump');
      addLogMessage('❌ Select both an idle companion and a dispatch mission from the ledger.', 'system');
      return;
    }

    const follower = gameState.followers.find(f => f.id === selectedFollowerId);
    const mission = COMPANION_QUEST_BOARD.find(q => q.id === selectedQuestId);

    if (!follower || !mission) return;

    if (isLuggageFollower(follower)) {
      playSound('bump');
      addLogMessage('❌ The Luggage refuses to read contract ledgers or take solo assignments.', 'system');
      return;
    }

    if (follower.hp <= 0) {
      playSound('bump');
      addLogMessage('❌ Dead companions cannot go on wilderness quests!', 'system');
      return;
    }

    const activeDispatch = gameState.activeCompanionQuests?.find(c => c.followerId === follower.id);
    if (activeDispatch) {
      playSound('bump');
      addLogMessage(`❌ ${follower.name} is already dispatched on a mission!`, 'system');
      return;
    }

    const expeditionRank = gameState.guildUpgrades?.['up_expeditions'] || 0;
    const speedMultiplier = 1.0 - expeditionRank * 0.25;
    const dynamicTurns = Math.max(10, Math.round(mission.turnsRequired * speedMultiplier));

    playSound('loot');
    setGameState(prev => {
      const nextActiveCompanionQuests = [...(prev.activeCompanionQuests || [])];
      nextActiveCompanionQuests.push({
        followerId: follower.id,
        questId: mission.id,
        title: mission.title,
        durationTurns: dynamicTurns,
        rewardGold: mission.rewardGold,
        rewardXp: mission.rewardXp,
        rewardMaterials: mission.rewardMaterials
      });

      const nextFollowers = prev.followers.map(f => {
        if (f.id === follower.id) {
          return { ...f, mode: 'wait' as const };
        }
        return f;
      });

      // Remove dispatched companion actor from the current tactical map while away
      const nextEnemies = prev.enemies.filter(
        e => !(e.isFollower && (e.followerId === follower.id || e.id?.includes(follower.id)))
      );

      return {
        ...prev,
        activeCompanionQuests: nextActiveCompanionQuests,
        followers: nextFollowers,
        enemies: nextEnemies
      };
    });

    addLogMessage(`🚀 DISPATCHED: ${follower.name} has set off on the quest [${mission.title}]! Expected completion in ${dynamicTurns} overland steps.`, 'craft');
    setSelectedFollowerId('');
    setSelectedQuestId('');
  }, [selectedFollowerId, selectedQuestId, gameState.followers, gameState.activeCompanionQuests, gameState.guildUpgrades, playSound, addLogMessage, setGameState]);

  // 15. Claim Dispatch Rewards
  const handleClaimDispatchRewards = useCallback((followerId: string) => {
    const dispatch = gameState.activeCompanionQuests?.find(c => c.followerId === followerId);
    if (!dispatch || dispatch.durationTurns > 0) return;

    playSound('loot');
    setGameState(prev => {
      const { nextStats } = applyPlayerXpAndLevelUps(
        {
          ...prev.playerStats,
          gold: prev.playerStats.gold + dispatch.rewardGold
        },
        dispatch.rewardXp
      );

      const nextMats = { ...prev.inventoryMaterials };
      if (dispatch.rewardMaterials) {
        for (const [matId, qty] of Object.entries(dispatch.rewardMaterials)) {
          nextMats[matId] = (nextMats[matId] || 0) + qty;
        }
      }

      const nextCompanionQuests = (prev.activeCompanionQuests || []).filter(c => c.followerId !== followerId);

      const nextFollowers = prev.followers.map(f => {
        if (f.id !== followerId) return f;
        let folLevel = f.level || 1;
        let folXp = (f.xp || 0) + dispatch.rewardXp;
        let folXpNext = f.xpNext || 350;
        let folMaxHp = f.maxHp || 35;
        let folHp = f.hp;
        let folAtk = f.atk;
        let folDef = f.def;

        while (folXp >= folXpNext) {
          folXp -= folXpNext;
          folLevel += 1;
          folXpNext = Math.floor(folXpNext * 1.45);
          folMaxHp += 6;
          folHp = folMaxHp;
          folAtk += 2;
          folDef += 1;
        }

        return {
          ...f,
          level: folLevel,
          xp: folXp,
          xpNext: folXpNext,
          maxHp: folMaxHp,
          hp: folHp,
          atk: folAtk,
          def: folDef,
          mode: 'follow' as const
        };
      });

      const nextEnemies = spawnFollowersOnLevelLoadByReset(
        prev.enemies,
        nextFollowers,
        prev.playerX,
        prev.playerY,
        prev.map,
        nextCompanionQuests
      );

      return {
        ...prev,
        playerStats: nextStats,
        inventoryMaterials: nextMats,
        activeCompanionQuests: nextCompanionQuests,
        followers: nextFollowers,
        enemies: nextEnemies
      };
    });

    const followerName = gameState.followers.find(f => f.id === followerId)?.name || 'Follower';
    addLogMessage(`✅ EXPEDITION COMPLETE: ${followerName} has returned from exploration! Earned +${dispatch.rewardGold} Gold, +${dispatch.rewardXp} XP!`, 'loot');
  }, [gameState.activeCompanionQuests, gameState.followers, playSound, addLogMessage, setGameState]);

  return {
    selectedFollowerId,
    setSelectedFollowerId,
    selectedQuestId,
    setSelectedQuestId,
    handleForgeFactionGear,
    handleClaimTaxes,
    handleContributeGold,
    handleBuyTactic,
    handleDispatchFollower,
    handleClaimDispatchRewards,
  };
}
