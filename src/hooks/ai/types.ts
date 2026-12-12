import { Dispatch, MutableRefObject, SetStateAction } from 'react';
import {
  BloodSplatter,
  Corpse,
  Enemy,
  GameState,
  GameLogMessage,
  PlayerEffect,
  EquipmentItem,
  CaravanTravelState,
  PlayerStats,
  Scar,
  SoundCallback,
  TileType,
  ElementalTile
} from '../../types';

export type FoodBuff = NonNullable<GameState['activeFoodBuff']>;
export type DefeatedEnemyCounts = Record<string, number>;

export interface UseEnemyAIParams {
  gameStateRef?: MutableRefObject<GameState>;
  setGameState: Dispatch<SetStateAction<GameState>>;
  addLogMessage?: (text: string, type?: GameLogMessage['type']) => void;
  playSound: SoundCallback;
  hasEquippedTrait: (gs: GameState, traitKey: string) => boolean;
}

export interface TurnEnvironmentResult {
  playerHp: number;
  playerMp: number;
  updatedStats: PlayerStats;
  updatedEffects: PlayerEffect[];
  nextFoodBuff: FoodBuff | undefined;
  activeScars: Scar[];
  nextWeather: 'clear' | 'rainy' | 'foggy' | 'snowy' | 'sandstorm' | 'blizzard' | 'ashfall' | 'tidal_surge';
  nextSeason: 'spring' | 'summer' | 'autumn' | 'winter';
  nextTimeVal: number;
  nextRep: number;
  nextGuardsHostile: boolean;
  nextRestockTime: number;
  merchantGoldUpdate: Record<string, number>;
  merchantStockUpdate: Record<string, Record<string, number>>;
  nextCorpses: Corpse[];
  nextSplatters: BloodSplatter[];
  gmStateUpdates: Partial<GameState>;
  staticLogs: string[];
  nextEnemies: Enemy[];
  nextElementalFields?: ElementalTile[];
  mapModifications?: { x: number; y: number; newTile: TileType }[];
}

export interface HostileCombatResult {
  playerHp: number;
  incomingPlayerDamage: number;
  incomingPlayerHits: number;
  hadPlayerCrit: boolean;
  hadPlayerBrace: boolean;
  lastAttackerX?: number;
  lastAttackerY?: number;
  nextArmor?: EquipmentItem;
  nextHelmet?: EquipmentItem;
  nextGloves?: EquipmentItem;
  nextBoots?: EquipmentItem;
  nextShield?: EquipmentItem;
  activeScars: Scar[];
  updatedEffects: PlayerEffect[];
  nextCaravanTravel?: CaravanTravelState;
  nextDefeatedCounts: DefeatedEnemyCounts;
  staticLogs: string[];
}

export interface FollowerAIParams {
  e: Enemy;
  i: number;
  px: number;
  py: number;
  prev: GameState;
  nextGuardsHostile: boolean;
  nextEnemies: Enemy[];
  updatedEnemiesList: Enemy[];
  updatedStats: PlayerStats;
  nextDefeatedCounts: DefeatedEnemyCounts;
  staticLogs: string[];
  playSound: SoundCallback;
  applyDamageToEnemy: (target: Enemy, dmg: number) => boolean;
}

export interface FollowerActionResult {
  e: Enemy;
  nextDefeatedCounts: DefeatedEnemyCounts;
}

export interface TownGuardAIParams {
  e: Enemy;
  i: number;
  px: number;
  py: number;
  prev: GameState;
  nextEnemies: Enemy[];
  updatedEnemiesList: Enemy[];
  nextDefeatedCounts: DefeatedEnemyCounts;
  staticLogs: string[];
  playSound: SoundCallback;
  applyDamageToEnemy: (target: Enemy, dmg: number) => boolean;
}

export interface TownGuardActionResult {
  e: Enemy;
  nextDefeatedCounts: DefeatedEnemyCounts;
}

