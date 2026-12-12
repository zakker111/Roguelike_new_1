import React, { useCallback } from 'react';
import { GameState, GameLogMessage, OverworldChunk, TileType } from '../types';
import { playSound } from '../utils/audio';
import { computeFOV } from '../utils/ai';
import { harvestWorldResource } from '../utils/harvestEngine';
import { chunkBackgroundCache } from '../canvas/chunkBackgroundCache';
import { invalidateChunkCanvasCache } from '../components/worldmap/chunkTileRasterizer';

export interface UseWorldInteractionProps {
  gameStateRef?: React.MutableRefObject<GameState>;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  addLogMessage: (text: string, type?: GameLogMessage['type']) => void;
  executeEnemiesTurn: (px: number, py: number) => void;
  setIsGameOver?: (over: boolean) => void;
  setShakeTrigger?: React.Dispatch<React.SetStateAction<number>>;
}

export function useWorldInteraction({
  gameStateRef,
  setGameState,
  addLogMessage,
  executeEnemiesTurn,
}: UseWorldInteractionProps) {

  /**
   * Handles multi-floor overworld stairs transitions (ground floor <-> 2nd floor).
   */
  const handleOverworldStairsTransition = useCallback((targetX: number, targetY: number, direction: 'up' | 'down') => {
    const isUp = direction === 'up';

    if (gameStateRef?.current) {
      const gs = gameStateRef.current;
      if (!gs.isOverworld) return;
      const currentZ = gs.overworldZ ?? 0;
      if (isUp && currentZ >= 1) {
        addLogMessage('🪜 You are already on the upper floor.', 'system');
        return;
      }
      if (!isUp && currentZ <= 0) {
        addLogMessage('🪜 You are already on the ground floor.', 'system');
        return;
      }
      const key = `${gs.currentChunkX},${gs.currentChunkY}`;
      const chunk = gs.overworldChunks[key];
      if (!chunk || (isUp && !chunk.secondFloorMap)) {
        addLogMessage('🪜 These stairs lead nowhere.', 'system');
        return;
      }
    }

    playSound('levelUp');
    addLogMessage(`🪜 You climb ${isUp ? 'up' : 'down'} the stairs to the ${isUp ? 'second' : 'ground'} floor.`, 'system');

    setGameState((prev) => {
      if (!prev.isOverworld) return prev;
      const currentZ = prev.overworldZ ?? 0;
      if (isUp && currentZ >= 1) return prev;
      if (!isUp && currentZ <= 0) return prev;

      const chunkKey = `${prev.currentChunkX},${prev.currentChunkY}`;
      const currentChunk = prev.overworldChunks[chunkKey];
      if (!currentChunk) return prev;
      if (isUp && !currentChunk.secondFloorMap) return prev;

      const isGoingToSecond = isUp;
      const updatedChunk: OverworldChunk = {
        ...currentChunk,
        map: isGoingToSecond ? prev.map : currentChunk.map,
        discovered: isGoingToSecond ? prev.discovered : currentChunk.discovered,
        visible: isGoingToSecond ? prev.visible : currentChunk.visible,
        secondFloorMap: isGoingToSecond ? currentChunk.secondFloorMap : prev.map,
        secondFloorDiscovered: isGoingToSecond ? currentChunk.secondFloorDiscovered : prev.discovered,
        secondFloorVisible: isGoingToSecond ? currentChunk.secondFloorVisible : prev.visible,
      };

      const nextOverworldChunks = {
        ...prev.overworldChunks,
        [chunkKey]: updatedChunk
      };

      const targetMap = isGoingToSecond
        ? currentChunk.secondFloorMap!
        : currentChunk.map;
      const targetDiscovered = isGoingToSecond
        ? (currentChunk.secondFloorDiscovered || targetMap.map((row) => row.map(() => false)))
        : currentChunk.discovered;

      const fov = computeFOV(targetX, targetY, targetMap, 6);
      const nextDiscovered = targetMap.map((row, y) =>
        row.map((cell, x) => Boolean(targetDiscovered[y]?.[x] || fov[y]?.[x]))
      );

      return {
        ...prev,
        overworldZ: isGoingToSecond ? 1 : 0,
        map: targetMap,
        discovered: nextDiscovered,
        visible: fov,
        playerX: targetX,
        playerY: targetY,
        overworldChunks: nextOverworldChunks
      };
    });

    chunkBackgroundCache.invalidate();
    if (gameStateRef?.current) {
      invalidateChunkCanvasCache(gameStateRef.current.currentChunkX, gameStateRef.current.currentChunkY);
    }
    executeEnemiesTurn(targetX, targetY);
  }, [gameStateRef, setGameState, addLogMessage, executeEnemiesTurn]);

  /**
   * Handles harvesting resources like trees (wood) and ore veins (copper/iron).
   */
  const handleResourceHarvest = useCallback((
    tile: TileType,
    targetX: number,
    targetY: number,
    gameState: GameState
  ): boolean => {
    const result = harvestWorldResource(tile, targetX, targetY, gameState);
    if (!result.handled) return false;

    if (result.soundToPlay) {
      playSound(result.soundToPlay);
    }
    if (result.logMessage) {
      addLogMessage(result.logMessage, result.logType || 'system');
    }
    if (result.effectText) {
      const ev = new CustomEvent('spawn-game-effect', {
        detail: {
          x: targetX,
          y: targetY,
          text: result.effectText,
          type: result.isBroken ? 'damage' : 'heal'
        },
      });
      window.dispatchEvent(ev);
    }

    if (result.success && result.newState) {
      chunkBackgroundCache.invalidate();
      invalidateChunkCanvasCache(gameState.currentChunkX, gameState.currentChunkY);
      setGameState(result.newState);
      executeEnemiesTurn(gameState.playerX, gameState.playerY);
    }

    return true;
  }, [setGameState, addLogMessage, executeEnemiesTurn]);

  /**
   * Opening doors in corridors/buildings.
   */
  const handleOpenDoor = useCallback((targetX: number, targetY: number, gameState: GameState) => {
    playSound('door_open', { x: targetX, y: targetY, playerX: gameState.playerX, playerY: gameState.playerY });
    const nextMap = gameState.map.map((row, y) =>
      row.map((cell, x) => (x === targetX && y === targetY ? TileType.Floor : cell))
    );
    chunkBackgroundCache.invalidate();
    invalidateChunkCanvasCache(gameState.currentChunkX, gameState.currentChunkY);
    setGameState((prev) => ({ ...prev, map: nextMap }));
    addLogMessage('🚪 You opened a heavy building door with a creak and latch release.', 'system');
    executeEnemiesTurn(gameState.playerX, gameState.playerY);
  }, [setGameState, addLogMessage, executeEnemiesTurn]);

  return {
    handleOverworldStairsTransition,
    handleResourceHarvest,
    handleOpenDoor,
  };
}
