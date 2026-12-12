/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TileType, Enemy, EnemyType, EnemyState, Follower, LEVEL_WIDTH, LEVEL_HEIGHT } from '../../types';
import enemyTemplates from '../../data/enemies.json';
import { applyCombatArchetypeAndChaosScaling } from '../../utils/combatArchetypes';
import { getActiveCustomMonsters } from '../../utils/moddingEngine';
import { EnemyRegistry } from '../../engine/entities/EnemyRegistry';
import { SpawnTableRegistry } from '../../engine/entities/SpawnTable';
import { nextRunRandom } from '../../engine/rules/DeterministicRng';
import { BossTemplate, Room } from './types';

export function getEnemyTemplate(type: EnemyType | string) {
  if (type === 'captive') {
    return { name: 'Captive Villager', baseHp: 15, baseAtk: 0, baseDef: 0, range: 1, speed: 1.0, char: '👤', color: '#38bdf8' };
  }

  // Modded monsters registered via Modding API
  const moddedMonsters = getActiveCustomMonsters();
  const moddedMatch = moddedMonsters.find(m => m.id === type || m.name.toLowerCase() === String(type).toLowerCase());
  if (moddedMatch) {
    return {
      name: moddedMatch.name,
      baseHp: moddedMatch.hp,
      baseAtk: moddedMatch.atk,
      baseDef: moddedMatch.def,
      range: moddedMatch.range || 1,
      speed: moddedMatch.speed || 1.0,
      char: moddedMatch.char,
      color: moddedMatch.color
    };
  }

  const customEnemies = typeof window !== 'undefined' ? (window as any).customEnemies : undefined;
  if (customEnemies) {
    const custom = customEnemies.find((e: any) => e.type === type);
    if (custom) {
      return {
        name: custom.name,
        baseHp: custom.baseHp,
        baseAtk: custom.baseAtk,
        baseDef: custom.baseDef,
        range: custom.range,
        speed: custom.speed !== undefined ? custom.speed : 1.0,
        char: custom.char,
        color: custom.color
      };
    }
  }

  // Resolve through clean EnemyRegistry
  const registryDef = EnemyRegistry.get(type);
  if (registryDef) {
    return {
      name: registryDef.name,
      baseHp: registryDef.baseHp,
      baseAtk: registryDef.baseAtk,
      baseDef: registryDef.baseDef,
      range: registryDef.range,
      speed: registryDef.speed,
      char: registryDef.char,
      color: registryDef.color,
      dropMaterials: registryDef.dropMaterials,
      dropCatalysts: registryDef.dropCatalysts,
      abilities: registryDef.abilities,
      tags: registryDef.tags,
      aiRole: registryDef.aiRole
    };
  }

  // Fallback defaults loaded from easy-to-modify JSON
  let mappedKey = type;
  if (type === 'Brute') mappedKey = 'OrcBrute';
  if (type === 'Mage') mappedKey = 'SkeletonMage';

  const template = (enemyTemplates as any)[mappedKey] || (enemyTemplates as any)[type];
  if (template) {
    return {
      name: template.name,
      baseHp: template.baseHp,
      baseAtk: template.baseAtk,
      baseDef: template.baseDef,
      range: template.range,
      speed: template.speed !== undefined ? template.speed : 1.0,
      char: template.char,
      color: template.color,
      dropMaterials: template.dropMaterials,
      dropCatalysts: template.dropCatalysts,
      abilities: template.abilities,
      tags: template.tags,
      aiRole: template.aiRole
    };
  }

  // Extreme fallback default in case key is missing
  console.error(`[DEV ERROR] getEnemyTemplate: Unknown or missing enemy type '${type}'! Returning default Giant Plague Rat template.`);
  return { name: 'Giant Plague Rat', baseHp: 8, baseAtk: 2, baseDef: 0, range: 1, speed: 1.0, char: 'r', color: '#a1a1aa' };
}

export const BOSS_TEMPLATES: BossTemplate[] = [
  {
    name: 'Morgath the Voidbringer',
    type: EnemyType.SkeletonMage,
    char: '☠',
    color: '#c084fc',
    hpMultiplier: 2.8,
    atkMultiplier: 1.8,
    defBonus: 3,
    speed: 1.1,
    description: 'A terrifying giant skeleton mage channeling dark necrotic energies.'
  },
  {
    name: 'Grommash the Undying Troll',
    type: EnemyType.Troll,
    char: '👹',
    color: '#f43f5e',
    hpMultiplier: 3.2,
    atkMultiplier: 2.1,
    defBonus: 3,
    speed: 0.8,
    description: 'A colossal cave beast with unfathomable stamina and brutal physical weight.'
  },
  {
    name: 'Warlord Krosh Skullbreaker',
    type: EnemyType.OrcBrute,
    char: '🧌',
    color: '#ea580c',
    hpMultiplier: 3.0,
    atkMultiplier: 2.3,
    defBonus: 3,
    speed: 0.85,
    description: 'A heavily plated orc carrying a massive stone hammer that shatters skulls.'
  },
  {
    name: 'King Scurry the Plague Swarm',
    type: EnemyType.Rat,
    char: '🐀',
    color: '#a3e635',
    hpMultiplier: 2.5,
    atkMultiplier: 1.6,
    defBonus: 2,
    speed: 1.35,
    description: 'An infected giant rodent that runs at blistering speeds and bites with toxic fangs.'
  },
  {
    name: 'Malakar the Phantom Trapsmith',
    type: EnemyType.Trapmaster,
    char: '🥷',
    color: '#ec4899',
    hpMultiplier: 2.7,
    atkMultiplier: 1.9,
    defBonus: 2,
    speed: 1.25,
    description: 'A spectral rogue phantom weaving fires vents, darts, and spikes silently.'
  },
  {
    name: 'Lord Vladis Nocturna',
    type: EnemyType.Vampire,
    char: '🦇',
    color: '#e11d48',
    hpMultiplier: 3.0,
    atkMultiplier: 2.0,
    defBonus: 3,
    speed: 1.25,
    description: 'The ancient sovereign of the crypts. He moves with dark velocity and siphons player vitality.'
  },
  {
    name: 'Viscous Goliath the Great Slime',
    type: EnemyType.Slime,
    char: '🦠',
    color: '#10b981',
    hpMultiplier: 3.4,
    atkMultiplier: 1.5,
    defBonus: 4,
    speed: 0.75,
    description: 'A titanic, pulsating gelatinous mass that digests weapon armor and splits on heavy impacts.'
  },
  {
    name: 'Broodmother Arachnia',
    type: EnemyType.Spider,
    char: '🕷️',
    color: '#f59e0b',
    hpMultiplier: 2.6,
    atkMultiplier: 1.9,
    defBonus: 2,
    speed: 1.2,
    description: 'A colossal multi-legged weaver that spews paralyzing web traps and injects necrotoxins.'
  },
  {
    name: 'Archlich Kel\'Thuzar',
    type: EnemyType.Necromancer,
    char: '🔮',
    color: '#8b5cf6',
    hpMultiplier: 2.9,
    atkMultiplier: 2.2,
    defBonus: 3,
    speed: 1.0,
    description: 'The eternal lord of the undead who resurrects fallen skeletons and controls frost rituals.'
  },
  {
    name: 'Sir Kaelen the Black Warden',
    type: EnemyType.DreadKnight,
    char: '🛡️',
    color: '#475569',
    hpMultiplier: 3.3,
    atkMultiplier: 1.8,
    defBonus: 5,
    speed: 0.85,
    description: 'A fallen, obsidian-plated guardian wielding a cursed broadsword and utilizing unbreakable iron guards.'
  },
  {
    name: 'Ignis the Elder Fire Dragon',
    type: EnemyType.Dragon,
    char: '🐉',
    color: '#f97316',
    hpMultiplier: 3.8,
    atkMultiplier: 2.6,
    defBonus: 5,
    speed: 1.15,
    description: 'An ancient volcanic dragon of legendary power. Its scales are harder than steel and its breath incinerates stone.'
  },
  {
    name: 'The Echo of Sunder',
    type: EnemyType.Ghost,
    char: '👻',
    color: '#6366f1',
    hpMultiplier: 2.4,
    atkMultiplier: 1.7,
    defBonus: 3,
    speed: 1.15,
    description: 'A weeping translucent apparition that drifts through solid barriers, phasing through standard armor.'
  },
  {
    name: 'Iku-Turso Eternal Leviathan',
    type: EnemyType.IkuTurso,
    char: '🦑',
    color: '#0ea5e9',
    hpMultiplier: 3.6,
    atkMultiplier: 2.5,
    defBonus: 4,
    speed: 1.0,
    description: 'An ancient, terrifying kraken of Finnish lore rising from watery abysses.'
  },
  {
    name: 'Kalma Grave Goddess',
    type: EnemyType.Kalma,
    char: '💀',
    color: '#a855f7',
    hpMultiplier: 3.0,
    atkMultiplier: 2.1,
    defBonus: 3,
    speed: 1.1,
    description: 'The Finnish goddess of death and sweet decay. Haunts graves and casts lethal curses.'
  },
  {
    name: 'Otso the Honey-Paw Bear Spirit',
    type: EnemyType.Otso,
    char: '🐻',
    color: '#b45309',
    hpMultiplier: 3.5,
    atkMultiplier: 2.3,
    defBonus: 4,
    speed: 1.1,
    description: 'The sacred, golden-clawed forest bear spirit of Finnish mythology.'
  },
  {
    name: 'Louhi, Mistress of Pohjola',
    type: EnemyType.Louhi,
    char: '🦅',
    color: '#c084fc',
    hpMultiplier: 3.8,
    atkMultiplier: 2.7,
    defBonus: 5,
    speed: 1.2,
    description: 'The shape-shifting, blizzard-weaving ruler of the Northlands in Finnish mythology.'
  },
  {
    name: 'Sunken Dread Kraken',
    type: EnemyType.Kraken,
    char: '🦑',
    color: '#0369a1',
    hpMultiplier: 3.7,
    atkMultiplier: 2.5,
    defBonus: 4,
    speed: 1.0,
    description: 'The abyssal sovereign of sunken coral ruins. Commands whirlpools, geysers, and crushes hulls.'
  },
  {
    name: 'Ignis the Caldera Wyrm',
    type: EnemyType.IgnisWyrm,
    char: '🐲',
    color: '#dc2626',
    hpMultiplier: 4.0,
    atkMultiplier: 2.8,
    defBonus: 6,
    speed: 1.15,
    description: 'A subterranean dragon slumbering beneath the volcanic caldera. Searing magma flows in its veins.'
  },
  {
    name: 'Frostfang the Glacial Titan',
    type: EnemyType.FrostfangTitan,
    char: '❄️',
    color: '#0284c7',
    hpMultiplier: 3.9,
    atkMultiplier: 2.6,
    defBonus: 6,
    speed: 1.0,
    description: 'An ancient primordial titan carved of glacial blue ice. Shivers the ground with freezing shockwaves.'
  }
];

export function calculateGlobalThreatFactor(
  depth: number,
  turnsPlayed: number,
  realTimeSeconds: number,
  playerStats?: { level: number; str: number; dex: number; int: number; cha: number; lck: number },
  currentWeapon?: { damage: number; name?: string } | null,
  defeatedEnemiesCount?: { [key: string]: number },
  clearedCampsCount?: number
): number {
  const timeHours = Math.min(2.0, realTimeSeconds / 3600);
  const turnIntensity = Math.min(5.0, turnsPlayed / 200);
  
  // Moderate, predictable depth scaling so lower dungeon depths are accessible and balanced
  let baseThreatFactor = 1.0 + Math.max(0, depth - 1) * 0.18 + turnIntensity * 0.03 + timeHours * 0.15;

  let chaosMitigation = 0;
  if (defeatedEnemiesCount) {
    const bossesKilled = defeatedEnemiesCount['Bosses'] || 0;
    const standardKilled = defeatedEnemiesCount['Standard'] || 0;
    chaosMitigation += bossesKilled * 0.35;
    chaosMitigation += Math.floor(standardKilled / 10) * 0.05;
  }
  if (clearedCampsCount) {
    chaosMitigation += clearedCampsCount * 0.15;
  }

  baseThreatFactor = Math.max(0.70, baseThreatFactor - chaosMitigation);

  let playerScaleCoeff = 1.0;
  if (playerStats) {
    const pLevel = playerStats.level || 1;
    const totalStats = (playerStats.str || 10) + 
                        (playerStats.dex || 10) + 
                        (playerStats.int || 10) + 
                        (playerStats.cha || 10) + 
                        (playerStats.lck || 10);
    const statExcess = Math.max(0, totalStats - 50);
    const statBonusFactor = statExcess * 0.01;
    const levelBonusFactor = Math.max(0, pLevel - 1) * 0.05;
    playerScaleCoeff += levelBonusFactor + statBonusFactor;
  }
  
  if (currentWeapon) {
    const weaponVal = Math.max(0, (currentWeapon.damage || 0) - 5);
    const weaponBonusFactor = weaponVal * 0.02;
    playerScaleCoeff += weaponBonusFactor;
  }

  // Cap early depth threat factor so depth 1 remains fair and killable
  if (depth === 1) {
    return Math.min(1.20, baseThreatFactor * playerScaleCoeff);
  } else if (depth === 2) {
    return Math.min(1.45, baseThreatFactor * playerScaleCoeff);
  }

  return baseThreatFactor * playerScaleCoeff;
}

export function spawnDungeonBoss(
  rooms: Room[],
  depth: number,
  width: number,
  height: number,
  stairsX: number,
  stairsY: number,
  globalThreatFactor: number,
  chaosScore: number = 0,
  playerStats?: { level: number; str: number; dex: number; int: number; cha: number; lck: number },
  rngFloat: () => number = nextRunRandom
): Enemy | null {
  const hasBoss = (depth === 1 && rngFloat() < 0.35) || 
                  (depth >= 2 && depth < 6 && (depth % 2 === 0 || rngFloat() < 0.65)) ||
                  (depth >= 6 && depth < 10 && (depth % 2 === 0 || rngFloat() < 0.75)) ||
                  (depth === 10);

  if (!hasBoss || rooms.length < 2) return null;

  const lastRoom = rooms[rooms.length - 1];
  
  let bossTemplate = BOSS_TEMPLATES[Math.floor(rngFloat() * BOSS_TEMPLATES.length)];
  if (depth === 10) {
    bossTemplate = {
      name: 'Surtur the Magma Arch-demon',
      type: EnemyType.DreadKnight,
      char: '👿',
      color: '#ef4444',
      hpMultiplier: 4.2,
      atkMultiplier: 3.2,
      defBonus: 6,
      speed: 0.9,
      description: 'The ancient fire god ruling the molten core of the Underworld depths. His massive obsidian blade burns with infinite heat.'
    };
  }

  const template = getEnemyTemplate(bossTemplate.type);

  let bx = lastRoom.x + Math.floor(lastRoom.w / 2);
  let by = lastRoom.y + Math.floor(lastRoom.h / 2);

  if (bx === stairsX && by === stairsY) {
    if (lastRoom.h > 3) {
      by -= 1;
    } else if (lastRoom.w > 3) {
      bx -= 1;
    } else {
      by = Math.max(lastRoom.y, by - 1);
    }
  }

  if (bx >= 0 && bx < width && by >= 0 && by < height) {
    const bossHp = Math.floor(template.baseHp * globalThreatFactor * bossTemplate.hpMultiplier);
    const bossAtk = Math.max(2, Math.floor(template.baseAtk * Math.sqrt(globalThreatFactor) * bossTemplate.atkMultiplier));
    const bossDef = Math.floor(template.baseDef + (depth / 2) + bossTemplate.defBonus);

    const bossEnemyRaw: Enemy = {
      id: `boss_${depth}_${bx}_${by}`,
      x: bx,
      y: by,
      type: bossTemplate.type,
      name: `👑 ${bossTemplate.name}`,
      hp: bossHp,
      maxHp: bossHp,
      atk: bossAtk,
      def: bossDef,
      range: template.range,
      speed: bossTemplate.speed,
      color: bossTemplate.color,
      char: bossTemplate.char,
      state: EnemyState.Chasing,
      isElite: true,
      isBoss: true,
      archetype: 'boss_apex',
      eliteEffect: 'Titan',
      patrolPath: [{ x: bx, y: by }],
      patrolIndex: 0,
      debuffs: [],
      dropMaterials: template.dropMaterials,
      dropCatalysts: template.dropCatalysts,
      aiRole: 'boss',
      abilities: template.abilities || ['ground_slam', 'heavy_cleave'],
      tags: template.tags ? [...template.tags, 'boss'] : ['boss']
    };

    return applyCombatArchetypeAndChaosScaling(
      bossEnemyRaw,
      chaosScore,
      playerStats || undefined,
      depth,
      { nextFloat: rngFloat }
    );
  }

  return null;
}

export function spawnDungeonStandardEnemies(
  rooms: Room[],
  depth: number,
  stairsX: number,
  stairsY: number,
  chests: { x: number; y: number }[],
  existingEnemies: Enemy[],
  globalThreatFactor: number,
  chaosScore: number = 0,
  playerStats?: { level: number; str: number; dex: number; int: number; cha: number; lck: number },
  rngFloat: () => number = nextRunRandom,
  map?: TileType[][]
): Enemy[] {
  const enemies: Enemy[] = [...existingEnemies];
  let enemyId = 0;
  const roomsForChests = rooms.length > 1 ? rooms.slice(1) : rooms;

  roomsForChests.forEach((room) => {
    const spawnCount = Math.floor(rngFloat() * 2) + 1 + (depth > 4 ? 1 : 0);
    for (let sc = 0; sc < spawnCount; sc++) {
      const ex = room.x + Math.floor(rngFloat() * Math.max(1, room.w - 2)) + 1;
      const ey = room.y + Math.floor(rngFloat() * Math.max(1, room.h - 2)) + 1;

      const onStairs = (ex === stairsX && ey === stairsY);
      const onChest = chests.some(c => c.x === ex && c.y === ey);
      const duplicated = enemies.some(e => e.x === ex && e.y === ey);
      const isWalkableSpot = !map || map[ey]?.[ex] === TileType.Floor;

      if (!onStairs && !onChest && !duplicated && isWalkableSpot) {
        // Data-driven enemy generation via SpawnTableRegistry
        const rolledType = (SpawnTableRegistry.rollEnemy('dungeon_standard', depth, 1, rngFloat) || EnemyType.Rat) as EnemyType;
        const type = rolledType;

        const template = getEnemyTemplate(type);
        let name = template.name;
        let baseHp = template.baseHp;
        let baseAtk = template.baseAtk;
        let baseDef = template.baseDef;
        let range = template.range;
        let speed = template.speed;
        let char = template.char;
        let color = template.color;

        const isEarlyGameDungeon = depth <= 2;
        const isElite = !isEarlyGameDungeon && rngFloat() < (0.08 + (globalThreatFactor - 1) * 0.08);

        let difficultyTier: 'easy' | 'standard' | 'tough' | 'apex' = 'standard';
        if (depth === 1) {
          difficultyTier = (type === EnemyType.Rat || type === EnemyType.Slime || type === EnemyType.Goblin) ? 'easy' : 'standard';
        } else if (depth === 2) {
          difficultyTier = (type === EnemyType.Rat || type === EnemyType.Slime) ? 'easy' : 'standard';
        }

        let eliteEffect: string | undefined = undefined;

        if (isElite) {
          difficultyTier = 'tough';
          const perks = ['Noxious', 'Ignited', 'Regenerative', 'Stonewall', 'Scurrying'];
          const perk = perks[Math.floor(rngFloat() * perks.length)];
          name = `★ ${perk} ${name} ★`;
          color = '#ef4444';
          eliteEffect = perk;
        }

        const roomCorners = [
          { x: room.x, y: room.y },
          { x: room.x + room.w - 1, y: room.y },
          { x: room.x + room.w - 1, y: room.y + room.h - 1 },
          { x: room.x, y: room.y + room.h - 1 },
        ];

        const baseEnemy: Enemy = {
          id: `enemy_${depth}_${enemyId++}`,
          x: ex,
          y: ey,
          type,
          name,
          hp: baseHp,
          maxHp: baseHp,
          atk: baseAtk,
          def: baseDef,
          difficultyTier,
          range,
          speed,
          color,
          char,
          state: EnemyState.Patrolling,
          isElite,
          eliteEffect,
          patrolPath: roomCorners,
          patrolIndex: 0,
          debuffs: [],
        };

        const scaledEnemy = applyCombatArchetypeAndChaosScaling(
          baseEnemy,
          chaosScore,
          playerStats || undefined,
          depth,
          { nextFloat: rngFloat }
        );

        // Ensure early dungeon depth enemies are killable and do not have absurd defense or overwhelming HP
        if (depth <= 2 && !isElite) {
          scaledEnemy.def = Math.min(1, scaledEnemy.def);
          // Moderate HP for early depths so novice adventurers have a fair fighting chance
          if (depth === 1) {
            scaledEnemy.hp = Math.min(38, Math.round(scaledEnemy.hp * 0.75));
            scaledEnemy.maxHp = scaledEnemy.hp;
          } else if (depth === 2) {
            scaledEnemy.hp = Math.min(50, Math.round(scaledEnemy.hp * 0.85));
            scaledEnemy.maxHp = scaledEnemy.hp;
          }
        } else if (depth <= 4 && !isElite) {
          scaledEnemy.def = Math.min(2, scaledEnemy.def);
        }

        enemies.push(scaledEnemy);
      }
    }
  });

  return enemies;
}

export function spawnDungeonCaptivesAndJailers(
  map: TileType[][],
  rooms: Room[],
  depth: number,
  playerX: number,
  playerY: number,
  stairsX: number,
  stairsY: number,
  chests: { x: number; y: number }[],
  enemies: Enemy[],
  rngFloat: () => number = nextRunRandom
): void {
  let captivesSpawned = 0;
  let guardSeq = 0;
  rooms.forEach((room) => {
    if (captivesSpawned >= 2) return;

    if (rngFloat() < 0.25) {
      const cx = room.x + Math.floor(rngFloat() * Math.max(1, room.w - 2)) + 1;
      const cy = room.y + Math.floor(rngFloat() * Math.max(1, room.h - 2)) + 1;

      const onStairs = (cx === stairsX && cy === stairsY);
      const onChest = chests.some(c => c.x === cx && c.y === cy);
      const isPlayerSpawn = (cx === playerX && cy === playerY);
      const duplicated = enemies.some(e => e.x === cx && e.y === cy);
      const isWalkable = map[cy]?.[cx] === TileType.Floor;

      if (!onStairs && !onChest && !isPlayerSpawn && !duplicated && isWalkable) {
        const names = ["Caged Cleric", "Captive Miner", "Imprisoned Peasant", "Locked-up Merchant", "Trapped Wanderer"];
        const chosenName = names[Math.floor(rngFloat() * names.length)];
        const captiveHp = 12 + Math.floor(depth * 2);

        enemies.push({
          id: `captive_${depth}_${captivesSpawned}_${cx}_${cy}`,
          x: cx,
          y: cy,
          type: 'captive',
          name: `🔒 ${chosenName}`,
          hp: captiveHp,
          maxHp: captiveHp,
          atk: 3 + Math.floor(depth * 0.5),
          def: 1,
          range: 1,
          speed: 1,
          color: '#f59e0b',
          char: '⛓️',
          state: EnemyState.Patrolling,
          isElite: false,
          patrolPath: [{ x: cx, y: cy }],
          patrolIndex: 0,
          debuffs: [],
          isCaptive: true,
          isFreed: false
        } as Enemy);

        const guardDirections = [
          { dx: -1, dy: 0 }, { dx: 1, dy: 0 }, { dx: 0, dy: -1 }, { dx: 0, dy: 1 }
        ];
        let guardsSpawned = 0;
        for (const dir of guardDirections) {
          if (guardsSpawned >= 2) break;
          const gx = cx + dir.dx;
          const gy = cy + dir.dy;
          if (gx >= room.x && gx < room.x + room.w && gy >= room.y && gy < room.y + room.h) {
            const onStairsGuard = (gx === stairsX && gy === stairsY);
            const onChestGuard = chests.some(c => c.x === gx && c.y === gy);
            const isPlayerSpawnGuard = (gx === playerX && gy === playerY);
            const duplicatedGuard = enemies.some(e => e.x === gx && e.y === gy);
            
            if (!onStairsGuard && !onChestGuard && !isPlayerSpawnGuard && !duplicatedGuard && map[gy]?.[gx] === TileType.Floor) {
              const guardType = depth >= 4 ? EnemyType.OrcBrute : EnemyType.Goblin;
              const guardHp = 40 + depth * 12;
              enemies.push({
                id: `prisoner_guard_${depth}_${guardSeq++}_${gx}_${gy}`,
                x: gx,
                y: gy,
                type: guardType,
                name: `🚨 Dungeon Jailer`,
                hp: guardHp,
                maxHp: guardHp,
                atk: 7 + Math.floor(depth * 1.5),
                def: 2 + Math.floor(depth * 0.5),
                range: 1,
                speed: 1.0,
                color: '#f87171',
                char: '⚔️',
                state: EnemyState.Patrolling,
                isElite: rngFloat() < 0.25,
                patrolPath: [{ x: gx, y: gy }, { x: cx, y: cy }],
                patrolIndex: 0,
                debuffs: []
              } as Enemy);
              guardsSpawned++;
            }
          }
        }

        captivesSpawned++;
      }
    }
  });
}

export function spawnFollowersOnLevelLoadByReset(
  enemiesArray: Enemy[],
  fList: Follower[],
  playerX: number,
  playerY: number,
  map: TileType[][],
  activeCompanionQuestsList?: any[]
): Enemy[] {
  const safeEnemies = enemiesArray || [];
  const filtered = safeEnemies.filter(e => !e?.isFollower || e?.id?.startsWith('wt_ally_'));
  const nextEnemies = [...filtered];
  
  const activeQuests = activeCompanionQuestsList || [];
  const activeQuestFollowerIds = activeQuests
    .filter((q: any) => q && q.durationTurns > 0)
    .map((q: any) => q.followerId);

  const safeFollowers = fList || [];
  const availableFollowers = safeFollowers.filter(fol => fol && (fol.hp > 0 || fol.archetypeId === 'luggage' || (fol as any).isLuggage) && !activeQuestFollowerIds.includes(fol.id));

  availableFollowers.forEach((fol) => {
    const spots = [
      { dx: -1, dy: 0 }, { dx: 1, dy: 0 }, { dx: 0, dy: -1 }, { dx: 0, dy: 1 },
      { dx: -1, dy: -1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 }, { dx: 1, dy: 1 }
    ];
    
    let spotX = playerX;
    let spotY = playerY;
    
    for (const s of spots) {
      const tx = playerX + s.dx;
      const ty = playerY + s.dy;
      const mapH = map?.length || LEVEL_HEIGHT;
      const mapW = map?.[0]?.length || LEVEL_WIDTH;
      if (tx >= 0 && tx < mapW && ty >= 0 && ty < mapH) {
        if (map[ty]?.[tx] === TileType.Floor || map[ty]?.[tx] === TileType.Grass || map[ty]?.[tx] === TileType.Path) {
          const occupied = nextEnemies.some(ne => ne.x === tx && ne.y === ty);
          if (!occupied) {
            spotX = tx;
            spotY = ty;
            break;
          }
        }
      }
    }

    const isLuggage = fol.archetypeId === 'luggage' || Boolean((fol as any).isLuggage) || (fol.name || '').toLowerCase() === 'the luggage';
    const isCat = !isLuggage && (fol.archetypeId === 'cat' || fol.char === '🐈' || fol.char === '🐱' || ['Jekku', 'Pulla', 'Alli', 'Leevi'].some((c) => fol.name?.includes(c)));
    const folChar = isLuggage ? '🧳' : isCat ? '🐈' : (fol.char || (fol.role === 'Knight' ? '🛡️' : fol.role === 'Mage' ? '🧙' : '🏹'));
    const folColor = isLuggage ? (fol.color || '#d97706') : isCat ? (fol.color || '#fb923c') : (fol.color || (fol.role === 'Knight' ? '#60a5fa' : fol.role === 'Mage' ? '#c084fc' : '#facc15'));
    const folName = isLuggage
      ? (fol.name || 'The Luggage')
      : isCat
      ? (fol.name.startsWith('🐈') ? fol.name : `🐈 ${fol.name}`)
      : (fol.name.startsWith('🛡️') ? fol.name : `🛡️ ${fol.name} (${fol.role || 'Companion'})`);

    let folRange = 1;
    if (isLuggage) {
      folRange = 1;
    } else if (fol.equipment?.weapon?.range && fol.equipment.weapon.range > 1) {
      folRange = fol.equipment.weapon.range;
    } else if (['Bow', 'Crossbow'].includes(fol.equipment?.weapon?.subType as string)) {
      folRange = 4;
    } else if (['Staff', 'Wand'].includes(fol.equipment?.weapon?.subType as string)) {
      folRange = 3;
    } else if (fol.equipment?.weapon?.subType === 'Spear') {
      folRange = 2;
    } else if (['Mage', 'Archer', 'Ranger', 'Hunter', 'Crossbowman', 'Sorcerer'].includes(fol.role) || fol.archetypeId === 'thief') {
      folRange = (fol.role === 'Mage' || fol.role === 'Sorcerer') ? 3 : (['Archer', 'Ranger', 'Hunter', 'Crossbowman'].includes(fol.role) ? 4 : 2);
    } else if (isCat && (fol.name?.includes('Alli') || fol.id?.includes('alli'))) {
      folRange = 3;
    }

    nextEnemies.push({
      id: `fol_${fol.id}_${Date.now()}`,
      x: spotX,
      y: spotY,
      type: isLuggage ? 'TheLuggage' : EnemyType.Goblin,
      name: folName,
      hp: Math.max(1, fol.hp),
      maxHp: fol.maxHp,
      atk: fol.atk,
      def: fol.def,
      range: folRange,
      speed: 1.0,
      char: folChar,
      color: folColor,
      state: EnemyState.Chasing,
      isElite: !isLuggage,
      isFollower: true,
      isLuggage,
      archetypeId: isLuggage ? 'luggage' : fol.archetypeId,
      followerId: fol.id,
      debuffs: [],
      patrolPath: [],
      patrolIndex: 0
    });
  });

  return nextEnemies;
}
