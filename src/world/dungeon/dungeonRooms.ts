/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TileType } from '../../types';
import { Room } from './types';
import { nextRunRandom } from '../../engine/rules/DeterministicRng';

export const ROOM_TYPES: ('standard' | 'circular' | 'pillared' | 'basin' | 'composite')[] = [
  'standard', 'circular', 'pillared', 'basin', 'composite'
];

export function generateDungeonRooms(
  map: TileType[][],
  width: number,
  height: number,
  maxRoomsNum: number = 14,
  minRoomSize: number = 5,
  maxRoomSize: number = 11,
  rngFloat: () => number = nextRunRandom
): Room[] {
  const rooms: Room[] = [];

  for (let i = 0; i < maxRoomsNum; i++) {
    const rw = Math.floor(rngFloat() * (maxRoomSize - minRoomSize + 1)) + minRoomSize;
    const rh = Math.floor(rngFloat() * (maxRoomSize - minRoomSize + 1)) + minRoomSize;
    const rx = Math.floor(rngFloat() * (width - rw - 4)) + 2;
    const ry = Math.floor(rngFloat() * (height - rh - 4)) + 2;

    const chosenType = ROOM_TYPES[i % ROOM_TYPES.length];
    const newRoom: Room = { x: rx, y: ry, w: rw, h: rh, type: chosenType };

    // Check overlap with 1-tile margin for clean room definitions
    let overlap = false;
    for (const r of rooms) {
      if (
        newRoom.x < r.x + r.w + 2 &&
        newRoom.x + newRoom.w + 2 > r.x &&
        newRoom.y < r.y + r.h + 2 &&
        newRoom.y + newRoom.h + 2 > r.y
      ) {
        overlap = true;
        break;
      }
    }

    if (!overlap) {
      rooms.push(newRoom);
      carveRoomOnMap(map, newRoom);
    }
  }

  // Ensure minimum room connectivity of at least 2 rooms
  if (rooms.length < 2) {
    const fallbackX = Math.max(2, width - 10);
    const fallbackY = Math.max(2, height - 10);
    const fallbackRoom: Room = { x: fallbackX, y: fallbackY, w: 6, h: 6, type: 'standard' };
    rooms.push(fallbackRoom);
    carveRoomOnMap(map, fallbackRoom);
  }

  return rooms;
}

export function carveRoomOnMap(map: TileType[][], room: Room): void {
  const { x: rx, y: ry, w: rw, h: rh, type: chosenType } = room;

  if (chosenType === 'circular') {
    const cx = rx + Math.floor(rw / 2);
    const cy = ry + Math.floor(rh / 2);
    const radius = Math.min(rw, rh) / 2;
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        const distSq = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (distSq <= radius * radius) {
          map[y][x] = TileType.Floor;
        }
      }
    }
  } else if (chosenType === 'composite') {
    // L-shaped or T-shaped room by carving two overlapping rectangles
    const subW1 = Math.floor(rw * 0.7);
    const subH1 = rh;
    const subW2 = rw;
    const subH2 = Math.floor(rh * 0.7);
    for (let y = ry; y < ry + subH1; y++) {
      for (let x = rx; x < rx + subW1; x++) {
        map[y][x] = TileType.Floor;
      }
    }
    for (let y = ry + rh - subH2; y < ry + rh; y++) {
      for (let x = rx; x < rx + subW2; x++) {
        map[y][x] = TileType.Floor;
      }
    }
  } else {
    // Standard, Pillared, or Basin chambers
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        map[y][x] = TileType.Floor;
      }
    }

    // Add internal tactical pillars for 'pillared' archetype
    if (chosenType === 'pillared' && rw >= 7 && rh >= 7) {
      const px1 = rx + 2;
      const px2 = rx + rw - 3;
      const py1 = ry + 2;
      const py2 = ry + rh - 3;

      map[py1][px1] = TileType.Wall;
      map[py1][px2] = TileType.Wall;
      map[py2][px1] = TileType.Wall;
      map[py2][px2] = TileType.Wall;
    }

    // Add central water/lava basin for 'basin' archetype
    if (chosenType === 'basin' && rw >= 6 && rh >= 6) {
      const cx = rx + Math.floor(rw / 2);
      const cy = ry + Math.floor(rh / 2);
      for (let by = cy - 1; by <= cy; by++) {
        for (let bx = cx - 1; bx <= cx; bx++) {
          map[by][bx] = TileType.Water;
        }
      }
    }
  }
}

export function carveUnderworldLavaPools(
  map: TileType[][],
  rooms: Room[],
  depth: number,
  stairsX: number,
  stairsY: number,
  playerX: number,
  playerY: number,
  rngFloat: () => number = nextRunRandom
): void {
  if (depth < 6) return;

  rooms.forEach((room) => {
    if (rngFloat() < 0.45 && room.w > 3 && room.h > 3) {
      const lavaW = Math.floor(rngFloat() * 2) + 2;
      const lavaH = Math.floor(rngFloat() * 2) + 1;
      const lx = room.x + Math.floor(rngFloat() * Math.max(1, room.w - lavaW - 1)) + 1;
      const ly = room.y + Math.floor(rngFloat() * Math.max(1, room.h - lavaH - 1)) + 1;
      for (let y = ly; y < ly + lavaH; y++) {
        for (let x = lx; x < lx + lavaW; x++) {
          if (map[y] && map[y][x] === TileType.Floor && !(x === playerX && y === playerY) && !(x === stairsX && y === stairsY)) {
            map[y][x] = TileType.Water; // In underworld, Water is styled/treated as Lava!
          }
        }
      }
    }
  });
}

/**
 * Spawns subterranean mineral ore veins (Copper and Iron) in cavern walls and room alcoves.
 */
export function spawnSubterraneanOreVeins(
  map: TileType[][],
  rooms: Room[],
  depth: number,
  stairsX: number,
  stairsY: number,
  playerX: number,
  playerY: number,
  rngFloat: () => number = nextRunRandom
): void {
  rooms.forEach((room) => {
    if (rngFloat() < 0.55) {
      const candidates: { x: number; y: number }[] = [];
      for (let y = room.y; y < room.y + room.h; y++) {
        for (let x = room.x; x < room.x + room.w; x++) {
          if (
            map[y]?.[x] === TileType.Floor &&
            !(x === playerX && y === playerY) &&
            !(x === stairsX && y === stairsY)
          ) {
            const hasAdjacentWall =
              map[y - 1]?.[x] === TileType.Wall ||
              map[y + 1]?.[x] === TileType.Wall ||
              map[y]?.[x - 1] === TileType.Wall ||
              map[y]?.[x + 1] === TileType.Wall;
            if (hasAdjacentWall) {
              candidates.push({ x, y });
            }
          }
        }
      }

      if (candidates.length > 0) {
        const oreCount = Math.min(candidates.length, Math.floor(rngFloat() * 2) + 1);
        for (let i = 0; i < oreCount; i++) {
          const idx = Math.floor(rngFloat() * candidates.length);
          const spot = candidates.splice(idx, 1)[0];
          const isIron = depth >= 3 ? rngFloat() < 0.55 : rngFloat() < 0.20;
          map[spot.y][spot.x] = isIron ? TileType.IronVein : TileType.CopperVein;
        }
      }
    }
  });
}
