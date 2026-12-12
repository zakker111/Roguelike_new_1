/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Enemy,
  EnemyState,
  EquipmentItem,
  Follower,
  GameState,
  TileType,
} from '../types';
import { LEVEL_HEIGHT, LEVEL_WIDTH } from './gameUtils';
import { isTileWalkableForEntity } from './ai';
import { nextRunInt } from '../engine/rules/DeterministicRng';

export const LUGGAGE_ARCHETYPE_ID = 'luggage';
export const LUGGAGE_BOSS_TYPE = 'TheLuggage';
export const LUGGAGE_NAME = 'The Luggage';
export const LUGGAGE_MAX_WEIGHT = 10;
export const LUGGAGE_LOW_HP_RATIO = 0.25;
export const LUGGAGE_RECOVER_HP_RATIO = 0.45;
export const LUGGAGE_PLAYER_DEFEND_HP_RATIO = 0.35;

export function isLuggageFollower(
  entity: { archetypeId?: string; isLuggage?: boolean; name?: string; type?: string } | null | undefined
): boolean {
  if (!entity) return false;
  if (entity.isLuggage) return true;
  if (entity.archetypeId === LUGGAGE_ARCHETYPE_ID) return true;
  if (entity.type === LUGGAGE_BOSS_TYPE && (entity as Enemy).isFollower) return true;
  const n = (entity.name || '').toLowerCase();
  return n === 'the luggage' || n.includes('the luggage');
}

export function isLuggageBoss(
  entity: { isLuggageBoss?: boolean; type?: string; isFollower?: boolean; name?: string } | null | undefined
): boolean {
  if (!entity || entity.isFollower) return false;
  if (entity.isLuggageBoss) return true;
  if (entity.type === LUGGAGE_BOSS_TYPE) return true;
  const n = (entity.name || '').toLowerCase();
  return n.includes('angry luggage') || n === 'the luggage';
}

export function hasLuggageCompanion(followers: Follower[] | undefined | null): boolean {
  if (!followers || !Array.isArray(followers)) return false;
  return followers.some((f) => f && isLuggageFollower(f));
}

/**
 * Calculates weight in "stone" units for weapons, armor, and gear stored inside The Luggage.
 * Total capacity is 10.0 st (~4 heavy plate/greataxes or ~10 light blades/accessories).
 */
export function calculateEquipmentWeight(item: EquipmentItem | null | undefined): number {
  if (!item) return 0;
  const sub = (item.subType || '').toLowerCase();
  const name = (item.name || '').toLowerCase();

  if (sub === 'scroll' || sub === 'potion' || name.includes('scroll')) {
    return 0.3;
  }
  if (sub === 'amulet' || sub === 'ring' || name.includes('amulet') || name.includes('ring')) {
    return 0.5;
  }

  let weight = 1.5;

  if (item.type === 'weapon') {
    if (
      sub.includes('dagger') ||
      sub.includes('knife') ||
      sub.includes('wand') ||
      name.includes('dagger') ||
      name.includes('wand')
    ) {
      weight = 0.9;
    } else if (
      sub.includes('greatsword') ||
      sub.includes('battleaxe') ||
      sub.includes('warhammer') ||
      sub.includes('halberd') ||
      name.includes('greatsword') ||
      name.includes('battleaxe') ||
      name.includes('warhammer') ||
      item.isTwoHanded
    ) {
      weight = 2.6;
    } else if (sub.includes('bow') || sub.includes('staff') || sub.includes('spear')) {
      weight = 1.6;
    } else {
      weight = 1.5;
    }
    if ((item.damage || 0) >= 20) weight += 0.3;
  } else {
    // Armor / Shields / Helmets / Boots / Gloves
    if (sub === 'gloves' || sub === 'boots' || name.includes('boots') || name.includes('gauntlet')) {
      weight = 1.0;
    } else if (sub === 'helmet' || name.includes('helm') || name.includes('crown') || name.includes('hood')) {
      weight = 1.2;
    } else if (sub === 'shield' || name.includes('shield') || name.includes('buckler')) {
      weight = name.includes('tower') ? 2.6 : 1.8;
    } else if (
      name.includes('plate') ||
      name.includes('obsidian') ||
      name.includes('dragon') ||
      (item.defense || 0) >= 10
    ) {
      weight = 2.8;
    } else {
      weight = 1.8;
    }
  }

  return Math.round(weight * 10) / 10;
}

export function getLuggageUsedWeight(follower: Follower | null | undefined): number {
  if (!follower || !Array.isArray(follower.inventory)) return 0;
  const sum = follower.inventory.reduce((acc, item) => acc + calculateEquipmentWeight(item), 0);
  return Math.round(sum * 10) / 10;
}

export function getLuggageMaxWeight(follower: Follower | null | undefined): number {
  return follower?.maxCarryWeight ?? LUGGAGE_MAX_WEIGHT;
}

export function canLuggageStoreItem(
  follower: Follower | null | undefined,
  item: EquipmentItem
): { allowed: boolean; itemWeight: number; usedWeight: number; maxWeight: number } {
  const itemWeight = calculateEquipmentWeight(item);
  const usedWeight = getLuggageUsedWeight(follower);
  const maxWeight = getLuggageMaxWeight(follower);
  return {
    allowed: Math.round((usedWeight + itemWeight) * 10) / 10 <= maxWeight,
    itemWeight,
    usedWeight,
    maxWeight,
  };
}

export function findNearbyLuggageTile(
  px: number,
  py: number,
  map: TileType[][],
  enemies: Enemy[],
  minDist = 3,
  maxDist = 8
): { x: number; y: number } | null {
  const mapH = map?.length || LEVEL_HEIGHT;
  const mapW = map?.[0]?.length || LEVEL_WIDTH;
  const candidates: { x: number; y: number }[] = [];

  for (let dy = -maxDist; dy <= maxDist; dy++) {
    for (let dx = -maxDist; dx <= maxDist; dx++) {
      const dist = Math.abs(dx) + Math.abs(dy);
      if (dist < minDist || dist > maxDist) continue;
      const tx = px + dx;
      const ty = py + dy;
      if (tx < 1 || tx >= mapW - 1 || ty < 1 || ty >= mapH - 1) continue;
      const tile = map[ty]?.[tx];
      if (!isTileWalkableForEntity(tile, { canOpenDoors: false })) continue;
      if (enemies.some((e) => e.hp > 0 && e.x === tx && e.y === ty)) continue;
      candidates.push({ x: tx, y: ty });
    }
  }

  if (candidates.length === 0) return null;
  return candidates[nextRunInt(0, candidates.length - 1)];
}

export function createLuggageBossEnemy(
  x: number,
  y: number,
  playerLevel = 1,
  chaosTier = 0
): Enemy {
  const lvlBonus = Math.max(0, playerLevel - 1);
  const maxHp = 95 + lvlBonus * 14 + chaosTier * 15;
  return {
    id: `luggage_boss_${Date.now()}_${nextRunInt(0, 999)}`,
    x,
    y,
    type: LUGGAGE_BOSS_TYPE,
    name: 'Angry Luggage',
    hp: maxHp,
    maxHp,
    atk: 11 + Math.floor(lvlBonus * 1.5),
    def: 5 + Math.floor(lvlBonus / 2),
    range: 1,
    speed: 1.0,
    color: '#d97706',
    char: '🧳',
    state: EnemyState.Chasing,
    isElite: true,
    isBoss: true,
    isLuggageBoss: true,
    difficultyTier: 'tough',
    aiRole: 'melee',
    patrolPath: [],
    patrolIndex: 0,
    debuffs: [],
    tags: ['sapient_pearwood', 'many_legs'],
  };
}

export function createLuggageFollower(initialHp?: number): Follower {
  const maxHp = 140;
  const clampedHp = initialHp !== undefined ? Math.max(1, Math.min(maxHp, initialHp)) : maxHp;
  return {
    id: `fol_luggage_${Date.now()}`,
    name: LUGGAGE_NAME,
    archetypeId: LUGGAGE_ARCHETYPE_ID,
    role: 'Sapient Pearwood Chest',
    char: '🧳',
    color: '#d97706',
    hp: clampedHp,
    maxHp,
    atk: 18,
    def: 10,
    level: 1,
    xp: 0,
    xpNext: 999999,
    mode: 'follow',
    equipment: {
      weapon: null,
      armor: null,
    },
    inventory: [],
    injuries: [],
    personality: 'Homicidally grumpy mahogany chest with hundreds of scurrying bare legs',
    temperament: 'Mute, Indestructible & Bizarrely Loyal',
    isLuggage: true,
    storedGold: 0,
    maxCarryWeight: LUGGAGE_MAX_WEIGHT,
  };
}

export function createLuggageAllyEnemy(follower: Follower, x: number, y: number): Enemy {
  return {
    id: `fol_${follower.id}_${Date.now()}`,
    x,
    y,
    type: LUGGAGE_BOSS_TYPE,
    name: follower.name || LUGGAGE_NAME,
    hp: Math.max(1, follower.hp),
    maxHp: follower.maxHp || 140,
    atk: follower.atk || 18,
    def: follower.def || 10,
    range: 1,
    speed: 1.0,
    color: follower.color || '#d97706',
    char: '🧳',
    state: EnemyState.Chasing,
    isElite: false,
    isFollower: true,
    isLuggage: true,
    archetypeId: LUGGAGE_ARCHETYPE_ID,
    followerId: follower.id,
    patrolPath: [],
    patrolIndex: 0,
    debuffs: [],
    luggageWanderTurns: 0,
    luggageWanderCooldown: 18,
  };
}

export function isLuggageBossSubdued(enemy: Enemy): boolean {
  if (!isLuggageBoss(enemy)) return false;
  const threshold = Math.max(1, Math.floor(enemy.maxHp * LUGGAGE_LOW_HP_RATIO));
  return enemy.hp <= threshold;
}

export function subdueLuggageBossToCompanion(
  bossEnemy: Enemy,
  currentFollowers: Follower[],
  playerLevel = 1
): {
  follower: Follower;
  allyEnemy: Enemy;
  xpReward: number;
  logText: string;
} | null {
  if (hasLuggageCompanion(currentFollowers)) return null;

  const follower = createLuggageFollower();
  const allyEnemy = createLuggageAllyEnemy(follower, bossEnemy.x, bossEnemy.y);
  const xpReward = 80 + Math.max(0, playerLevel - 1) * 12;

  return {
    follower,
    allyEnemy,
    xpReward,
    logText: `🧳✨ [RARE COMPANION ACQUIRED]: Battered into grudging respect, The Luggage clicks its brass lock thoughtfully, swallows a stray pebble, and trots to your side on hundreds of tiny legs! (Holds up to ${LUGGAGE_MAX_WEIGHT} st of gear & infinite gold — no party slot required!)`,
  };
}

export function tryTriggerLuggageBossEvent(
  state: Pick<GameState, 'followers' | 'enemies' | 'playerX' | 'playerY' | 'map' | 'playerStats' | 'chaosScore' | 'biome' | 'caravanTravel'>
): { spawned: boolean; enemy?: Enemy; logText?: string } {
  if (hasLuggageCompanion(state.followers)) {
    return { spawned: false };
  }
  if (state.enemies?.some((e) => e.hp > 0 && isLuggageBoss(e))) {
    return { spawned: false };
  }
  if (state.caravanTravel?.isTacticalCombat || state.biome === 'town') {
    return { spawned: false };
  }

  const spot = findNearbyLuggageTile(state.playerX, state.playerY, state.map, state.enemies || []);
  if (!spot) {
    return { spawned: false };
  }

  const enemy = createLuggageBossEnemy(
    spot.x,
    spot.y,
    state.playerStats?.level || 1,
    Math.floor((state.chaosScore || 0) / 25)
  );

  return {
    spawned: true,
    enemy,
    logText: `🧳⚡ [RANDOM EVENT — THE LUGGAGE]: Out of nowhere, an angry Sapient Pearwood travel chest bursts across the floor on hundreds of pattering tiny legs, brass lid snapping murderously! Subdue this minor boss to low HP to earn a legendary companion!`,
  };
}

export function depositGoldToLuggage(
  playerGold: number,
  follower: Follower,
  amount: number
): { nextPlayerGold: number; nextFollower: Follower; transferred: number } {
  const safeAmount = Math.max(0, Math.min(Math.floor(playerGold), Math.floor(amount)));
  const currentStored = follower.storedGold ?? 0;
  return {
    nextPlayerGold: playerGold - safeAmount,
    nextFollower: {
      ...follower,
      storedGold: currentStored + safeAmount,
    },
    transferred: safeAmount,
  };
}

export function withdrawGoldFromLuggage(
  playerGold: number,
  follower: Follower,
  amount: number
): { nextPlayerGold: number; nextFollower: Follower; transferred: number } {
  const currentStored = follower.storedGold ?? 0;
  const safeAmount = Math.max(0, Math.min(currentStored, Math.floor(amount)));
  return {
    nextPlayerGold: playerGold + safeAmount,
    nextFollower: {
      ...follower,
      storedGold: currentStored - safeAmount,
    },
    transferred: safeAmount,
  };
}
