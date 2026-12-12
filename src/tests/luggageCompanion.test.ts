/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LuggageIcon } from '../components/LuggageIcon';
import { renderLuggageSprite } from '../canvas/luggageSpriteRenderer';
import {
  LUGGAGE_MAX_WEIGHT,
  calculateEquipmentWeight,
  getLuggageUsedWeight,
  canLuggageStoreItem,
  createLuggageBossEnemy,
  createLuggageFollower,
  createLuggageAllyEnemy,
  isLuggageBoss,
  isLuggageBossSubdued,
  isLuggageFollower,
  hasLuggageCompanion,
  subdueLuggageBossToCompanion,
  tryTriggerLuggageBossEvent,
  depositGoldToLuggage,
  withdrawGoldFromLuggage,
} from '../utils/luggageCompanion';
import { getStandardFollowerCount } from '../utils/specialCats';
import { getCompanionAdvice } from '../utils/companionAdvice';
import { processFollowerTurn } from '../hooks/ai/useFollowerAI';
import { spawnFollowersOnLevelLoadByReset } from '../world/dungeon/dungeonEntities';
import { migrateSaveData } from '../hooks/useSaveLoad';
import { EnemyState, EquipmentItem, Follower, TileType } from '../types';

function makeEquip(overrides: Partial<EquipmentItem>): EquipmentItem {
  return {
    id: `eq_${Math.random()}`,
    name: 'Test Item',
    type: 'weapon',
    subType: 'sword',
    damage: 10,
    defense: 0,
    rarity: 'common',
    description: 'test',
    ...overrides,
  } as EquipmentItem;
}

describe('The Luggage — Sapient Pearwood Event & Rare Companion', () => {
  it('triggers Angry Luggage minor-boss event until subdued and recruited, then blocks duplicate events', () => {
    const map = Array(20).fill(null).map(() => Array(20).fill(TileType.Floor));

    const firstEvent = tryTriggerLuggageBossEvent({
      followers: [],
      enemies: [],
      playerX: 10,
      playerY: 10,
      map,
      playerStats: { level: 3 } as any,
      chaosScore: 10,
      biome: 'forest',
      caravanTravel: undefined,
    });

    expect(firstEvent.spawned).toBe(true);
    expect(firstEvent.enemy).toBeDefined();
    expect(isLuggageBoss(firstEvent.enemy)).toBe(true);
    expect(firstEvent.enemy!.isBoss).toBe(true);

    // Blocked while an active Angry Luggage boss is already on the map
    const duplicateActiveEvent = tryTriggerLuggageBossEvent({
      followers: [],
      enemies: [firstEvent.enemy!],
      playerX: 10,
      playerY: 10,
      map,
      playerStats: { level: 3 } as any,
      chaosScore: 10,
      biome: 'forest',
      caravanTravel: undefined,
    });
    expect(duplicateActiveEvent.spawned).toBe(false);

    // Blocked in towns
    const townEvent = tryTriggerLuggageBossEvent({
      followers: [],
      enemies: [],
      playerX: 10,
      playerY: 10,
      map,
      playerStats: { level: 3 } as any,
      chaosScore: 10,
      biome: 'town',
      caravanTravel: undefined,
    });
    expect(townEvent.spawned).toBe(false);

    // Subdue Angry Luggage when HP reaches <= 25%
    const woundedBoss = {
      ...firstEvent.enemy!,
      hp: Math.floor(firstEvent.enemy!.maxHp * 0.25),
    };
    expect(isLuggageBossSubdued(woundedBoss)).toBe(true);

    const subdued = subdueLuggageBossToCompanion(woundedBoss, [], 3);
    expect(subdued).not.toBeNull();
    expect(isLuggageFollower(subdued!.follower)).toBe(true);
    expect(isLuggageFollower(subdued!.allyEnemy)).toBe(true);
    expect(subdued!.follower.maxCarryWeight).toBe(LUGGAGE_MAX_WEIGHT);
    expect(subdued!.follower.storedGold).toBe(0);

    // Only one Luggage with player; event can no longer trigger once recruited
    expect(hasLuggageCompanion([subdued!.follower])).toBe(true);
    expect(subdueLuggageBossToCompanion(woundedBoss, [subdued!.follower], 3)).toBeNull();

    const afterRecruitEvent = tryTriggerLuggageBossEvent({
      followers: [subdued!.follower],
      enemies: [],
      playerX: 10,
      playerY: 10,
      map,
      playerStats: { level: 3 } as any,
      chaosScore: 10,
      biome: 'forest',
      caravanTravel: undefined,
    });
    expect(afterRecruitEvent.spawned).toBe(false);
  });

  it('uses a free special companion slot without counting against the 3 standard party limit', () => {
    const merc: Follower = {
      id: 'fol_merc_1',
      name: 'Shieldbearer',
      archetypeId: 'warrior',
      role: 'follower',
      char: 'S',
      color: '#38bdf8',
      hp: 40,
      maxHp: 40,
      atk: 8,
      def: 4,
      level: 1,
      xp: 0,
      xpNext: 100,
      mode: 'follow',
      equipment: { weapon: null, armor: null },
      inventory: [],
      injuries: [],
      personality: 'Stoic guard',
      temperament: 'Steady',
    };
    const luggage = createLuggageFollower();

    expect(getStandardFollowerCount([merc, luggage])).toBe(1);
    expect(getStandardFollowerCount([merc, merc, merc, luggage])).toBe(3);
  });

  it('enforces weight-based item capacity (~10.0 st) for stored weapons/armor and rejects overload', () => {
    const luggage = createLuggageFollower();
    const plateArmor = makeEquip({ name: 'Obsidian Plate Mail', type: 'armor', subType: 'armor', defense: 14 });
    const dagger = makeEquip({ name: 'Iron Dagger', type: 'weapon', subType: 'dagger', damage: 6 });

    expect(calculateEquipmentWeight(plateArmor)).toBe(2.8);
    expect(calculateEquipmentWeight(dagger)).toBe(0.9);

    // Fill Luggage with 3 heavy armors (3 * 2.8 = 8.4 st)
    luggage.inventory = [plateArmor, { ...plateArmor, id: 'p2' }, { ...plateArmor, id: 'p3' }];
    expect(getLuggageUsedWeight(luggage)).toBe(8.4);

    // 4th heavy plate (8.4 + 2.8 = 11.2 > 10.0) should be rejected
    const heavyCheck = canLuggageStoreItem(luggage, { ...plateArmor, id: 'p4' });
    expect(heavyCheck.allowed).toBe(false);

    // Light dagger (8.4 + 0.9 = 9.3 <= 10.0) should be accepted
    const lightCheck = canLuggageStoreItem(luggage, dagger);
    expect(lightCheck.allowed).toBe(true);
  });

  it('supports infinite gold deposits and withdrawals without capping storedGold', () => {
    const luggage = createLuggageFollower();
    const dep = depositGoldToLuggage(999999, luggage, 750000);
    expect(dep.transferred).toBe(750000);
    expect(dep.nextPlayerGold).toBe(249999);
    expect(dep.nextFollower.storedGold).toBe(750000);

    const wdr = withdrawGoldFromLuggage(dep.nextPlayerGold, dep.nextFollower, 250000);
    expect(wdr.transferred).toBe(250000);
    expect(wdr.nextPlayerGold).toBe(499999);
    expect(wdr.nextFollower.storedGold).toBe(500000);
  });

  it('provides zero tactical information when inspected or asked for advice', () => {
    const luggage = createLuggageFollower();
    const advice = getCompanionAdvice(
      {
        playerStats: { hp: 5, maxHp: 100, unspentPoints: 4, turnsPlayed: 10 },
        chaosScore: 100,
        equipmentInventory: [],
        inventoryMaterials: {},
        inventoryCatalysts: {},
      } as any,
      luggage
    );

    expect(advice.toLowerCase()).toContain('zero tactical information');
    expect(advice).not.toContain('HP');
  });

  it('stays passive when player is healthy, defends player when player HP <= 35%, flees at low HP without dying, and returns from wandering', () => {
    const map = Array(20).fill(null).map(() => Array(20).fill(TileType.Floor));
    const visible = Array(20).fill(null).map(() => Array(20).fill(true));
    const luggageFollower = createLuggageFollower();
    luggageFollower.mode = 'wait'; // Luggage ignores wait stance!

    const goblin: any = {
      id: 'goblin_adj',
      name: 'Goblin',
      char: 'g',
      color: '#22c55e',
      x: 6,
      y: 5,
      hp: 30,
      maxHp: 30,
      atk: 4,
      def: 0,
      isFollower: false,
    };

    // 1) Player is at full HP -> Luggage does NOT attack adjacent goblin
    let dealt = 0;
    const luggageHealthyActor = createLuggageAllyEnemy(luggageFollower, 5, 5);
    processFollowerTurn({
      e: luggageHealthyActor,
      i: 0,
      px: 4,
      py: 5,
      prev: {
        map,
        visible,
        followers: [luggageFollower],
        playerStats: { hp: 100, maxHp: 100, level: 1, relics: [], turnsPlayed: 5 },
      } as any,
      nextGuardsHostile: false,
      nextEnemies: [luggageHealthyActor, goblin],
      updatedEnemiesList: [],
      updatedStats: { turnsPlayed: 5, relics: [] } as any,
      staticLogs: [],
      playSound: () => {},
      applyDamageToEnemy: (_t, dmg) => {
        dealt += dmg;
        return false;
      },
      nextDefeatedCounts: {},
    });
    expect(dealt).toBe(0);

    // 2) Player HP <= 35% -> Luggage viciously defends player and attacks adjacent goblin
    const defendLogs: string[] = [];
    processFollowerTurn({
      e: createLuggageAllyEnemy(luggageFollower, 5, 5),
      i: 0,
      px: 4,
      py: 5,
      prev: {
        map,
        visible,
        followers: [luggageFollower],
        playerStats: { hp: 30, maxHp: 100, level: 1, relics: [], turnsPlayed: 6 },
      } as any,
      nextGuardsHostile: false,
      nextEnemies: [luggageHealthyActor, goblin],
      updatedEnemiesList: [],
      updatedStats: { turnsPlayed: 6, relics: [] } as any,
      staticLogs: defendLogs,
      playSound: () => {},
      applyDamageToEnemy: (_t, dmg) => {
        dealt += dmg;
        return false;
      },
      nextDefeatedCounts: {},
    });
    expect(dealt).toBeGreaterThan(0);
    expect(defendLogs.some((l) => l.includes('SAPIENT FURY'))).toBe(true);

    // 3) Low HP Luggage flees combat and never drops below 1 HP
    const lowHpLuggage = { ...createLuggageAllyEnemy(luggageFollower, 5, 5), hp: 10, maxHp: 140 };
    const fleeRes = processFollowerTurn({
      e: lowHpLuggage,
      i: 0,
      px: 4,
      py: 5,
      prev: {
        map,
        visible,
        followers: [luggageFollower],
        playerStats: { hp: 20, maxHp: 100, level: 1, relics: [], turnsPlayed: 7 },
      } as any,
      nextGuardsHostile: false,
      nextEnemies: [lowHpLuggage, goblin],
      updatedEnemiesList: [],
      updatedStats: { turnsPlayed: 7, relics: [] } as any,
      staticLogs: [],
      playSound: () => {},
      applyDamageToEnemy: () => false,
      nextDefeatedCounts: {},
    });
    expect(fleeRes.e.state).toBe(EnemyState.Retreating);
    expect(fleeRes.e.hp).toBeGreaterThanOrEqual(1);

    // 4) Wandering Luggage completes errand and starts returning toward player
    const wanderingLuggage = {
      ...createLuggageAllyEnemy(luggageFollower, 12, 12),
      luggageWanderTurns: 1,
      luggageWanderCooldown: 20,
    };
    const returnLogs: string[] = [];
    const wanderEnd = processFollowerTurn({
      e: wanderingLuggage,
      i: 0,
      px: 5,
      py: 5,
      prev: {
        map,
        visible,
        followers: [luggageFollower],
        playerStats: { hp: 100, maxHp: 100, level: 1, relics: [], turnsPlayed: 8 },
      } as any,
      nextGuardsHostile: false,
      nextEnemies: [wanderingLuggage],
      updatedEnemiesList: [],
      updatedStats: { turnsPlayed: 8, relics: [] } as any,
      staticLogs: returnLogs,
      playSound: () => {},
      applyDamageToEnemy: () => false,
      nextDefeatedCounts: {},
    });
    expect(wanderEnd.e.luggageWanderTurns).toBe(0);
    expect(returnLogs.some((l) => l.includes('LUGGAGE RETURNS'))).toBe(true);
  });

  it('preserves Luggage metadata and clamps HP >= 1 when transferring levels/chunks', () => {
    const map = Array(20).fill(null).map(() => Array(20).fill(TileType.Floor));
    const luggage = createLuggageFollower(0); // even if 0 passed, clamps >= 1
    expect(luggage.hp).toBe(1);

    const spawned = spawnFollowersOnLevelLoadByReset([], [luggage], 10, 10, map);
    expect(spawned.length).toBe(1);
    expect(spawned[0].isLuggage).toBe(true);
    expect(spawned[0].archetypeId).toBe('luggage');
    expect(spawned[0].hp).toBeGreaterThanOrEqual(1);
    expect(createLuggageBossEnemy(2, 2, 2, 0).isLuggageBoss).toBe(true);
  });

  it('renders custom LuggageIcon SVG with many legs and angry variant teeth/eyes', () => {
    const companionSvg = renderToStaticMarkup(React.createElement(LuggageIcon, { size: 24, variant: 'companion' }));
    expect(companionSvg).toContain('<svg');
    expect(companionSvg).toContain('aria-label="The Luggage Icon"');
    const pathMatches = companionSvg.match(/<path /g) || [];
    // 8 legs + chest lid path
    expect(pathMatches.length).toBeGreaterThanOrEqual(9);
    expect(companionSvg).not.toContain('<polygon');

    const angrySvg = renderToStaticMarkup(React.createElement(LuggageIcon, { size: 24, variant: 'angry' }));
    expect(angrySvg).toContain('aria-label="Angry Luggage Icon"');
    // Snapping teeth polygons + glowing red eyes
    expect(angrySvg).toContain('<polygon');
    expect(angrySvg).toContain('#ef4444');
  });

  it('renders procedural multi-legged chest sprite via renderLuggageSprite for both companion and angry boss states', () => {
    const ops: string[] = [];
    const mockCtx: any = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      save: () => ops.push('save'),
      restore: () => ops.push('restore'),
      translate: () => ops.push('translate'),
      beginPath: () => ops.push('beginPath'),
      closePath: () => ops.push('closePath'),
      moveTo: () => ops.push('moveTo'),
      lineTo: () => ops.push('lineTo'),
      arc: () => ops.push('arc'),
      ellipse: () => ops.push('ellipse'),
      fill: () => ops.push('fill'),
      stroke: () => ops.push('stroke'),
      fillRect: () => ops.push('fillRect'),
      strokeRect: () => ops.push('strokeRect'),
    };

    renderLuggageSprite(mockCtx, 0, 0, 28, { isBoss: false, animationTick: 10 });
    expect(ops.filter((o) => o === 'lineTo').length).toBe(8); // 8 animated scurrying legs
    expect(ops).toContain('ellipse'); // Ground shadow

    ops.length = 0;
    renderLuggageSprite(mockCtx, 0, 0, 28, { isBoss: true, animationTick: 20 });
    expect(ops.filter((o) => o === 'lineTo').length).toBe(18); // 8 legs + 5 teeth (2 lineTo per tooth)
  });

  it('preserves The Luggage metadata, inventory, infinite gold vault, and alive HP through save migration', () => {
    const luggage = createLuggageFollower();
    const plate = makeEquip({ id: 'plate_1', name: 'Steel Plate', type: 'armor', defense: 8 });
    const withGold = depositGoldToLuggage(500000, { ...luggage, inventory: [plate], hp: 0 }, 425000).nextFollower;

    const rawSave = {
      version: 'v7.7.4',
      playerX: 10,
      playerY: 12,
      playerStats: { hp: 80, maxHp: 100, gold: 75000 },
      followers: [withGold],
    };

    const migrated = migrateSaveData(rawSave);
    expect(migrated.followers).toHaveLength(1);
    const restored = migrated.followers![0];
    expect(restored.isLuggage).toBe(true);
    expect(restored.archetypeId).toBe('luggage');
    expect(restored.storedGold).toBe(425000);
    expect(restored.maxCarryWeight).toBe(LUGGAGE_MAX_WEIGHT);
    expect(restored.hp).toBeGreaterThanOrEqual(1);
    expect(restored.inventory).toHaveLength(1);
    expect(restored.inventory[0].id).toBe('plate_1');
  });
});
