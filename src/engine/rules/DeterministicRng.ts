/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

function normalizeSeed(seed: number): number {
  const s = Math.floor(Number.isFinite(seed) ? seed : 1) >>> 0;
  return s === 0 ? 1 : s;
}

function hashStringToUint32(input: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return normalizeSeed(hash);
}

/**
 * Mixes a base seed with arbitrary numeric or string salts into a deterministic 32-bit seed.
 */
export function deriveSeed(baseSeed: number, ...parts: Array<number | string>): number {
  let acc = normalizeSeed(baseSeed);
  for (const part of parts) {
    const val = typeof part === 'string' ? hashStringToUint32(part) : normalizeSeed(part);
    acc ^= val + 0x9e3779b9 + ((acc << 6) >>> 0) + (acc >>> 2);
    acc = Math.imul(acc ^ (acc >>> 16), 0x85ebca6b) >>> 0;
  }
  return normalizeSeed(acc);
}

/**
 * Deterministic Mulberry32 PRNG with explicit state get/set and domain forking
 * for reproducible dungeon generation, AI tactics, and combat telemetry replays.
 */
export class DeterministicRng {
  private readonly initialSeed: number;
  private state: number;

  constructor(seed?: number, initialState?: number) {
    const resolvedSeed = seed !== undefined ? seed : Math.floor(Math.random() * 0x7fffffff) + 1;
    this.initialSeed = normalizeSeed(resolvedSeed);
    this.state = initialState !== undefined ? normalizeSeed(initialState) : this.initialSeed;
  }

  public getSeed(): number {
    return this.initialSeed;
  }

  public getState(): number {
    return this.state;
  }

  public setState(state: number): void {
    this.state = normalizeSeed(state);
  }

  public nextFloat(): number {
    if (testRandomMock) return testRandomMock();
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public nextInt(min: number, max: number): number {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    return Math.floor(this.nextFloat() * (hi - lo + 1)) + lo;
  }

  public chance(probability: number): boolean {
    return this.nextFloat() < probability;
  }

  public pick<T>(items: readonly T[]): T | undefined {
    if (!items || items.length === 0) return undefined;
    return items[Math.floor(this.nextFloat() * items.length)];
  }

  public shuffle<T>(items: readonly T[]): T[] {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.nextFloat() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  public fork(salt: number | string): DeterministicRng {
    return new DeterministicRng(deriveSeed(this.initialSeed, this.state, salt));
  }
}

let testRandomMock: (() => number) | null = null;
export function setTestRandomMock(mockFn: (() => number) | null) {
  testRandomMock = mockFn;
}

let activeRunRng = new DeterministicRng(12345);

export function setRunSeed(seed: number, state?: number): DeterministicRng {
  activeRunRng = new DeterministicRng(seed, state);
  return activeRunRng;
}

export function getRunRng(): DeterministicRng {
  return activeRunRng;
}

export function getRunSeed(): number {
  return activeRunRng.getSeed();
}

export function getRunRngState(): number {
  return activeRunRng.getState();
}

export function setRunRngState(state: number): void {
  activeRunRng.setState(state);
}

export function nextRunRandom(): number {
  return activeRunRng.nextFloat();
}

export function nextRunInt(min: number, max: number): number {
  return activeRunRng.nextInt(min, max);
}

export function runChance(probability: number): boolean {
  return activeRunRng.chance(probability);
}

export function forkRunRng(salt: number | string): DeterministicRng {
  return activeRunRng.fork(salt);
}
