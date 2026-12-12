/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Enemy, EquipmentItem, Follower } from '../types';
import { getItemWeight, getMaterialUnitWeight } from './itemWeight';
import { getLuggageMaxWeight, getLuggageUsedWeight, isLuggageFollower } from './luggageCompanion';
import { isSpecialCat } from './specialCats';

export interface FollowerConsumableDef {
  id: string;
  name: string;
  emoji: string;
  healAmount: number;
  healPercent?: number;
  kind: 'potion' | 'food';
}

export const FOLLOWER_CONSUMABLES: Record<string, FollowerConsumableDef> = {
  potion_full_rejuv: {
    id: 'potion_full_rejuv',
    name: 'Elixir of Rejuvenation',
    emoji: '✨',
    healAmount: 999,
    healPercent: 1.0,
    kind: 'potion',
  },
  potion_full_rejuvenation: {
    id: 'potion_full_rejuvenation',
    name: 'Royal Elixir of Restoration',
    emoji: '🌟',
    healAmount: 999,
    healPercent: 1.0,
    kind: 'potion',
  },
  potion_medium_hp: {
    id: 'potion_medium_hp',
    name: 'Greater Health Potion',
    emoji: '🧪',
    healAmount: 55,
    kind: 'potion',
  },
  potion_hp: {
    id: 'potion_hp',
    name: 'Health Potion',
    emoji: '🧪',
    healAmount: 25,
    kind: 'potion',
  },
  mat_cooked_prime_meat: {
    id: 'mat_cooked_prime_meat',
    name: 'Roasted Prime Steak',
    emoji: '🥩',
    healAmount: 40,
    kind: 'food',
  },
  mat_cooked_pie: {
    id: 'mat_cooked_pie',
    name: 'Hearty Meat Pie',
    emoji: '🥧',
    healAmount: 35,
    kind: 'food',
  },
  mat_cooked_fish: {
    id: 'mat_cooked_fish',
    name: 'Grilled River Fish',
    emoji: '🐟',
    healAmount: 25,
    kind: 'food',
  },
  mat_cooked_meat: {
    id: 'mat_cooked_meat',
    name: 'Cooked Meat Ration',
    emoji: '🍖',
    healAmount: 20,
    kind: 'food',
  },
  mat_seppo_hooch: {
    id: 'mat_seppo_hooch',
    name: "Seppo's Spiced Tonic",
    emoji: '🍾',
    healAmount: 18,
    kind: 'food',
  },
  mat_bread: {
    id: 'mat_bread',
    name: 'Traveller Bread Loaf',
    emoji: '🍞',
    healAmount: 15,
    kind: 'food',
  },
  mat_beer: {
    id: 'mat_beer',
    name: 'Frothy Tavern Ale',
    emoji: '🍺',
    healAmount: 8,
    kind: 'food',
  },
  mat_berry: {
    id: 'mat_berry',
    name: 'Wild Berries',
    emoji: '🫐',
    healAmount: 6,
    kind: 'food',
  },
  mat_raw_meat: {
    id: 'mat_raw_meat',
    name: 'Raw Meat Strip',
    emoji: '🥩',
    healAmount: 6,
    kind: 'food',
  },
  mat_raw_fish: {
    id: 'mat_raw_fish',
    name: 'Fresh Raw Fish',
    emoji: '🐠',
    healAmount: 6,
    kind: 'food',
  },
};

export const FOLLOWER_CONSUMABLE_IDS = Object.keys(FOLLOWER_CONSUMABLES);

export function isFollowerConsumableId(id: string): boolean {
  return Boolean(FOLLOWER_CONSUMABLES[id]);
}

/**
 * Resolves effective STR for a companion follower (explicit value or archetype default).
 */
export function getFollowerStr(follower: Follower | null | undefined): number {
  if (!follower) return 10;
  if (typeof follower.str === 'number' && follower.str > 0) return follower.str;
  if (isLuggageFollower(follower)) return 25;
  if (isSpecialCat(follower)) return 5;
  const nameLower = (follower.name || '').toLowerCase();
  if (follower.archetypeId === 'berserker' || nameLower.includes('arto')) return 18;
  if (follower.archetypeId === 'guard' || follower.archetypeId === 'merchant_guard') return 14;
  if (follower.archetypeId === 'thief') return 10;
  return 10 + Math.floor(Math.max(0, (follower.level || 1) - 1) / 2);
}

/**
 * Computes maximum carry capacity (kg) based on follower STR.
 * The Luggage keeps its special 10.0 st dimensional vault limit.
 */
export function getFollowerMaxCarryWeight(follower: Follower | null | undefined): number {
  if (!follower) return 0;
  if (isLuggageFollower(follower)) {
    return getLuggageMaxWeight(follower);
  }
  if (typeof follower.maxCarryWeight === 'number' && follower.maxCarryWeight > 0) {
    return follower.maxCarryWeight;
  }
  const str = getFollowerStr(follower);
  return Math.round((8 + str * 2.5) * 10) / 10;
}

/**
 * Computes total carried weight of equipment and consumables in a follower's bag.
 */
export function getFollowerUsedWeight(follower: Follower | null | undefined): number {
  if (!follower) return 0;
  if (isLuggageFollower(follower)) {
    return getLuggageUsedWeight(follower);
  }

  let total = 0;
  if (Array.isArray(follower.inventory)) {
    for (const item of follower.inventory) {
      if (!item) continue;
      const qty = item.quantity || 1;
      total += getItemWeight(item) * qty;
    }
  }
  if (follower.consumables) {
    for (const [matId, qty] of Object.entries(follower.consumables)) {
      if (qty > 0) {
        total += getMaterialUnitWeight(matId) * qty;
      }
    }
  }
  return Math.round(total * 10) / 10;
}

export function canFollowerCarryWeight(
  follower: Follower | null | undefined,
  additionalKg: number
): { allowed: boolean; usedWeight: number; maxWeight: number; newWeight: number } {
  const usedWeight = getFollowerUsedWeight(follower);
  const maxWeight = getFollowerMaxCarryWeight(follower);
  const newWeight = Math.round((usedWeight + additionalKg) * 10) / 10;
  return {
    allowed: newWeight <= maxWeight,
    usedWeight,
    maxWeight,
    newWeight,
  };
}

export function canFollowerCarryItem(
  follower: Follower | null | undefined,
  item: EquipmentItem
): { allowed: boolean; itemWeight: number; usedWeight: number; maxWeight: number } {
  const itemWeight = getItemWeight(item);
  const res = canFollowerCarryWeight(follower, itemWeight);
  return {
    allowed: res.allowed,
    itemWeight,
    usedWeight: res.usedWeight,
    maxWeight: res.maxWeight,
  };
}

/**
 * Restores HP for all living followers on rest (tent, tavern, bed, safehouse, or wilderness sleep)
 * and keeps active follower actors in `enemies` synchronized.
 */
export function healFollowersOnRest(
  followers: Follower[] | undefined,
  enemies: Enemy[] | undefined,
  ratio: number
): { followers: Follower[]; enemies: Enemy[]; healedCount: number } {
  const safeFollowers = Array.isArray(followers) ? followers : [];
  const safeEnemies = Array.isArray(enemies) ? enemies : [];
  let healedCount = 0;

  const hpByFollowerId = new Map<string, number>();

  const nextFollowers = safeFollowers.map((f) => {
    if (!f || f.hp <= 0) return f;
    const maxHp = Math.max(1, f.maxHp || 1);
    const nextHp =
      ratio >= 1
        ? maxHp
        : Math.min(maxHp, f.hp + Math.max(1, Math.round(maxHp * Math.max(0, ratio))));
    if (nextHp > f.hp) {
      healedCount += 1;
    }
    hpByFollowerId.set(f.id, nextHp);
    return {
      ...f,
      hp: nextHp,
    };
  });

  const nextEnemies = safeEnemies.map((e) => {
    if (!e.isFollower) return e;
    const matchedId =
      (e.followerId && hpByFollowerId.has(e.followerId) ? e.followerId : undefined) ||
      safeFollowers.find((f) => f && e.id?.includes(f.id))?.id;
    if (!matchedId) return e;
    const syncedHp = hpByFollowerId.get(matchedId);
    if (syncedHp === undefined) return e;
    return {
      ...e,
      hp: syncedHp,
    };
  });

  return { followers: nextFollowers, enemies: nextEnemies, healedCount };
}

/**
 * Transfers 1 consumable potion/food from player inventory to a follower bag within weight capacity.
 */
export function giveConsumableToFollower(
  inventoryMaterials: Record<string, number>,
  followers: Follower[],
  followerId: string,
  itemId: string
): {
  success: boolean;
  reason?: string;
  nextMaterials: Record<string, number>;
  nextFollowers: Follower[];
} {
  if (!isFollowerConsumableId(itemId)) {
    return { success: false, reason: 'Unsupported consumable item.', nextMaterials: inventoryMaterials, nextFollowers: followers };
  }
  const available = inventoryMaterials[itemId] || 0;
  if (available <= 0) {
    return { success: false, reason: 'None left in your bag.', nextMaterials: inventoryMaterials, nextFollowers: followers };
  }
  const target = followers.find((f) => f && f.id === followerId);
  if (!target) {
    return { success: false, reason: 'Follower not found.', nextMaterials: inventoryMaterials, nextFollowers: followers };
  }
  if (isLuggageFollower(target)) {
    return { success: false, reason: 'The Luggage only stores equipment and gold.', nextMaterials: inventoryMaterials, nextFollowers: followers };
  }

  const unitWeight = getMaterialUnitWeight(itemId);
  const weightCheck = canFollowerCarryWeight(target, unitWeight);
  if (!weightCheck.allowed) {
    return {
      success: false,
      reason: `${target.name} is at carry weight limit (${weightCheck.usedWeight.toFixed(1)}/${weightCheck.maxWeight.toFixed(1)} kg).`,
      nextMaterials: inventoryMaterials,
      nextFollowers: followers,
    };
  }

  const nextMaterials = {
    ...inventoryMaterials,
    [itemId]: available - 1,
  };
  const nextFollowers = followers.map((f) => {
    if (f.id !== followerId) return f;
    const currentCons = f.consumables || {};
    return {
      ...f,
      consumables: {
        ...currentCons,
        [itemId]: (currentCons[itemId] || 0) + 1,
      },
    };
  });

  return { success: true, nextMaterials, nextFollowers };
}

/**
 * Takes 1 consumable potion/food back from a follower bag into player inventory.
 */
export function takeConsumableFromFollower(
  inventoryMaterials: Record<string, number>,
  followers: Follower[],
  followerId: string,
  itemId: string
): {
  success: boolean;
  nextMaterials: Record<string, number>;
  nextFollowers: Follower[];
} {
  const target = followers.find((f) => f && f.id === followerId);
  const carried = target?.consumables?.[itemId] || 0;
  if (!target || carried <= 0) {
    return { success: false, nextMaterials: inventoryMaterials, nextFollowers: followers };
  }

  const nextMaterials = {
    ...inventoryMaterials,
    [itemId]: (inventoryMaterials[itemId] || 0) + 1,
  };

  const nextFollowers = followers.map((f) => {
    if (f.id !== followerId) return f;
    const nextCons = { ...(f.consumables || {}) };
    if (carried <= 1) {
      delete nextCons[itemId];
    } else {
      nextCons[itemId] = carried - 1;
    }
    return {
      ...f,
      consumables: nextCons,
    };
  });

  return { success: true, nextMaterials, nextFollowers };
}

/**
 * Consumes a carried healing potion/food on a follower immediately.
 */
export function consumeFollowerItem(
  followers: Follower[],
  enemies: Enemy[],
  followerId: string,
  itemId: string
): {
  used: boolean;
  healAmount: number;
  itemName: string;
  nextFollowers: Follower[];
  nextEnemies: Enemy[];
} {
  const def = FOLLOWER_CONSUMABLES[itemId];
  const target = followers.find((f) => f && f.id === followerId);
  if (!def || !target || target.hp <= 0 || target.hp >= target.maxHp) {
    return { used: false, healAmount: 0, itemName: def?.name || itemId, nextFollowers: followers, nextEnemies: enemies };
  }
  const carried = target.consumables?.[itemId] || 0;
  if (carried <= 0) {
    return { used: false, healAmount: 0, itemName: def.name, nextFollowers: followers, nextEnemies: enemies };
  }

  const maxHp = Math.max(1, target.maxHp || 1);
  const rawHeal = def.healPercent ? Math.round(maxHp * def.healPercent) : def.healAmount;
  const newHp = Math.min(maxHp, target.hp + rawHeal);
  const actualHeal = Math.max(0, newHp - target.hp);

  const nextFollowers = followers.map((f) => {
    if (f.id !== followerId) return f;
    const nextCons = { ...(f.consumables || {}) };
    if (carried <= 1) delete nextCons[itemId];
    else nextCons[itemId] = carried - 1;
    return {
      ...f,
      hp: newHp,
      consumables: nextCons,
    };
  });

  const nextEnemies = enemies.map((e) => {
    if (e.isFollower && (e.followerId === followerId || e.id?.includes(followerId))) {
      return { ...e, hp: newHp };
    }
    return e;
  });

  return {
    used: true,
    healAmount: actualHeal,
    itemName: def.name,
    nextFollowers,
    nextEnemies,
  };
}

/**
 * Picks the best carried consumable id for an injured follower based on missing HP.
 */
function pickBestConsumableForDeficit(
  consumables: Record<string, number> | undefined,
  deficit: number,
  maxHp: number
): string | null {
  if (!consumables) return null;
  const available = Object.entries(consumables)
    .filter(([id, qty]) => qty > 0 && FOLLOWER_CONSUMABLES[id])
    .map(([id]) => ({
      id,
      def: FOLLOWER_CONSUMABLES[id],
      effectiveHeal: FOLLOWER_CONSUMABLES[id].healPercent
        ? Math.round(maxHp * FOLLOWER_CONSUMABLES[id].healPercent!)
        : FOLLOWER_CONSUMABLES[id].healAmount,
    }));

  if (available.length === 0) return null;

  // Prefer items that don't waste huge full-rejuv elixirs on small scratches unless critically hurt
  const sufficient = available
    .filter((entry) => entry.effectiveHeal >= deficit)
    .sort((a, b) => a.effectiveHeal - b.effectiveHeal);
  if (sufficient.length > 0) {
    return sufficient[0].id;
  }

  // Otherwise pick the strongest healer available
  available.sort((a, b) => b.effectiveHeal - a.effectiveHeal);
  return available[0].id;
}

/**
 * Runs per-turn passive HP regeneration (+1 HP every 5 turns when injured)
 * and emergency consumable auto-healing (when HP <= 45% maxHp) for living followers.
 */
export function processFollowerPassiveRegenAndAutoHeal(
  followers: Follower[],
  enemies: Enemy[],
  turnsPlayed: number
): {
  nextFollowers: Follower[];
  nextEnemies: Enemy[];
  logs: string[];
  floaters: Array<{ x: number; y: number; text: string; type: 'heal' }>;
} {
  let workingFollowers = followers.map((f) => ({ ...f }));
  let workingEnemies = enemies.map((e) => ({ ...e }));
  const logs: string[] = [];
  const floaters: Array<{ x: number; y: number; text: string; type: 'heal' }> = [];

  for (let idx = 0; idx < workingFollowers.length; idx++) {
    const fol = workingFollowers[idx];
    if (!fol || fol.hp <= 0 || isLuggageFollower(fol)) continue;

    const actorIdx = workingEnemies.findIndex(
      (e) => e.isFollower && (e.followerId === fol.id || e.id?.includes(fol.id))
    );
    const currentHp = actorIdx !== -1 ? workingEnemies[actorIdx].hp : fol.hp;
    if (currentHp <= 0) {
      workingFollowers[idx] = { ...fol, hp: 0 };
      continue;
    }

    const maxHp = Math.max(1, fol.maxHp || 1);
    workingFollowers[idx] = { ...fol, hp: currentHp };

    // 1. Auto-use carried healing potion/food when injured <= 45% maxHp
    if (currentHp <= Math.ceil(maxHp * 0.45)) {
      const pickedId = pickBestConsumableForDeficit(fol.consumables, maxHp - currentHp, maxHp);
      if (pickedId) {
        const res = consumeFollowerItem(workingFollowers, workingEnemies, fol.id, pickedId);
        if (res.used) {
          workingFollowers = res.nextFollowers;
          workingEnemies = res.nextEnemies;
          const actor = actorIdx !== -1 ? workingEnemies[actorIdx] : null;
          logs.push(
            `🩹 [ALLY CARE]: ${fol.name} consumes ${FOLLOWER_CONSUMABLES[pickedId].emoji} ${res.itemName} to recover +${res.healAmount} HP!`
          );
          if (actor) {
            floaters.push({ x: actor.x, y: actor.y, text: `+${res.healAmount} HP`, type: 'heal' });
          }
          continue;
        }
      }
    }

    // 2. Passive natural HP regeneration (+1 HP every 5 turns when below max HP)
    if (currentHp < maxHp && turnsPlayed > 0 && turnsPlayed % 5 === 0) {
      const regenHp = Math.min(maxHp, currentHp + 1);
      workingFollowers[idx] = { ...workingFollowers[idx], hp: regenHp };
      if (actorIdx !== -1) {
        workingEnemies[actorIdx] = { ...workingEnemies[actorIdx], hp: regenHp };
      }
    }
  }

  return {
    nextFollowers: workingFollowers,
    nextEnemies: workingEnemies,
    logs,
    floaters,
  };
}
