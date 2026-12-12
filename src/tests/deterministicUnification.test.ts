/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import { generateLevel, generateDungeonProps } from '../world/dungeon';
import { scheduleTurnActors } from '../hooks/ai/turnScheduler';
import { calculatePlayerCombatHit } from '../hooks/combat/combatMath';
import { generateCombatLoot } from '../hooks/combat/combatLoot';
import { setRunSeed, getRunRngState } from '../engine/rules/DeterministicRng';
import { createNewGameRun } from '../utils/gameStateFactory';
import {
  applyCombatArchetypeAndChaosScaling,
  checkBossPhaseEnrage
} from '../utils/combatArchetypes';
import { advanceElementalPropagation } from '../utils/elemental/elementalEngine';
import { handleDecorInteraction } from '../utils/decorEngine';
import { applyPlayerXpAndLevelUps } from '../utils/levelUp';
import { formatErrorLog } from '../components/ErrorBoundary';
import { QuestGenerator } from '../engine/quests';
import { Enemy, EnemyState, EnemyType, TileType } from '../types';

function makeMockEnemy(id: string, speed: number): Enemy {
  return {
    id,
    name: `Test ${id}`,
    char: 'g',
    color: '#22c55e',
    type: EnemyType.Goblin,
    hp: 30,
    maxHp: 30,
    atk: 4,
    def: 1,
    x: 10,
    y: 10,
    state: EnemyState.Patrolling,
    isElite: false,
    patrolPath: [],
    patrolIndex: 0,
    debuffs: [],
    speed,
    range: 1,
    energy: 0,
  };
}

describe('Priority 3.3: Headless Turn & Deterministic Dungeon Unification', () => {
  it.each(['rooms_and_corridors', 'bsp_dungeon', 'cellular_cave'] as const)(
    'produces bit-identical dungeon layouts, spawns, chests, and props for identical seeds (%s)',
    (generatorId) => {
      const seed = 847291;
      const lvlA = generateLevel(64, 40, 2, 120, 300, undefined, undefined, undefined, 0, 10, seed, generatorId);
      const lvlB = generateLevel(64, 40, 2, 120, 300, undefined, undefined, undefined, 0, 10, seed, generatorId);
      const lvlOther = generateLevel(64, 40, 2, 120, 300, undefined, undefined, undefined, 0, 10, seed + 99, generatorId);

      expect(lvlA.map).toEqual(lvlB.map);
      expect(lvlA.playerX).toBe(lvlB.playerX);
      expect(lvlA.playerY).toBe(lvlB.playerY);
      expect(lvlA.traps).toEqual(lvlB.traps);
      expect(lvlA.chests).toEqual(lvlB.chests);
      expect(lvlA.enemies).toEqual(lvlB.enemies);
      expect(lvlA.map).not.toEqual(lvlOther.map);

      const propsA = generateDungeonProps(lvlA.map, 2, seed);
      const propsB = generateDungeonProps(lvlB.map, 2, seed);
      expect(propsA).toEqual(propsB);
    }
  );

  it('schedules actor actions proportionally via TurnEngine speeds across multi-turn cycles', () => {
    const fast = makeMockEnemy('fast_2x', 2.0);
    const troll = makeMockEnemy('troll_1_5x', 1.5);
    const normal = makeMockEnemy('norm_1x', 1.0);
    const slow = makeMockEnemy('slow_0_5x', 0.5);

    const actors = [fast, troll, normal, slow];
    const totals = [0, 0, 0, 0];
    let playerTurnEnergy = 100;

    for (let turn = 0; turn < 4; turn++) {
      const res = scheduleTurnActors(
        {
          activeFoodBuff: undefined,
          playerStats: { level: 1 } as any,
          playerTurnEnergy,
        },
        actors
      );

      for (let i = 0; i < actors.length; i++) {
        totals[i] += res.actionCountsByIndex[i];
        actors[i].energy = res.energiesByIndex[i];
      }
      playerTurnEnergy = res.nextPlayerTurnEnergy;
    }

    // Over 4 normal player turns:
    // speed 2.0 -> 8 actions; speed 1.5 -> 6 actions; speed 1.0 -> 4 actions; speed 0.5 -> 2 actions
    expect(totals).toEqual([8, 6, 4, 2]);
  });

  it('grants proportional extra turns when player speed exceeds 1.0 via food buffs', () => {
    const normal = makeMockEnemy('goblin_1x', 1.0);
    const actors = [normal];
    let enemyActions = 0;
    let playerTurnEnergy = 100;

    for (let turn = 0; turn < 6; turn++) {
      const res = scheduleTurnActors(
        {
          activeFoodBuff: {
            name: 'Swift Stew',
            description: '+2 Speed',
            atkBonus: 0,
            defBonus: 0,
            critBonus: 0,
            speedBonus: 2,
            turnsRemaining: 10,
          },
          playerStats: { level: 1 } as any,
          playerTurnEnergy,
        },
        actors
      );
      enemyActions += res.actionCountsByIndex[0];
      actors[0].energy = res.energiesByIndex[0];
      playerTurnEnergy = res.nextPlayerTurnEnergy;
    }

    // Player speed 1.2 vs enemy 1.0 over 6 turns => enemy executes 5 actions
    expect(enemyActions).toBe(5);
  });

  it('replays identical combat crit/damage sequences when initialized with identical run seed', () => {
    const runReplay = (seed: number) => {
      const state = createNewGameRun(seed);
      setRunSeed(seed);
      const enemy = makeMockEnemy('target', 1.0);
      const hits: Array<{ dmg: number; crit: boolean; state: number }> = [];

      for (let i = 0; i < 10; i++) {
        const res = calculatePlayerCombatHit(
          state,
          enemy,
          'fireball',
          () => {},
          () => {}
        );
        expect(res).not.toBeNull();
        hits.push({
          dmg: res!.finalDmg,
          crit: res!.rollCrit,
          state: getRunRngState(),
        });
      }
      return hits;
    };

    const replay1 = runReplay(555123);
    const replay2 = runReplay(555123);
    const replayDifferent = runReplay(999321);

    expect(replay1).toEqual(replay2);
    expect(replay1).not.toEqual(replayDifferent);
  });

  it('enforces TurnEngine speed semantics across combat archetypes and Boss Phase 2 Enrage', () => {
    setRunSeed(202604);
    const brute = applyCombatArchetypeAndChaosScaling(
      { ...makeMockEnemy('brute', 0.8), type: EnemyType.OrcBrute },
      25,
      { level: 4 } as any,
      2
    );
    const goblin = applyCombatArchetypeAndChaosScaling(
      { ...makeMockEnemy('skirmisher', 1.1), type: EnemyType.Goblin },
      25,
      { level: 4 } as any,
      2
    );
    const mage = applyCombatArchetypeAndChaosScaling(
      { ...makeMockEnemy('mage', 1.0), type: EnemyType.SkeletonMage },
      25,
      { level: 4 } as any,
      2
    );

    expect(brute.archetype).toBe('juggernaut');
    expect(brute.speed).toBeGreaterThanOrEqual(0.55);
    expect(brute.speed).toBeLessThan(1.0);

    expect(goblin.archetype).toBe('skirmisher');
    expect(goblin.speed).toBeGreaterThan(1.0);

    expect(mage.archetype).toBe('glass_cannon');
    expect(mage.speed).toBeGreaterThan(1.0);

    const boss: Enemy = {
      ...makeMockEnemy('apex', 1.1),
      isBoss: true,
      hp: 80,
      maxHp: 200,
    };
    const enrage = checkBossPhaseEnrage(boss);
    expect(enrage.isEnragedNow).toBe(true);
    expect(enrage.updatedEnemy.speed).toBeGreaterThan(boss.speed!);
  });

  it('produces identical loot, elemental propagation, decor rewards, and quest contracts for identical seeds', () => {
    const runSideEffects = (seed: number) => {
      const state = createNewGameRun(seed);
      setRunSeed(seed);

      const boss = {
        ...makeMockEnemy('boss_1', 1.15),
        isBoss: true,
      };
      const loot = generateCombatLoot(state, boss, { worldRates: { equipmentDropRateBonusPerLuck: 0.03 } });

      const elemState = {
        ...state,
        map: [
          [TileType.Grass, TileType.Grass, TileType.Grass],
          [TileType.Grass, TileType.Grass, TileType.Grass],
          [TileType.Grass, TileType.Grass, TileType.Grass],
        ],
        enemies: [{ ...makeMockEnemy('burn_victim', 1.0), x: 1, y: 1 }],
        elementalFields: [
          { id: 'f0', x: 1, y: 1, element: 'fire' as const, duration: 4, intensity: 2 },
        ],
      };
      const elemTick = advanceElementalPropagation(elemState, 0, 0);

      const tombReward = handleDecorInteraction({
        id: 'tomb_1',
        x: 2,
        y: 2,
        char: '⚰️',
        name: 'Tomb',
        color: '#94a3b8',
        description: 'Ancient tomb',
        type: 'sarcophagus',
        actionLabel: 'Search',
        interaction: 'search_tomb',
      });

      const quest = QuestGenerator.generateContract({
        playerLevel: 5,
        currentChunkX: 0,
        currentChunkY: 0,
        townName: 'Oakhaven',
      });

      return {
        gold: loot.newLootPile.gold,
        equipName: loot.newLootPile.equipment[0]?.name ?? null,
        elemDmg: elemTick.entityDamages,
        elemFieldsCount: elemTick.updatedFields.length,
        tombGold: tombReward.statChanges.goldChange,
        questTitle: quest.title,
        questTargetChunk: [quest.targetChunkX, quest.targetChunkY],
        rngState: getRunRngState(),
      };
    };

    const runA = runSideEffects(771133);
    const runB = runSideEffects(771133);
    const runOther = runSideEffects(998877);

    expect(runA).toEqual(runB);
    expect(runA).not.toEqual(runOther);
  });

  it('keeps decor bookshelf XP aligned with its log message and levels player via applyPlayerXpAndLevelUps', () => {
    const bookshelf = handleDecorInteraction({
      id: 'book_1',
      x: 1,
      y: 1,
      char: '📚',
      name: 'Lore Bookshelf',
      color: '#cbd5e1',
      description: 'Dusty tomes',
      type: 'bookshelf',
      actionLabel: 'Read',
      interaction: 'read_tome',
    });

    expect(bookshelf.statChanges.expChange).toBe(35);
    expect(bookshelf.logs[0]).toContain('+35 XP');

    const baseState = createNewGameRun(1234);
    const leveled = applyPlayerXpAndLevelUps(baseState.playerStats, 135);
    expect(leveled.levelsGained).toBe(1);
    expect(leveled.nextStats.level).toBe(2);
    expect(leveled.nextStats.xp).toBe(35);
    expect(leveled.nextStats.nextLevelXp).toBe(150);
  });

  it('embeds deterministic replay metadata (worldSeed, runSeed, rngState) into bug reports', () => {
    setRunSeed(424242);
    const err = new Error('Simulated replay crash');
    const report = formatErrorLog(err, 'Automated Replay Diagnostic');

    expect(report).toContain('Deterministic Replay Context');
    expect(report).toContain('worldSeed=');
    expect(report).toContain('runSeed=424242');
    expect(report).toContain(`rngState=${getRunRngState()}`);
    expect(report).toContain('playerTurnEnergy=');
  });
});
