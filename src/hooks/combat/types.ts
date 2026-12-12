import { Dispatch, SetStateAction } from 'react';
import { GameState, Enemy, UnlawfulGuardTarget, SoundCallback, LogCallback } from '../../types';
import { SanctumRelic } from '../../utils/relics';

export interface UsePlayerAttackParams {
  gameState: GameState;
  setGameState: Dispatch<SetStateAction<GameState>>;
  addLogMessage: LogCallback;
  playSound: SoundCallback;
  selectedSpellId: string;
  interactWithFollower: (followerEnemy: Enemy) => void;
  setUnlawfulGuardTarget: (target: UnlawfulGuardTarget | null) => void;
  setActiveRelicDraft: (draft: SanctumRelic[] | null) => void;
  gameConfig: {
    levelUpBonuses: {
      xpThresholdMultiplier: number;
      maxHp: number;
      maxMp: number;
      def: number;
      atk: number;
      attributePoints: number;
    };
    worldRates?: {
      equipmentDropRateBonusPerLuck?: number;
    };
  };
}
