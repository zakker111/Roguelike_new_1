import { Dispatch, SetStateAction, useCallback } from 'react';
import { GameState, Quest, SoundCallback, LogCallback } from '../types';
import { applyPlayerXpAndLevelUps } from '../utils/levelUp';
import { formatGameTime } from '../utils/overworld';

export interface UseQuestsAndGuildParams {
  setGameState: Dispatch<SetStateAction<GameState>>;
  addLog: LogCallback;
  playSound: SoundCallback;
}

export function useQuestsAndGuild({ setGameState, playSound }: UseQuestsAndGuildParams) {
  const acceptGuildQuest = useCallback((quest: Quest) => {
    let soundScheduled = false;

    setGameState((prev) => {
      const activeQuests = prev.quests || [];
      const timeStr = formatGameTime(prev.gameTime).timeStr;
      if (activeQuests.some((q) => q.id === quest.id)) {
        return {
          ...prev,
          logs: [...prev.logs, {
            id: `quest_dup_${Date.now()}`,
            text: `📜 Quest "${quest.title}" is already accepted.`,
            type: 'info' as const,
            timestamp: timeStr,
          }],
        };
      }

      if (!soundScheduled) {
        soundScheduled = true;
        setTimeout(() => playSound('loot'), 0);
      }

      return {
        ...prev,
        quests: [...activeQuests, { ...quest, status: 'active' }],
        logs: [...prev.logs, {
          id: `quest_acc_${Date.now()}`,
          text: `⚔️ Guild Contract Accepted: "${quest.title}". ${quest.description}`,
          type: 'quest' as const,
          timestamp: timeStr,
        }],
      };
    });
  }, [setGameState, playSound]);

  const claimQuestReward = useCallback((questId: string) => {
    let soundScheduled = false;

    setGameState((prev) => {
      const activeQuests = prev.quests || [];
      const quest = activeQuests.find((q) => q.id === questId);
      if (!quest || quest.status !== 'completed') return prev;

      const remainingQuests = activeQuests.filter((q) => q.id !== questId);
      const nextGold = (prev.playerStats?.gold ?? 0) + quest.rewardGold;
      const { nextStats, levelsGained, levelUpLogs } = applyPlayerXpAndLevelUps(
        {
          ...prev.playerStats,
          gold: nextGold,
        },
        quest.rewardXp
      );

      if (!soundScheduled) {
        soundScheduled = true;
        const cue = levelsGained > 0 ? 'levelUp' : 'victory';
        setTimeout(() => playSound(cue), 0);
      }

      const timeStr = formatGameTime(prev.gameTime).timeStr;
      const newLogs = [
        {
          id: `quest_claim_${Date.now()}`,
          text: `🏆 Quest Complete! "${quest.title}". Claimed +${quest.rewardGold}g and +${quest.rewardXp} XP.`,
          type: 'quest' as const,
          timestamp: timeStr,
        },
        ...levelUpLogs.map((msg, idx) => ({
          id: `lvl_quest_${Date.now()}_${idx}`,
          text: msg,
          type: 'craft' as const,
          timestamp: timeStr,
        })),
      ];

      return {
        ...prev,
        quests: remainingQuests,
        logs: [...prev.logs, ...newLogs],
        playerStats: nextStats,
      };
    });
  }, [setGameState, playSound]);

  return {
    acceptGuildQuest,
    claimQuestReward,
  };
}


