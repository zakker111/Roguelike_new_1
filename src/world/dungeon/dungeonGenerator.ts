/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TileType, Trap, Chest, Enemy } from '../../types';
import { GeneratedDungeonLevel, Room } from './types';
import { carveUnderworldLavaPools, spawnSubterraneanOreVeins } from './dungeonRooms';
import { placeDungeonDoors } from './dungeonCorridors';
import { spawnDungeonTraps, spawnDungeonChests } from './dungeonTrapsAndChests';
import {
  calculateGlobalThreatFactor,
  spawnDungeonBoss,
  spawnDungeonStandardEnemies,
  spawnDungeonCaptivesAndJailers
} from './dungeonEntities';
import { DungeonManager } from '../../engine/dungeon/DungeonManager';
import { DungeonTile, DungeonRoomDefinition } from '../../engine/dungeon/types';
import { DeterministicRng, forkRunRng } from '../../engine/rules/DeterministicRng';

function mapEngineCellToTileType(cell: DungeonTile): TileType {
  switch (cell) {
    case 'floor':
    case 'corridor':
    case 'door':
      return TileType.Floor;
    case 'stairs_up':
      return TileType.StairsUp;
    case 'stairs_down':
      return TileType.StairsDown;
    case 'wall':
    case 'pillar':
    default:
      return TileType.Wall;
  }
}

function toLegacyRooms(
  definitions: DungeonRoomDefinition[],
  map: TileType[][],
  width: number,
  height: number,
  playerX: number,
  playerY: number,
  stairsX: number,
  stairsY: number,
  rngFloat: () => number
): Room[] {
  const rooms: Room[] = [];
  for (const def of definitions) {
    const rx = Math.max(1, Math.min(width - 4, def.x));
    const ry = Math.max(1, Math.min(height - 4, def.y));
    const rw = Math.max(3, Math.min(width - 1 - rx, def.width));
    const rh = Math.max(3, Math.min(height - 1 - ry, def.height));
    const roomType: Room['type'] =
      def.shape === 'circular' ? 'circular' : def.shape === 'pillared' ? 'pillared' : 'standard';
    rooms.push({ x: rx, y: ry, w: rw, h: rh, type: roomType });
  }

  // If generator only emitted entrance/exit bounds (e.g. cellular caverns), sample open cavern chambers
  if (rooms.length <= 2) {
    const floorPoints: Array<{ x: number; y: number }> = [];
    for (let y = 3; y < height - 4; y++) {
      for (let x = 3; x < width - 4; x++) {
        if (map[y][x] === TileType.Floor && !(x === playerX && y === playerY) && !(x === stairsX && y === stairsY)) {
          floorPoints.push({ x, y });
        }
      }
    }
    const desiredExtra = Math.min(4, Math.floor(floorPoints.length / 40));
    for (let i = 0; i < desiredExtra && floorPoints.length > 0; i++) {
      const sample = floorPoints[Math.floor(rngFloat() * floorPoints.length)];
      const rx = Math.max(1, Math.min(width - 7, sample.x - 2));
      const ry = Math.max(1, Math.min(height - 7, sample.y - 2));
      rooms.splice(Math.max(0, rooms.length - 1), 0, {
        x: rx,
        y: ry,
        w: 5,
        h: 5,
        type: 'standard',
      });
    }
  }

  if (rooms.length === 0) {
    rooms.push({
      x: Math.max(1, Math.min(width - 6, playerX - 2)),
      y: Math.max(1, Math.min(height - 6, playerY - 2)),
      w: 5,
      h: 5,
      type: 'standard',
    });
  }

  return rooms;
}

export function generateLevel(
  width: number,
  height: number,
  depth: number,
  turnsPlayed: number,
  realTimeSeconds: number,
  playerStats?: { level: number; str: number; dex: number; int: number; cha: number; lck: number },
  currentWeapon?: { damage: number; name?: string } | null,
  defeatedEnemiesCount?: { [key: string]: number },
  clearedCampsCount?: number,
  chaosScore?: number,
  seed?: number,
  generatorId?: string
): GeneratedDungeonLevel {
  const resolvedSeed =
    seed !== undefined ? seed : forkRunRng(`dungeon_depth_${depth}_${turnsPlayed}`).getSeed();
  const levelRng = new DeterministicRng(resolvedSeed);
  const rngFloat = () => levelRng.nextFloat();

  const resolvedGeneratorId =
    generatorId ||
    (depth % 4 === 2
      ? 'bsp_dungeon'
      : depth % 4 === 3
      ? 'cellular_cave'
      : 'rooms_and_corridors');

  // 1. Unified layout generation via headless DungeonManager
  const layout = DungeonManager.getInstance().generateDungeon({
    id: resolvedGeneratorId,
    name: resolvedGeneratorId,
    width,
    height,
    depth,
    seed: resolvedSeed,
    minRooms: 6,
    maxRooms: 12,
    minRoomSize: 5,
    maxRoomSize: 10,
    corridorWidth: 2,
    roomPadding: 2,
  });

  const map: TileType[][] = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        return TileType.Wall;
      }
      return mapEngineCellToTileType(layout.grid[y]?.[x] ?? 'wall');
    })
  );

  // 2. Place Player Spawn & Stairs Up
  let playerX = Math.max(1, Math.min(width - 2, layout.playerSpawn.x));
  let playerY = Math.max(1, Math.min(height - 2, layout.playerSpawn.y));
  if (map[playerY][playerX] === TileType.Wall) {
    outerUp: for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        if (map[y][x] === TileType.Floor || map[y][x] === TileType.StairsUp) {
          playerX = x;
          playerY = y;
          break outerUp;
        }
      }
    }
  }
  map[playerY][playerX] = TileType.StairsUp;

  // 3. Place Stairs Down distinct from Stairs Up
  let stairsX = Math.max(1, Math.min(width - 2, layout.stairsDown.x));
  let stairsY = Math.max(1, Math.min(height - 2, layout.stairsDown.y));
  if (
    map[stairsY][stairsX] === TileType.Wall ||
    (stairsX === playerX && stairsY === playerY)
  ) {
    let bestDist = -1;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        if (map[y][x] === TileType.Floor && !(x === playerX && y === playerY)) {
          const dist = (x - playerX) ** 2 + (y - playerY) ** 2;
          if (dist > bestDist) {
            bestDist = dist;
            stairsX = x;
            stairsY = y;
          }
        }
      }
    }
  }
  map[stairsY][stairsX] = TileType.StairsDown;

  // 4. Adapt semantic DungeonManager rooms & add doorway thresholds
  const rooms = toLegacyRooms(
    layout.rooms,
    map,
    width,
    height,
    playerX,
    playerY,
    stairsX,
    stairsY,
    rngFloat
  );
  placeDungeonDoors(map, width, height, 0.22, rngFloat);

  // 5. Place Torches and Cozy Fireplaces on verified floor tiles
  rooms.forEach((room, index) => {
    if ((index === 1 || index === 3 || index === 5) && index < rooms.length - 1) {
      const fx = Math.floor(room.x + room.w / 2);
      const fy = Math.floor(room.y + room.h / 2);
      if (
        map[fy]?.[fx] === TileType.Floor &&
        !(fx === playerX && fy === playerY) &&
        !(fx === stairsX && fy === stairsY)
      ) {
        map[fy][fx] = TileType.Fireplace;
      }
    }
    const corners = [
      { x: room.x, y: room.y },
      { x: room.x + room.w - 1, y: room.y },
      { x: room.x, y: room.y + room.h - 1 },
      { x: room.x + room.w - 1, y: room.y + room.h - 1 }
    ];
    corners.forEach((pt) => {
      if (
        map[pt.y]?.[pt.x] === TileType.Floor &&
        !(pt.x === playerX && pt.y === playerY) &&
        !(pt.x === stairsX && pt.y === stairsY)
      ) {
        map[pt.y][pt.x] = TileType.Torch;
      }
    });
  });

  // 6. Underworld Lava Pools (depth >= 6) & Subterranean Ore Veins
  carveUnderworldLavaPools(map, rooms, depth, stairsX, stairsY, playerX, playerY, rngFloat);
  spawnSubterraneanOreVeins(map, rooms, depth, stairsX, stairsY, playerX, playerY, rngFloat);

  // 7. Spawn Traps & Chests deterministically
  const traps: Trap[] = spawnDungeonTraps(
    map,
    width,
    height,
    depth,
    playerX,
    playerY,
    stairsX,
    stairsY,
    0.08,
    undefined,
    rngFloat
  );
  const chests: Chest[] = spawnDungeonChests(rooms, depth, stairsX, stairsY, rngFloat, map);

  // 8. Threat Calculation and Seeded Enemy Spawning
  const globalThreatFactor = calculateGlobalThreatFactor(
    depth,
    turnsPlayed,
    realTimeSeconds,
    playerStats,
    currentWeapon,
    defeatedEnemiesCount,
    clearedCampsCount
  );

  let enemies: Enemy[] = [];

  const boss = spawnDungeonBoss(
    rooms,
    depth,
    width,
    height,
    stairsX,
    stairsY,
    globalThreatFactor,
    chaosScore || 0,
    playerStats,
    rngFloat
  );
  if (boss) {
    enemies.push(boss);
  }

  enemies = spawnDungeonStandardEnemies(
    rooms,
    depth,
    stairsX,
    stairsY,
    chests,
    enemies,
    globalThreatFactor,
    chaosScore || 0,
    playerStats,
    rngFloat,
    map
  );

  spawnDungeonCaptivesAndJailers(
    map,
    rooms,
    depth,
    playerX,
    playerY,
    stairsX,
    stairsY,
    chests,
    enemies,
    rngFloat
  );

  return {
    map,
    playerX,
    playerY,
    traps,
    chests,
    enemies,
  };
}
