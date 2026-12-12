/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Enemy, GameState } from '../../types';
import { TurnEngine } from '../../engine/rules/TurnEngine';

export interface ScheduledTurnResult {
  actionCountsByIndex: number[];
  energiesByIndex: number[];
  nextPlayerTurnEnergy: number;
  playerSpeed: number;
}

const MIN_ACTOR_SPEED = 0.25;
const MAX_ACTOR_SPEED = 3.0;
const MAX_ACTIONS_PER_ACTOR_PER_TURN = 3;

export function clampActorSpeed(rawSpeed: number | undefined): number {
  if (typeof rawSpeed !== 'number' || !Number.isFinite(rawSpeed) || rawSpeed <= 0) {
    return 1.0;
  }
  return Math.max(MIN_ACTOR_SPEED, Math.min(MAX_ACTOR_SPEED, rawSpeed));
}

export function resolvePlayerEffectiveSpeed(state: Pick<GameState, 'activeFoodBuff' | 'playerStats'>): number {
  const foodSpeedBonus = state.activeFoodBuff?.speedBonus || 0;
  const buffMultiplier = 1.0 + foodSpeedBonus * 0.1;
  return clampActorSpeed(buffMultiplier);
}

/**
 * Wraps the headless TurnEngine energy scheduler for a single player turn cycle.
 * Registers all living enemies before the player so equal-speed actors cleanly execute 1:1
 * per player turn, while faster (>1.0) or slower (<1.0) actors earn or skip turns proportionally.
 */
export function scheduleTurnActors(
  state: Pick<GameState, 'activeFoodBuff' | 'playerStats' | 'playerTurnEnergy'>,
  enemies: Enemy[]
): ScheduledTurnResult {
  const actionCountsByIndex = new Array<number>(enemies.length).fill(0);
  const energiesByIndex = enemies.map((e) => (typeof e.energy === 'number' && Number.isFinite(e.energy) ? Math.max(0, e.energy) : 0));

  const engine = new TurnEngine();
  const keyToIndex = new Map<string, number>();

  for (let i = 0; i < enemies.length; i++) {
    const enemy = enemies[i];
    if (!enemy || enemy.hp <= 0) continue;

    const participantKey = `actor_${i}_${enemy.id || 'mob'}`;
    keyToIndex.set(participantKey, i);
    engine.addParticipant({
      id: participantKey,
      name: enemy.name,
      speed: clampActorSpeed(enemy.speed),
      energy: energiesByIndex[i],
      isPlayer: false,
      isAlive: true,
    });
  }

  const playerSpeed = resolvePlayerEffectiveSpeed(state);
  const initialPlayerEnergy = Math.max(0, (state.playerTurnEnergy ?? 100) - 100);
  engine.addParticipant({
    id: 'player',
    name: 'Player',
    speed: playerSpeed,
    energy: initialPlayerEnergy,
    isPlayer: true,
    isAlive: true,
  });

  const maxSteps = Math.max(30, enemies.length * 4 + 10);
  for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
    const step = engine.nextActor(50);
    if (!step) break;

    if (step.actor.isPlayer) {
      break;
    }

    const idx = keyToIndex.get(step.actor.id);
    if (idx !== undefined && actionCountsByIndex[idx] < MAX_ACTIONS_PER_ACTOR_PER_TURN) {
      actionCountsByIndex[idx] += 1;
    }
    engine.consumeAction(step.actor.id, 100);
  }

  for (const [key, idx] of keyToIndex.entries()) {
    const participant = engine.getParticipant(key);
    if (participant) {
      energiesByIndex[idx] = participant.energy;
    }
  }

  const nextPlayerTurnEnergy = engine.getParticipant('player')?.energy ?? 100;

  return {
    actionCountsByIndex,
    energiesByIndex,
    nextPlayerTurnEnergy,
    playerSpeed,
  };
}
