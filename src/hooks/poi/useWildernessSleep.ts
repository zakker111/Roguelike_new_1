/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback } from 'react';
import { GameState } from '../../types';
import { formatGameTime } from '../../utils/overworld';
import { analyzeCampsiteSurroundings, rollWildernessAmbush } from '../../utils/wildernessCamping';
import { healFollowersOnRest } from '../../utils/followerCare';
import { getRunRngState, setRunRngState } from '../../engine/rules/DeterministicRng';

export interface UseWildernessSleepParams {
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  playSound: (soundName: string) => void;
  setIsSleepOpen: (open: boolean) => void;
}

export function useWildernessSleep({
  setGameState,
  playSound,
  setIsSleepOpen,
}: UseWildernessSleepParams) {
  const handleConfirmSleep = useCallback((hours: number, hpHealed: number, mpHealed: number) => {
    setIsSleepOpen(false);
    let sideEffectsScheduled = false;

    setGameState((prev) => {
      if (prev.rngState !== undefined) {
        setRunRngState(prev.rngState);
      }

      const analysis = analyzeCampsiteSurroundings(prev);
      const ambushResult = rollWildernessAmbush(prev, hours, analysis);
      const nextRngState = getRunRngState();

      if (ambushResult.isAmbushed) {
        // Sleep interrupted by nocturnal ambush!
        const passedHours = ambushResult.interruptedHour;
        const advancedTime = (prev.gameTime + passedHours * 60) % 1440;
        const formattedTime = formatGameTime(advancedTime).timeStr;

        const partialHpRatio = hours > 0 ? passedHours / hours : 0;
        const partialHp = Math.max(1, Math.round(hpHealed * partialHpRatio));
        const partialMp = Math.max(1, Math.round(mpHealed * partialHpRatio));

        const nextStats = {
          ...prev.playerStats,
          hp: Math.min(prev.playerStats.maxHp, prev.playerStats.hp + partialHp),
          mp: Math.min(prev.playerStats.maxMp, prev.playerStats.mp + partialMp),
          exhaustion: Math.max(0, (prev.playerStats.exhaustion || 0) - passedHours * 20),
        };

        const nextLogs = [...prev.logs];
        nextLogs.push({
          id: `ambush_${Date.now()}`,
          text: ambushResult.alertMessage,
          type: 'danger' as const,
          timestamp: formattedTime,
        });

        // Add ambush predators to room and apply partial rest healing to followers
        const folHealRatio = analysis.shelterType === 'field_tent' || analysis.shelterType === 'inn_bed'
          ? Math.min(1.0, (passedHours / Math.max(1, hours)) * 0.75)
          : Math.min(0.45, (passedHours / Math.max(1, hours)) * 0.45);
        const syncedRestFol = healFollowersOnRest(prev.followers, prev.enemies, folHealRatio);
        const nextEnemies = [...syncedRestFol.enemies, ...ambushResult.enemies];

        if (!sideEffectsScheduled) {
          sideEffectsScheduled = true;
          const px = prev.playerX;
          const py = prev.playerY;
          setTimeout(() => {
            playSound('bump');
            if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
              window.dispatchEvent(new CustomEvent('spawn-game-effect', {
                detail: { x: px, y: py, text: `💥 AMBUSH!`, type: 'crit' },
              }));
            }
          }, 0);
        }

        return {
          ...prev,
          playerStats: nextStats,
          gameTime: advancedTime,
          followers: syncedRestFol.followers,
          enemies: nextEnemies,
          logs: nextLogs,
          rngState: nextRngState,
        };
      }

      // Peaceful sleep completed!
      const advancedTime = (prev.gameTime + hours * 60) % 1440;
      const formattedTime = formatGameTime(advancedTime).timeStr;

      const nextStats = {
        ...prev.playerStats,
        hp: Math.min(prev.playerStats.maxHp, prev.playerStats.hp + hpHealed),
        mp: Math.min(prev.playerStats.maxMp, prev.playerStats.mp + mpHealed),
        exhaustion: 0, // Fully purges exhaustion!
      };
      const currentRep = prev.townReputation !== undefined ? prev.townReputation : 100;
      const nextRep = Math.min(100, currentRep + hours * 10);
      let nextGuardsHostile = prev.areGuardsHostile;
      const nextLogs = [...prev.logs];
      if (nextGuardsHostile && nextRep >= 50) {
        nextGuardsHostile = false;
        nextLogs.push({
          id: `pardon_${Date.now()}`,
          text: `⚖️ [TOWN NOTICE]: Your crimes have been pardoned over your period of rest! Town guards are no longer hostile.`,
          type: 'info' as const,
          timestamp: formattedTime,
        });
      }

      // Add positive resting buff based on shelter
      let restingBuff = prev.activeFoodBuff;
      if (analysis.shelterType === 'field_tent') {
        restingBuff = {
          name: '⛺ Insulated Field Rest',
          description: 'Refreshed and insulated from the elements. +2 Defense and +1 Movement Speed.',
          atkBonus: 0,
          defBonus: 2,
          critBonus: 0,
          speedBonus: 1,
          turnsRemaining: 50,
        };
      } else if (analysis.shelterType === 'campfire') {
        restingBuff = {
          name: '🔥 Campfire Hearth Warmth',
          description: 'Basked in the soothing heat of the campfire. +3 Attack Power.',
          atkBonus: 3,
          defBonus: 0,
          critBonus: 0.05,
          speedBonus: 0,
          turnsRemaining: 40,
        };
      }

      // Restore follower health: 100% next to Field Tent or Inn Bed, 50% anywhere else in wilderness
      const peacefulFolRatio =
        analysis.shelterType === 'field_tent' || analysis.shelterType === 'inn_bed'
          ? 1.0
          : analysis.shelterType === 'campfire'
          ? 0.65
          : 0.5;
      const syncedFol = healFollowersOnRest(prev.followers, prev.enemies, peacefulFolRatio);

      const allyHealNote = syncedFol.healedCount > 0
        ? ` Allies recovered (${peacefulFolRatio >= 1 ? 'Full HP' : `${Math.round(peacefulFolRatio * 100)}% HP`}).`
        : '';
      nextLogs.push({
        id: `rest_${Date.now()}`,
        text: `🛏️ [${analysis.title}]: You slept peacefully for ${hours} hour(s) until ${formattedTime}. Restored +${hpHealed} HP and +${mpHealed} MP!${allyHealNote}`,
        type: 'loot' as const,
        timestamp: formattedTime,
      });

      if (!sideEffectsScheduled) {
        sideEffectsScheduled = true;
        const px = prev.playerX;
        const py = prev.playerY;
        setTimeout(() => {
          playSound('loot');
          if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
            window.dispatchEvent(new CustomEvent('spawn-game-effect', {
              detail: { x: px, y: py, text: `Rested +${hpHealed} HP! 💤`, type: 'heal' },
            }));
          }
        }, 0);
      }

      return {
        ...prev,
        playerStats: nextStats,
        gameTime: advancedTime,
        followers: syncedFol.followers,
        enemies: syncedFol.enemies,
        townReputation: nextRep,
        areGuardsHostile: nextGuardsHostile,
        activeFoodBuff: restingBuff,
        logs: nextLogs,
        rngState: nextRngState,
      };
    });
  }, [setIsSleepOpen, setGameState, playSound]);

  return {
    handleConfirmSleep,
  };
}
