/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ContentRegistry, EffectDefinition } from '../../engine';
import { STATUS_EFFECT_REGISTRY } from '../../effects/statusEffectRegistry';

/**
 * Converts a legacy StatusEffectDefinition into a unified engine EffectDefinition.
 */
export function statusDefToEngineDef(id: string): EffectDefinition | undefined {
  const def = STATUS_EFFECT_REGISTRY[id];
  if (!def) return undefined;

  return {
    id: def.id,
    name: def.name,
    type: def.type,
    icon: def.icon,
    color: def.color,
    description: def.description,
    defaultDuration: def.defaultDuration,
    maxStacks: def.maxStacks ?? 1,
    stacking: 'refresh',
    damagePerTurn: def.damagePerTurn,
    healPerTurn: def.healPerTurn,
    statModifiers: def.statModifiers,
    inhibitions: def.preventsAction
      ? {
          preventMovement: true,
          preventAttack: true,
          preventAbilities: true,
        }
      : undefined,
    onTickLog: def.onTickLog,
    onApplyLog: def.onApplyLog,
    onExpireLog: def.onExpireLog,
  };
}

/**
 * Bootstraps game-specific status effects into ContentRegistry.effects
 */
export function bootstrapGameEffects(content: ContentRegistry = ContentRegistry.getInstance()): void {
  // Synchronize all fantasy status effect templates into the engine EffectRegistry
  for (const id of Object.keys(STATUS_EFFECT_REGISTRY)) {
    const engineDef = statusDefToEngineDef(id);
    if (engineDef) {
      content.effects.register(engineDef);
    }
  }

  // Registers unique high-tier game curse effect
  content.effects.register({
    id: 'abyssal_curse',
    name: 'Abyssal Curse',
    type: 'debuff',
    icon: '👁️',
    color: '#6b21a8',
    description: 'Corrupts bodily energy, continuously siphoning life.',
    defaultDuration: 5,
    maxStacks: 1,
    stacking: 'refresh',
    damagePerTurn: 8,
    damageType: 'shadow',
    tags: ['curse', 'shadow', 'dot'],
    statModifiers: {
      def: -3,
      atk: -2
    }
  });
}
