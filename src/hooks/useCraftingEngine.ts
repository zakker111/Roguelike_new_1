import React from 'react';
import { GameState, AppTabSetter, LogCallback } from '../types';
import { useEquipmentCrafting } from './crafting/useEquipmentCrafting';
import { useSurvivalCrafting } from './crafting/useSurvivalCrafting';
import { useUtilityCrafting } from './crafting/useUtilityCrafting';

export interface UseCraftingEngineProps {
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  addLogMessage: LogCallback;
  setActiveTab: AppTabSetter;
  gameState: GameState;
}

export function useCraftingEngine(props: UseCraftingEngineProps) {
  const equipment = useEquipmentCrafting(props);
  const survival = useSurvivalCrafting(props);
  const utility = useUtilityCrafting(props);

  return {
    ...equipment,
    ...survival,
    ...utility,
  };
}

export * from './crafting';
