import {
  GameState,
  TileType,
  Enemy,
  NPC,
  AppTabSetter,
  SoundCallback,
  LogCallback,
  UnlawfulGuardTarget
} from '../../../types';

export interface UsePlayerTurnMovementProps {
  isPlaying: boolean;
  isGameOver: boolean;
  isVictory: boolean;
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  playSound: SoundCallback;
  addLogMessage: LogCallback;
  executeEnemiesTurn: (px: number, py: number) => void;
  setIsGameOver: (gameOver: boolean) => void;
  setShakeTrigger: React.Dispatch<React.SetStateAction<number>>;
  setActiveTab: AppTabSetter;
  setActiveLockpickingChestIndex: (idx: number | null) => void;
  setIsLockpickingOpen: (open: boolean) => void;
  setUnlawfulGuardTarget: (target: UnlawfulGuardTarget | null) => void;
  handleOverworldStairsTransition: (x: number, y: number, dir: 'up' | 'down') => void;
  handleResourceHarvest: (tile: TileType, x: number, y: number, state: GameState) => boolean;
  handleOpenDoor: (x: number, y: number, state: GameState) => void;
  descendToDungeonFirstFloor: () => void;
  advanceToNextDepth: () => void;
  interactWithNpc: (npc: NPC) => void;
  performPlayerAttack: (enemy: Enemy, index: number, pathPoints: Array<{ x: number; y: number }>) => boolean;
  handleOpenChest: (chestIndex: number, isMimic: boolean) => void;
  hasEquippedTrait: (state: GameState, trait: string) => boolean;
}
