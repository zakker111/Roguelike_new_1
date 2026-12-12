/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback } from 'react';
import { GameState, SoundCallback, LogCallback } from '../../types';
import { formatGameTime } from '../../utils/overworld';
import { getRandomRelicDraft, SanctumRelic } from '../../utils/relics';
import { applyStatusToList } from '../../effects/statusEngine';
import { applyPlayerXpAndLevelUps } from '../../utils/levelUp';
import { getRunRngState, nextRunInt, setRunRngState } from '../../engine/rules/DeterministicRng';
import { PoiType } from '../../components/PoiInteractionOverlay';
import { PoiChoiceEffects } from './types';

export interface UseShrineAndPoiChoicesParams {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  setActivePoi: (poi: PoiType | null) => void;
  addLogMessage: LogCallback;
  playSound: SoundCallback;
  setActiveRelicDraft: (draft: SanctumRelic[] | null) => void;
  gameConfig: {
    levelUpBonuses: {
      xpThresholdMultiplier: number;
      maxHp: number;
      maxMp: number;
      atk: number;
      def: number;
      attributePoints: number;
    };
  };
}

export function useShrineAndPoiChoices({
  gameState,
  setGameState,
  setActivePoi,
  addLogMessage,
  playSound,
  setActiveRelicDraft,
}: UseShrineAndPoiChoicesParams) {
  const handlePoiChoiceSelected = useCallback((
    poiId: string,
    choiceId: string,
    effects: PoiChoiceEffects
  ) => {
    setActivePoi(null);

    // Add log message
    addLogMessage(effects.logText, 'loot');

    // Spawn event effect if specified
    if (effects.spawnEffectText && typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      const ev = new CustomEvent('spawn-game-effect', {
        detail: {
          x: gameState.playerX,
          y: gameState.playerY,
          text: effects.spawnEffectText,
          type: effects.spawnEffectType || 'heal',
        },
      });
      window.dispatchEvent(ev);
    }

    let sideEffectsScheduled = false;

    setGameState((prev) => {
      if (prev.rngState !== undefined) {
        setRunRngState(prev.rngState);
      }

      // 1. Update POI isInteracted state in the current chunk
      const chunkKey = `${prev.currentChunkX},${prev.currentChunkY}`;
      const activeChunk = prev.overworldChunks[chunkKey];
      const nextChunks = { ...prev.overworldChunks };
      if (activeChunk && activeChunk.pois) {
        const updatedPois = activeChunk.pois.map((poi) => {
          if (poi.id === poiId) {
            return { ...poi, isInteracted: true };
          }
          return poi;
        });
        nextChunks[chunkKey] = {
          ...activeChunk,
          pois: updatedPois,
        };
      }

      // 2. Unlock History Scroll Chapter
      const currentChapters = prev.unlockedChapters || [];
      const matchedPoi = activeChunk?.pois?.find((p) => p.id === poiId);
      const nextChapters = matchedPoi && !currentChapters.includes(matchedPoi.chapterId)
        ? [...currentChapters, matchedPoi.chapterId]
        : currentChapters;

      // 3. Update player stats cleanly using canonical level-up engine
      const maxHp = Math.max(1, prev.playerStats.maxHp + (effects.maxHpChange || 0));
      const maxMp = Math.max(0, prev.playerStats.maxMp + (effects.maxMpChange || 0));
      const hp = Math.min(maxHp, Math.max(1, prev.playerStats.hp + (effects.hpChange || 0)));
      const mp = Math.min(maxMp, Math.max(0, prev.playerStats.mp + (effects.mpChange || 0)));
      const gold = Math.max(0, prev.playerStats.gold + (effects.goldChange || 0));
      const def = prev.playerStats.def + (effects.defChange || 0);
      const unspentPoints = (prev.playerStats.unspentPoints || 0) + (effects.unspentPointsChange || 0);

      const { nextStats, levelsGained, levelUpLogs } = applyPlayerXpAndLevelUps(
        {
          ...prev.playerStats,
          hp,
          maxHp,
          mp,
          maxMp,
          gold,
          def,
          unspentPoints,
        },
        effects.xpChange || 0
      );

      // 4. Update Town Reputation & Logs
      const currentRep = prev.townReputation !== undefined ? prev.townReputation : 100;
      const nextRep = Math.min(100, Math.max(0, currentRep + (effects.reputationChange || 0)));
      let nextGuardsHostile = prev.areGuardsHostile;
      const timeStr = formatGameTime(prev.gameTime).timeStr;
      const nextLogs = [...prev.logs];

      if (levelsGained > 0) {
        levelUpLogs.forEach((msg) => {
          nextLogs.push({
            id: `lvl_poi_${Date.now()}_${nextRunInt(1000, 9999)}`,
            text: msg,
            type: 'craft',
            timestamp: timeStr,
          });
        });
        const currentRelics = prev.playerStats.relics || [];
        const draft = getRandomRelicDraft(3, currentRelics);
        if (!sideEffectsScheduled) {
          sideEffectsScheduled = true;
          setTimeout(() => playSound('levelUp'), 120);
          setTimeout(() => setActiveRelicDraft(draft), 300);
        }
      }

      if (nextGuardsHostile && nextRep >= 50) {
        nextGuardsHostile = false;
        nextLogs.push({
          id: `pardon_${Date.now()}`,
          text: `⚖️ [TOWN NOTICE]: Your crimes have been pardoned over reputation restoration! Town guards are no longer hostile.`,
          type: 'info' as const,
          timestamp: timeStr,
        });
      }

      // 5. Update Materials inventory
      const nextMats = { ...prev.inventoryMaterials };
      if (effects.addMaterials) {
        Object.entries(effects.addMaterials).forEach(([matId, count]) => {
          nextMats[matId] = (nextMats[matId] || 0) + count;
        });
      }

      // 6. Update Catalysts inventory
      const nextCats = { ...prev.inventoryCatalysts };
      if (effects.addCatalysts) {
        Object.entries(effects.addCatalysts).forEach(([catId, count]) => {
          nextCats[catId] = (nextCats[catId] || 0) + count;
        });
      }

      let activeEffectsList = nextStats.activeEffects ? [...nextStats.activeEffects] : [];
      if (effects.applyBlessed) {
        activeEffectsList = applyStatusToList(activeEffectsList, 'blessed', {
          duration: 30,
          statModifiers: { crit: 10, lck: 5 },
        });
      }
      if (effects.applyShielded) {
        activeEffectsList = applyStatusToList(activeEffectsList, 'shielded', {
          duration: 25,
          statModifiers: { def: 3 },
        });
      }

      return {
        ...prev,
        overworldChunks: nextChunks,
        unlockedChapters: nextChapters,
        townReputation: nextRep,
        areGuardsHostile: nextGuardsHostile,
        inventoryMaterials: nextMats,
        inventoryCatalysts: nextCats,
        logs: nextLogs,
        rngState: getRunRngState(),
        playerStats: {
          ...nextStats,
          activeEffects: activeEffectsList,
        },
      };
    });
  }, [
    gameState.playerX,
    gameState.playerY,
    setActivePoi,
    addLogMessage,
    playSound,
    setActiveRelicDraft,
    setGameState,
  ]);

  return {
    handlePoiChoiceSelected,
  };
}
