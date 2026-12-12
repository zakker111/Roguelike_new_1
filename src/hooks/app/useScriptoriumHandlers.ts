import React from 'react';
import { GameState, EquipmentItem, GlyphScribingResult, SoundCallback, LogCallback } from '../../types';
import { SPELL_SCROLLS } from '../../utils/spellScrolls';
import { appendBoundedLogs } from '../../utils/logBuffer';
import { formatGameTime } from '../../utils/overworld';

export interface UseScriptoriumHandlersOptions {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  addLogMessage: LogCallback;
  playSound: SoundCallback;
  activeScriptoriumScrollTemplateId: string | null;
  setActiveScriptoriumScrollTemplateId: (id: string | null) => void;
  setIsScriptoriumOpen: (open: boolean) => void;
}

export function useScriptoriumHandlers({
  gameState,
  setGameState,
  addLogMessage,
  playSound,
  activeScriptoriumScrollTemplateId,
  setActiveScriptoriumScrollTemplateId,
  setIsScriptoriumOpen,
}: UseScriptoriumHandlersOptions) {
  const handleTriggerScriptorium = (scrollTemplateId?: string) => {
    setActiveScriptoriumScrollTemplateId(scrollTemplateId || 'scroll_fireball');
    setIsScriptoriumOpen(true);
  };

  const handleScriptoriumSuccess = (result: GlyphScribingResult) => {
    const template =
      SPELL_SCROLLS.find(
        (t) =>
          t.id === activeScriptoriumScrollTemplateId ||
          t.id.includes(activeScriptoriumScrollTemplateId || '')
      ) || SPELL_SCROLLS[0];
    const isMasterwork = result.isMasterwork || result.outcome === 'flawless';

    const nextMats = { ...gameState.inventoryMaterials };
    const nextCats = { ...gameState.inventoryCatalysts };

    if (template.recipe) {
      if (template.recipe.materials) {
        Object.entries(template.recipe.materials).forEach(([matId, req]) => {
          nextMats[matId] = Math.max(0, (nextMats[matId] || 0) - req.required);
        });
      }
      if (template.recipe.catalysts) {
        Object.entries(template.recipe.catalysts).forEach(([catId, req]) => {
          nextCats[catId] = Math.max(0, (nextCats[catId] || 0) - req.required);
        });
      }
    } else {
      const parchmentKey = (nextMats['mat_parchment'] || 0) > 0 ? 'mat_parchment' : 'mat_leather';
      nextMats[parchmentKey] = Math.max(0, (nextMats[parchmentKey] || 0) - 1);
    }

    const newScroll: EquipmentItem = {
      id: `scroll_${template.id}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: isMasterwork ? `Masterwork ${template.name} 🌟` : `${template.name} 📜`,
      type: 'scroll' as any,
      subType: 'Scroll' as any,
      defense: 0,
      damage: isMasterwork ? Math.round(template.baseDamage * 1.3) : template.baseDamage,
      critChance: isMasterwork ? 0.25 : 0.1,
      range: 6,
      color: isMasterwork ? '#f59e0b' : '#38bdf8',
      description: isMasterwork
        ? `[MASTERWORK INKED] ${template.description} (0 MP cast cost, +30% potency, crafted with precision in the Arcane Scriptorium!)`
        : template.description,
      value: isMasterwork ? 300 : 150,
      durability: 100,
      maxDurability: 100,
      isMasterwork,
      scrollTemplateId: template.id,
    };

    playSound('spell');

    setGameState((prev) => ({
      ...prev,
      inventoryMaterials: nextMats,
      inventoryCatalysts: nextCats,
      equipmentInventory: [...prev.equipmentInventory, newScroll],
      logs: appendBoundedLogs(
        prev.logs,
        {
          id: `script_${Date.now()}`,
          text: isMasterwork
            ? `🌟 [ARCANUM MASTERWORK]: You have flawlessly inscribed ${newScroll.name}! (${result.accuracyScore}% accuracy, 0 MP cost, +30% spell power)`
            : `📜 [ARCANUM INKED]: You successfully inscribed ${newScroll.name} onto enchanted parchment!`,
          type: 'loot' as const,
          timestamp: formatGameTime(prev.gameTime).timeStr,
        },
        200
      ),
    }));

    window.dispatchEvent(
      new CustomEvent('spawn-game-effect', {
        detail: {
          x: gameState.playerX,
          y: gameState.playerY,
          text: isMasterwork ? '🌟 Masterwork Scroll!' : '+1 Spell Scroll 📜',
          type: 'heal',
        },
      })
    );
  };

  const handleScriptoriumFailure = () => {
    addLogMessage(
      '💥 [ARCANUM FIZZLE]: The glyph destabilized and dissolved into ash. Your parchment was lost to the ether.',
      'danger'
    );
    const parchmentKey =
      gameState.inventoryMaterials['mat_parchment'] !== undefined &&
      gameState.inventoryMaterials['mat_parchment'] > 0
        ? 'mat_parchment'
        : 'mat_leather';
    setGameState((prev) => ({
      ...prev,
      inventoryMaterials: {
        ...prev.inventoryMaterials,
        [parchmentKey]: Math.max(0, (prev.inventoryMaterials[parchmentKey] || 0) - 1),
      },
    }));
  };

  return {
    handleTriggerScriptorium,
    handleScriptoriumSuccess,
    handleScriptoriumFailure,
  };
}
