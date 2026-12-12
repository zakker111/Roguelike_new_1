/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import { createNewGameRun } from '../utils/gameStateFactory';
import { EnemyState, EquipmentItem, Follower, TileType } from '../types';
import {
  getFollowerStr,
  getFollowerMaxCarryWeight,
  getFollowerUsedWeight,
  canFollowerCarryItem,
  canFollowerCarryWeight,
  healFollowersOnRest,
  giveConsumableToFollower,
  takeConsumableFromFollower,
  consumeFollowerItem,
  processFollowerPassiveRegenAndAutoHeal,
} from '../utils/followerCare';
import { createLuggageFollower, LUGGAGE_MAX_WEIGHT } from '../utils/luggageCompanion';
import { generateTownChunk } from '../world/town/townChunkGenerator';
import { resolvePlayerStatusAndEnvironment } from '../hooks/ai/aiTurnEnvironment';
import { LEVEL_HEIGHT, LEVEL_WIDTH } from '../utils/gameUtils';
import { applyPlayerXpAndLevelUps } from '../utils/levelUp';
import { resolveStepEffects } from '../hooks/app/movement/useStepResolver';
import { BossStrategy } from '../engine/ai/strategies/BossStrategy';
import { getRandomRelicDraft } from '../utils/relics';
import { setRunSeed } from '../engine/rules/DeterministicRng';

function makeFollower(overrides: Partial<Follower> = {}): Follower {
  return {
    id: 'fol_test_1',
    name: 'Arne (Shield Guard)',
    archetypeId: 'guard',
    role: 'follower',
    char: '🛡',
    color: '#60a5fa',
    hp: 30,
    maxHp: 60,
    atk: 9,
    def: 5,
    level: 2,
    xp: 0,
    xpNext: 350,
    mode: 'follow',
    equipment: { weapon: null, armor: null },
    inventory: [],
    injuries: [],
    personality: 'Stalwart guard',
    temperament: 'Loyal',
    ...overrides,
  };
}

describe('Companion Care, STR Carry Limits & Recent Bug Fix Regressions', () => {
  it('computes STR-based carry weight limits and enforces them for equipment and consumables', () => {
    const cat = makeFollower({ id: 'cat_1', name: 'Jekku (Special Cat)', archetypeId: 'cat', isSpecialCat: true, str: 5 });
    const arto = makeFollower({ id: 'arto_1', name: 'Arto the Iron Breaker', archetypeId: 'berserker', str: 18 });
    const luggage = createLuggageFollower();

    expect(getFollowerStr(cat)).toBe(5);
    expect(getFollowerMaxCarryWeight(cat)).toBe(20.5); // 8 + 5*2.5
    expect(getFollowerStr(arto)).toBe(18);
    expect(getFollowerMaxCarryWeight(arto)).toBe(53); // 8 + 18*2.5
    expect(getFollowerMaxCarryWeight(luggage)).toBe(LUGGAGE_MAX_WEIGHT);

    // Fill cat near max capacity (20.5 kg) with heavy heater shields (10.0 kg each)
    const heavyShield: EquipmentItem = {
      id: 'shield_1',
      name: 'Imperial Tower Shield',
      type: 'armor',
      subType: 'Shield',
      damage: 0,
      defense: 12,
      critChance: 0,
      range: 0,
      color: '#94a3b8',
      value: 150,
      description: 'Heavy steel shield',
    };

    const burdenedCat = makeFollower({ ...cat, inventory: [heavyShield, { ...heavyShield, id: 'shield_2' }] });
    expect(getFollowerUsedWeight(burdenedCat)).toBe(20);
    expect(canFollowerCarryWeight(burdenedCat, 0.5).allowed).toBe(true);
    expect(canFollowerCarryItem(burdenedCat, heavyShield).allowed).toBe(false);

    // Consumable transfer fails if it exceeds weight cap and succeeds when within cap
    const bagMaterials: Record<string, number> = { potion_hp: 3, mat_cooked_meat: 2 };
    const overLimit = giveConsumableToFollower(bagMaterials, [burdenedCat], burdenedCat.id, 'mat_cooked_meat');
    expect(overLimit.success).toBe(false);

    const giveRes = giveConsumableToFollower(bagMaterials, [arto], arto.id, 'potion_hp');
    expect(giveRes.success).toBe(true);
    expect(giveRes.nextMaterials.potion_hp).toBe(2);
    expect(giveRes.nextFollowers[0].consumables?.potion_hp).toBe(1);

    const takeRes = takeConsumableFromFollower(giveRes.nextMaterials, giveRes.nextFollowers, arto.id, 'potion_hp');
    expect(takeRes.success).toBe(true);
    expect(takeRes.nextMaterials.potion_hp).toBe(3);
    expect(takeRes.nextFollowers[0].consumables?.potion_hp).toBeUndefined();
  });

  it('heals living followers across rest ratios, excludes dead followers, and syncs active actors', () => {
    const wounded = makeFollower({ id: 'fol_alive', hp: 20, maxHp: 60 });
    const dead = makeFollower({ id: 'fol_dead', hp: 0, maxHp: 50 });
    const actors = [
      {
        id: 'actor_fol_alive',
        followerId: 'fol_alive',
        isFollower: true,
        hp: 20,
        maxHp: 60,
        x: 5,
        y: 5,
        type: 'Guard',
        name: wounded.name,
        atk: 9,
        def: 5,
        range: 1,
        speed: 1,
        color: '#60a5fa',
        char: '🛡',
        state: EnemyState.Chasing,
        isElite: false,
        patrolPath: [],
        patrolIndex: 0,
        debuffs: [],
      },
    ];

    // Wilderness rest (50%)
    const halfHeal = healFollowersOnRest([wounded, dead], actors, 0.5);
    expect(halfHeal.followers[0].hp).toBe(50);
    expect(halfHeal.followers[1].hp).toBe(0);
    expect(halfHeal.enemies[0].hp).toBe(50);

    // Field Tent / Tavern Inn full rest (100%)
    const fullHeal = healFollowersOnRest(halfHeal.followers, halfHeal.enemies, 1.0);
    expect(fullHeal.followers[0].hp).toBe(60);
    expect(fullHeal.enemies[0].hp).toBe(60);
  });

  it('applies passive +1 HP regen every 5 turns and emergency auto-consumes food/potions below 45% HP', () => {
    const injuredSlightly = makeFollower({ id: 'fol_slight', hp: 50, maxHp: 60, consumables: { potion_hp: 1 } });
    const criticallyHurt = makeFollower({
      id: 'fol_crit',
      hp: 25,
      maxHp: 60,
      consumables: { potion_medium_hp: 1, potion_full_rejuv: 1 },
    });

    // Turn 5: slight injury receives +1 passive regen without wasting potion; critical follower picks smallest sufficient heal (potion_medium_hp) over full elixir
    const resTurn5 = processFollowerPassiveRegenAndAutoHeal([injuredSlightly, criticallyHurt], [], 5);
    expect(resTurn5.nextFollowers[0].hp).toBe(51);
    expect(resTurn5.nextFollowers[0].consumables?.potion_hp).toBe(1);

    // Critically hurt (25/60 = 41.7% <= 45%, deficit 35) uses potion_medium_hp (+55 -> 60 HP), conserving potion_full_rejuv
    expect(resTurn5.nextFollowers[1].hp).toBe(60);
    expect(resTurn5.nextFollowers[1].consumables?.potion_medium_hp).toBeUndefined();
    expect(resTurn5.nextFollowers[1].consumables?.potion_full_rejuv).toBe(1);
    expect(resTurn5.logs.length).toBe(1);

    // Manual consume heals a wounded companion cleanly
    const partialHurt = makeFollower({ id: 'fol_manual', hp: 30, maxHp: 60, consumables: { potion_hp: 1 } });
    const manualConsume = consumeFollowerItem([partialHurt], [], 'fol_manual', 'potion_hp');
    expect(manualConsume.used).toBe(true);
    expect(manualConsume.nextFollowers[0].hp).toBe(55);
  });

  it('places Empty Guild House dynamically without colliding with town crossroads across seeds', () => {
    for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [-1, 1]]) {
      const map: TileType[][] = Array.from({ length: LEVEL_HEIGHT }, () =>
        Array.from({ length: LEVEL_WIDTH }, () => TileType.Grass)
      );
      const npcs: any[] = [];
      generateTownChunk({
        chunkX: cx,
        chunkY: cy,
        width: LEVEL_WIDTH,
        height: LEVEL_HEIGHT,
        biome: 'forest',
        weather: 'clear',
        map,
        enemies: [],
        traps: [],
        chests: [],
        npcs,
        dungeons: [],
        towns: [],
        props: [],
        poisList: [],
        hasTown: true,
        townName: `Town_${cx}_${cy}`,
        isPortTown: cx === 1 && cy === 0,
        isCastleTown: cx === 0 && cy === 0,
      });

      const midX = Math.floor(LEVEL_WIDTH / 2);
      const midY = Math.floor(LEVEL_HEIGHT / 2);
      // Central crossroad axes remain passable (Path or TownGate on Castle Town perimeters)
      expect([TileType.Path, TileType.TownGate]).toContain(map[midY][2]);
      expect([TileType.Path, TileType.TownGate]).toContain(map[2][midX]);

      // Dynamic empty guild house signpost must have a Door immediately to its NW
      const guildSigns: { x: number; y: number }[] = [];
      for (let y = 1; y < LEVEL_HEIGHT; y++) {
        for (let x = 1; x < LEVEL_WIDTH; x++) {
          if (map[y][x] === TileType.Sign && map[y - 1][x - 1] === TileType.Door) {
            guildSigns.push({ x, y });
          }
        }
      }
      expect(guildSigns.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('counts down active companion expeditions during turn ticks and supports player level-ups', () => {
    const gs = createNewGameRun();
    const fol = makeFollower({ id: 'fol_exp_1', mode: 'wait' });
    gs.followers = [fol];
    gs.activeCompanionQuests = [
      {
        followerId: fol.id,
        questId: 'exp_1',
        title: 'Scout Timberwatch',
        durationTurns: 1,
        rewardGold: 120,
        rewardXp: 150,
      },
    ];

    const envRes = resolvePlayerStatusAndEnvironment(gs, gs.playerX, gs.playerY, () => false);
    const updatedQuests = envRes.gmStateUpdates.activeCompanionQuests;
    expect(updatedQuests).toBeDefined();
    expect(updatedQuests![0].durationTurns).toBe(0);
    expect(envRes.staticLogs.some((l) => l.includes('EXPEDITION COMPLETE'))).toBe(true);

    // Canonical level-up resolver handles expedition XP awards cleanly
    const lvlRes = applyPlayerXpAndLevelUps({ ...gs.playerStats, xp: 80, nextLevelXp: 100, level: 1 }, 150);
    expect(lvlRes.levelsGained).toBeGreaterThanOrEqual(1);
    expect(lvlRes.nextStats.level).toBeGreaterThan(1);
  });

  it('preserves Fireplace and Bed rest healing in resolveStepEffects without clobbering HP', () => {
    const createIndoorsState = (tile: TileType) => {
      const state = createNewGameRun(4242);
      state.isOverworld = false;
      state.playerX = 4;
      state.playerY = 5;
      state.map[5][5] = tile;
      state.playerStats.maxHp = 100;
      state.playerStats.hp = 40;
      state.playerStats.exhaustion = 40;
      return state;
    };

    const runStep = (tile: TileType) => {
      let state = createIndoorsState(tile);
      const setGameState = (updater: any) => {
        state = typeof updater === 'function' ? updater(state) : updater;
      };
      resolveStepEffects(5, 5, {
        gameState: state,
        setGameState,
        playSound: () => {},
        addLogMessage: () => {},
        setIsGameOver: () => {},
        setShakeTrigger: () => {},
        setActiveTab: () => {},
        executeEnemiesTurn: () => {},
      } as any);
      return state;
    };

    const afterFireplace = runStep(TileType.Fireplace);
    expect(afterFireplace.playerStats.hp).toBe(45);
    expect(afterFireplace.playerStats.exhaustion).toBe(30);

    const afterBed = runStep(TileType.Bed);
    expect(afterBed.playerStats.hp).toBe(60);
    expect(afterBed.playerStats.exhaustion).toBe(15);
  });

  it('guards applyPlayerXpAndLevelUps against zero/NaN XP thresholds and BossStrategy against maxHp <= 0', () => {
    const base = createNewGameRun(101);
    const safeRes = applyPlayerXpAndLevelUps(
      { ...base.playerStats, xp: 0, nextLevelXp: 0 as any, xpNext: 0 as any, level: 1 },
      250
    );
    expect(safeRes.levelsGained).toBeGreaterThanOrEqual(1);
    expect(safeRes.nextStats.nextLevelXp).toBeGreaterThan(100);
    expect(Number.isFinite(safeRes.nextStats.xp)).toBe(true);

    const bossAI = new BossStrategy();
    const decision = bossAI.decide({
      actor: { id: 'boss_0', name: 'Zero Boss', x: 5, y: 5, hp: 10, maxHp: 0 } as any,
      target: { id: 'player', name: 'Hero', x: 6, y: 5, hp: 50, maxHp: 50 } as any,
      spatial: {} as any,
      blackboard: {},
    } as any);
    expect(decision.type).toBeDefined();
    expect(decision.reason).not.toContain('Infinity');
    expect(decision.reason).not.toContain('NaN');
  });

  it('produces deterministic Fisher-Yates relic drafts across identical seeds', () => {
    setRunSeed(987654);
    const draftA = getRandomRelicDraft(3, []).map((r) => r.id);
    setRunSeed(987654);
    const draftB = getRandomRelicDraft(3, []).map((r) => r.id);
    expect(draftA).toEqual(draftB);
    expect(new Set(draftA).size).toBe(3);
  });
});
