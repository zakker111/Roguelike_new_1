/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ContentRegistry } from '../engine';
import { bootstrapGame } from '../game/bootstrap';

let registriesBootstrapped = false;

/**
 * Initializes the canonical ContentRegistry via bootstrapGame() and syncs
 * global runtime registries on window (enemies, houses) from that single source of truth.
 */
export function initCustomRegistries(): void {
  const content = ContentRegistry.getInstance();
  if (!registriesBootstrapped) {
    bootstrapGame(content);
    registriesBootstrapped = true;
  }

  if (typeof window === 'undefined') return;

  if (!(window as any).customEnemies) {
    (window as any).customEnemies = content.enemies
      .getAll()
      .filter((e) => e.id !== 'captive')
      .map((e) => ({
        type: e.id,
        name: e.name,
        baseHp: e.baseHp,
        baseAtk: e.baseAtk,
        baseDef: e.baseDef,
        range: e.range,
        speed: e.speed,
        char: e.char,
        color: e.color,
        dropMaterials: e.dropMaterials,
        dropCatalysts: e.dropCatalysts,
        abilities: e.abilities,
        tags: e.tags,
        aiRole: e.aiRole,
      }));
  }

  if (!(window as any).customHouses) {
    (window as any).customHouses = [
      { id: 'blacksmith', name: 'Blacksmith Shop', x: 4, y: 3, w: 8, h: 8 },
      { id: 'apothecary', name: 'Apothecary Shop', x: 37, y: 3, w: 8, h: 8 },
      { id: 'tavern', name: 'Tavern & Inn', x: 18, y: 3, w: 14, h: 8 },
      { id: 'villager1', name: 'Villager Cottage Left', x: 4, y: 19, w: 8, h: 8 },
      { id: 'villager2', name: 'Villager Cottage Right', x: 37, y: 19, w: 8, h: 8 },
      { id: 'barracks', name: 'Guard Barracks', x: 18, y: 20, w: 14, h: 7 },
    ];
  }
}
