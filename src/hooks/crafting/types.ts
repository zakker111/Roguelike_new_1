import React from "react";
import { GameState, AppTabSetter, LogCallback } from "../../types";

export interface CraftingSubEngineProps {
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  addLogMessage: LogCallback;
  setActiveTab: AppTabSetter;
  gameState: GameState;
}
