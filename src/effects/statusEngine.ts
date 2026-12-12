/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PlayerEffect } from '../types/entities';
import { EffectRegistry } from '../engine/effects/EffectRegistry';
import { EffectManager } from '../engine/effects/EffectManager';
import { ActiveEffect, EffectTarget } from '../engine/effects/types';
import { STATUS_EFFECT_REGISTRY, StatusStatModifiers } from './statusEffectRegistry';
import { statusDefToEngineDef } from '../game/content/gameEffects';

export interface ApplyStatusOptions {
  duration?: number;
  damagePerTurn?: number;
  healPerTurn?: number;
  statModifiers?: StatusStatModifiers;
}

/**
 * Shared EffectManager backed by an EffectRegistry synchronized with STATUS_EFFECT_REGISTRY.
 * Eliminates duplicate buff/debuff stacking, querying, and stat aggregation logic.
 */
function createUnifiedStatusRegistry(): EffectRegistry {
  const reg = new EffectRegistry();
  for (const id of Object.keys(STATUS_EFFECT_REGISTRY)) {
    const def = statusDefToEngineDef(id);
    if (def) {
      reg.registerEffect(def);
    }
  }
  return reg;
}

const unifiedStatusRegistry = createUnifiedStatusRegistry();
const unifiedStatusManager = new EffectManager(unifiedStatusRegistry);

function toActiveEffect(eff: PlayerEffect): ActiveEffect {
  return {
    id: eff.id,
    name: eff.name,
    type: eff.type,
    icon: eff.icon,
    color: eff.color,
    description: eff.description,
    duration: eff.turnsRemaining,
    maxDuration: eff.turnsRemaining,
    stacks: 1,
    maxStacks: 1,
    damagePerTurn: eff.damagePerTurn,
    healPerTurn: eff.healPerTurn,
    statModifiers: eff.statModifiers,
  };
}

function toPlayerEffect(eff: ActiveEffect): PlayerEffect {
  return {
    id: eff.id,
    name: eff.name,
    type: eff.type === 'buff' ? 'buff' : 'debuff',
    icon: eff.icon,
    color: eff.color,
    description: eff.description,
    turnsRemaining: eff.duration,
    damagePerTurn: eff.damagePerTurn,
    healPerTurn: eff.healPerTurn,
    statModifiers: eff.statModifiers,
  };
}

function createTarget(effects: PlayerEffect[] | undefined): EffectTarget {
  return {
    id: 'player',
    name: 'Player',
    hp: 100,
    maxHp: 100,
    isPlayer: true,
    activeEffects: effects ? effects.map(toActiveEffect) : [],
  };
}

/**
 * Creates an active PlayerEffect from the unified EffectManager & Status Effect Registry.
 */
export function createActiveStatus(id: string, options?: ApplyStatusOptions): PlayerEffect {
  const target = createTarget(undefined);
  const res = unifiedStatusManager.applyEffect(target, id, options);
  if (res.applied && res.effect) {
    return toPlayerEffect(res.effect);
  }

  return {
    id,
    name: id.charAt(0).toUpperCase() + id.slice(1),
    type: 'debuff',
    icon: '❓',
    description: 'Unknown status effect',
    turnsRemaining: options?.duration ?? 5,
    color: '#94a3b8',
    damagePerTurn: options?.damagePerTurn,
    healPerTurn: options?.healPerTurn,
    statModifiers: options?.statModifiers,
  };
}

/**
 * Applies a status effect to an array of active effects via the unified EffectManager.
 * Returns a new array without mutating the input array.
 */
export function applyStatusToList(
  effects: PlayerEffect[] | undefined,
  effectId: string,
  options?: ApplyStatusOptions
): PlayerEffect[] {
  const target = createTarget(effects);
  const hadEffect = unifiedStatusManager.hasEffect(target, effectId);
  const res = unifiedStatusManager.applyEffect(target, effectId, options);

  if (!res.applied) {
    const fallback = createActiveStatus(effectId, options);
    const list = effects ? [...effects] : [];
    const idx = list.findIndex((e) => e.id === effectId);
    if (idx >= 0) {
      list[idx] = fallback;
    } else {
      list.push(fallback);
    }
    return list;
  }

  // Ensure explicit duration overrides replace/refresh cleanly when updating existing effects
  if (hadEffect && options?.duration !== undefined && res.effect) {
    res.effect.duration = options.duration;
  }

  return (target.activeEffects || []).map(toPlayerEffect);
}

/**
 * Removes a specific status effect by ID using the unified EffectManager.
 */
export function removeStatusFromList(effects: PlayerEffect[] | undefined, effectId: string): PlayerEffect[] {
  if (!effects) return [];
  const target = createTarget(effects);
  unifiedStatusManager.removeEffect(target, effectId);
  return (target.activeEffects || []).map(toPlayerEffect);
}

/**
 * Checks whether an effect list has an active effect via the unified EffectManager.
 */
export function hasStatusInList(effects: PlayerEffect[] | undefined, effectId: string): boolean {
  if (!effects) return false;
  return unifiedStatusManager.hasEffect(createTarget(effects), effectId);
}

/**
 * Aggregates all stat modifiers across a list of active effects via the unified EffectManager.
 */
export function aggregateStatusModifiers(effects: PlayerEffect[] | undefined): Required<StatusStatModifiers> {
  const agg = unifiedStatusManager.aggregateStatModifiers(createTarget(effects));
  return {
    atk: agg.atk,
    def: agg.def,
    crit: agg.crit,
    lck: agg.lck,
    speed: agg.speed,
  };
}
