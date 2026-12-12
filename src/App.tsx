/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { GameState, GameLogMessage, AppTab, AppTabSetter } from './types';
import { spawnFollowersOnLevelLoadByReset, generateDungeonProps } from './utils/dungeon';
import { playSound, getAudioSettings, toggleAudioMute } from './utils/audio';
import { formatGameTime } from './utils/overworld';
import { getEffectiveStats } from './utils/scars';
import gameConfig from './data/gameConfig.json';

import { useAmbientAudio } from './hooks/useAmbientAudio';
const AppModalRouter = React.lazy(() =>
  import('./components/modals/AppModalRouter').then((m) => ({ default: m.AppModalRouter }))
);
import { initCustomRegistries } from './utils/customRegistryInit';
import { regenerateCurrentLocation } from './utils/locationRegenerator';
import { useEquipmentHandlers } from './hooks/useEquipmentHandlers';
import { useSpellcasting } from './hooks/useSpellcasting';
import { useWorldInteraction } from './hooks/useWorldInteraction';
import { useCraftingEngine } from './hooks/useCraftingEngine';
import { useAppHotkeys } from './hooks/useAppHotkeys';
import { useWorldEventHandlers } from './hooks/useWorldEventHandlers';
import { useSaveLoad, getSavedGameSummary, SavedGameSummary, DEFAULT_SAVE_KEY } from './hooks/useSaveLoad';
import { usePlayerMovement } from './hooks/usePlayerMovement';
import { useNpcInteraction } from './hooks/useNpcInteraction';
import { usePoiAndWilderness } from './hooks/usePoiAndWilderness';
import { usePlayerAttack } from './hooks/usePlayerAttack';
import { useEnemyAI } from './hooks/useEnemyAI';
import { useOverworldEvents } from './hooks/useOverworldEvents';
import { useTradeEconomy } from './hooks/useTradeEconomy';
import { useQuestsAndGuild } from './hooks/useQuestsAndGuild';
import { useCaravanTravel } from './hooks/useCaravanTravel';
import { useTownServices } from './hooks/useTownServices';
import { StartScreen } from './components/screens/StartScreen';
const GameOverScreen = React.lazy(() =>
  import('./components/screens/GameOverScreen').then((m) => ({ default: m.GameOverScreen }))
);
const VictoryScreen = React.lazy(() =>
  import('./components/screens/VictoryScreen').then((m) => ({ default: m.VictoryScreen }))
);
const GameMainViewport = React.lazy(() =>
  import('./components/views/GameMainViewport').then((m) => ({ default: m.GameMainViewport }))
);
import { AppHeaderBar } from './components/AppHeaderBar';
import MainAppLayout from './components/MainAppLayout';
import { initStorytellerEventListeners } from './utils/storyteller';
import { appendBoundedLogs } from './utils/logBuffer';
import {
  LEVEL_WIDTH,
  LEVEL_HEIGHT,
  hasEquippedTrait,
  isLunarBlessingActive
} from './utils/gameUtils';
import {
  useShopAndTradeHandlers,
  useQuestAndGuildHandlers,
  useShrineAndChestHandlers,
  useConsumablesAndCatalysts,
  useGKeyInteraction,
  useAppModalState,
  useAppTurnCoordinator,
  useScriptoriumHandlers,
} from './hooks/app';
import { createNewGameRun } from './utils/gameStateFactory';
import { exportAndDownloadGameLogs } from './utils/logExporter';
import { recordVisit } from './utils/analytics';
import { createOutpostQuartermaster } from './world/outposts';

// Initialize global registries for custom modifiable components
initCustomRegistries();

export default function App() {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isGameOver, setIsGameOver] = useState(false);
  const [isVictory, setIsVictory] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>('dungeon');

  // Play-tracking cookie: count this page visit + capture referrer/UTM attribution once per mount.
  const visitRecordedRef = useRef(false);
  useEffect(() => {
    if (visitRecordedRef.current) return;
    visitRecordedRef.current = true;
    recordVisit();
  }, []);
  const [bagSubTab, setBagSubTab] = useState<'allies' | 'gear' | 'food' | 'resources'>('allies');
  const [dungeonBagTab, setDungeonBagTab] = useState<'allies' | 'gear' | 'food' | 'mats'>('allies');
  const [shakeTrigger, setShakeTrigger] = useState(0);

  // Automatic mobile check & listener (preserves manual desktop/mobile toggle across resizes)
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [forceLayoutMode, setForceLayoutMode] = useState<'auto' | 'mobile' | 'desktop'>('desktop');
  const hasManualLayoutOverrideRef = useRef(false);

  const handleSetForceLayoutMode: React.Dispatch<React.SetStateAction<'auto' | 'mobile' | 'desktop'>> = React.useCallback(
    (valueOrUpdater) => {
      hasManualLayoutOverrideRef.current = true;
      setForceLayoutMode(valueOrUpdater);
    },
    []
  );

  useEffect(() => {
    const handleCheckMobile = () => {
      const userAgent = navigator.userAgent || navigator.vendor || (window as any).opera;
      const isMobileUA = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(userAgent);
      const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
      const isNarrow = window.innerWidth < 1024;
      const isMob = isMobileUA || (isTouch && isNarrow) || isNarrow;
      setIsMobileDevice(isMob);
      if (!hasManualLayoutOverrideRef.current) {
        setForceLayoutMode(isMob ? 'mobile' : 'desktop');
      }
    };

    handleCheckMobile();
    window.addEventListener('resize', handleCheckMobile);
    return () => window.removeEventListener('resize', handleCheckMobile);
  }, []);

  // Initialize reactive Storyteller Event Bus listeners
  useEffect(() => {
    const unsubscribeStoryteller = initStorytellerEventListeners();
    return () => unsubscribeStoryteller();
  }, []);

  const activeMobileView = forceLayoutMode === 'mobile' || (forceLayoutMode === 'auto' && isMobileDevice);

  // Overlay & modal states managed by modular sub-hook
  const modalState = useAppModalState();
  const {
    isAudioSettingsOpen, setIsAudioSettingsOpen,
    isHelpOpen, setIsHelpOpen,
    isWorldThreatOpen, setIsWorldThreatOpen,
    isWorldMapOpen, setIsWorldMapOpen,
    isGodPanelOpen, setIsGodPanelOpen,
    isGmPanelOpen, setIsGmPanelOpen,
    isSleepOpen, setIsSleepOpen,
    isPerfHudOpen, setIsPerfHudOpen,
    isBestiaryOpen, setIsBestiaryOpen,
    isFishingOpen, setIsFishingOpen,
    isLockpickingOpen, setIsLockpickingOpen,
    isScriptoriumOpen, setIsScriptoriumOpen,
    activeScriptoriumScrollTemplateId, setActiveScriptoriumScrollTemplateId,
    isWeatherControlOpen, setIsWeatherControlOpen,
    activeLockpickingChestIndex, setActiveLockpickingChestIndex,
    unlawfulGuardTarget, setUnlawfulGuardTarget,
    activePoi, setActivePoi,
    activeDrunkNpc, setActiveDrunkNpc,
    activeTravelerNpc, setActiveTravelerNpc,
    activeDialogueNpc, setActiveDialogueNpc,
    isAutoplayActive, setIsAutoplayActive,
    activeRelicDraft, setActiveRelicDraft,
    activeRecallScroll, setActiveRecallScroll,
    activeTargetedScroll, setActiveTargetedScroll,
    isQuartermasterOpen, setIsQuartermasterOpen,
    activeQuartermaster, setActiveQuartermaster,
  } = modalState;
  const [isMuted, setIsMuted] = useState(() => getAudioSettings().isAudioMuted);
  const [savedRunSummary, setSavedRunSummary] = useState<SavedGameSummary | null>(null);

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  const handleSetActiveTab: AppTabSetter = React.useCallback(
    (tabOrUpdater) => {
      const next = typeof tabOrUpdater === 'function'
        ? tabOrUpdater(activeTabRef.current)
        : tabOrUpdater;
      if (next === 'chaos') {
        setIsGmPanelOpen(true);
        return;
      }
      setActiveTab(next);
    },
    [setIsGmPanelOpen]
  );

  // Core App Game State
  const [gameState, setGameState] = useState<GameState>(() => createNewGameRun(12345));

  const gameStateRef = useRef<GameState>(gameState);
  const tabBarRef = useRef<HTMLDivElement>(null);

  const scrollTabBar = (direction: 'left' | 'right') => {
    if (tabBarRef.current) {
      const scrollAmount = 200;
      tabBarRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    if (gameState.caravanTravel?.isTacticalCombat && activeTab !== 'dungeon') {
      setActiveTab('dungeon');
    }
  }, [gameState.caravanTravel?.isTacticalCombat, activeTab]);

  // Hook for world background events, cat traits, and playthrough session snapshots
  const { allSessionLogsRef, allSessionStateSnapshotsRef, resetSession } = useWorldEventHandlers({
    gameState,
    setGameState,
    isPlaying,
    formatGameTime: (m) => {
      const res = formatGameTime(m);
      return `${res.timeStr} (${res.period})`;
    },
  });

  const handleRegenerateCurrentLocation = () => {
    setGameState((prev) => ({
      ...prev,
      ...regenerateCurrentLocation(prev),
    }));
  };

  // Initialize a fresh new application run
  const handleStartNewGame = () => {
    resetSession();
    playSound('loot');
    const freshState = createNewGameRun();
    setSavedRunSummary(null);
    setGameState(freshState);
    setIsGameOver(false);
    setIsVictory(false);
    setIsPlaying(true);
    setActiveTab('dungeon');
  };

  const handleDownloadLogs = () => {
    exportAndDownloadGameLogs({
      gameState,
      sessionLogs: allSessionLogsRef.current,
      sessionSnapshots: allSessionStateSnapshotsRef.current,
    });
  };

  // Command logs helper
  const addLogMessage = (text: string, type: GameLogMessage['type'] = 'info') => {
    setGameState((prev) => {
      const now = new Date();
      const timeStr = now.toTimeString().split(' ')[0];
      const newMsg: GameLogMessage = {
        id: `log_${Date.now()}_${Math.random()}`,
        text,
        type,
        timestamp: timeStr,
      };
      
      return {
        ...prev,
        logs: appendBoundedLogs(prev.logs, newMsg, 200),
      };
    });
  };

  const { executeEnemiesTurn } = useEnemyAI({
    gameStateRef,
    setGameState,
    addLogMessage,
    playSound,
    hasEquippedTrait,
  });

  // Shrines, lockpicking, and chest rewards custom hook
  const {
    handleInteractWithDungeonShrine,
    handleConsumeLockpick,
    handleOpenChest,
  } = useShrineAndChestHandlers({
    gameState,
    setGameState,
    playSound,
    addLogMessage,
    executeEnemiesTurn,
  });

  // Stair movement and floor transition custom hook
  const {
    climbStairsUpToOverworld,
    climbToPreviousDepth,
    advanceToNextDepth,
    descendToDungeonFirstFloor,
  } = usePlayerMovement({
    gameStateRef,
    setGameState,
    addLogMessage,
    playSound,
    executeEnemiesTurn: (px, py) => executeEnemiesTurn(px, py),
    setActiveTab: handleSetActiveTab,
    hasEquippedTrait,
    spawnFollowersOnLevelLoadByReset,
    generateDungeonProps,
  });

  const {
    handleOverworldStairsTransition,
    handleResourceHarvest,
    handleOpenDoor,
  } = useWorldInteraction({
    gameStateRef,
    setGameState,
    addLogMessage,
    executeEnemiesTurn: (px, py) => executeEnemiesTurn(px, py),
    setIsGameOver,
    setShakeTrigger,
  });

  const {
    handleCraftComplete,
    handlePlaceCampfire,
    handlePlaceAnvil,
    handlePlaceBedroll,
    handlePlaceFieldTent,
    handleCookMeat,
    handleCookPrimeMeat,
    handleRestCampfire,
    handleCookRecipe,
    handleBrewPotion,
    handleCookFish,
    handleCraftFishingPole,
    handleCraftLockpicks,
    handleCraftHatchet,
    handleCraftPickaxe,
    handleCraftRecallScroll,
    handleCatchFish,
    handleFailFish,
    handleRepairItem,
    handleRepairAll,
    handleMutateItem,
    handleUpgradeItem,
  } = useCraftingEngine({
    setGameState,
    addLogMessage,
    setActiveTab: handleSetActiveTab,
    gameState,
  });

  const {
    handleOpenNpcTrade,
    interactWithNpc,
    interactWithFollower,
  } = useNpcInteraction({
    gameState,
    setGameState,
    addLogMessage,
    playSound,
    setActiveTab: handleSetActiveTab,
    setActiveDialogueNpc,
    setActiveTravelerNpc,
    setActiveDrunkNpc,
    spawnFollowersOnLevelLoadByReset,
  });

  const {
    handleConfirmSleep,
    handleDrunkNpcEffects,
    handleTravelerAttack,
    handleTravelerTrade,
    handlePoiChoiceSelected,
    handleAttuneWaystone,
    handleWaystoneFastTravel,
    handleChallengeBiomeGuardian,
  } = usePoiAndWilderness({
    gameState,
    setGameState,
    addLogMessage,
    playSound,
    setActiveTab: handleSetActiveTab,
    activeTravelerNpc,
    setActiveTravelerNpc,
    activePoi,
    setActivePoi,
    setIsSleepOpen,
    setActiveRelicDraft,
    executeEnemiesTurn: (px, py) => executeEnemiesTurn(px, py),
    gameConfig,
  });

  // Spellcasting & Arcanum Engine Hook
  const {
    selectedSpellId,
    setSelectedSpellId,
    activeSpell,
    handleCraftSpellScroll,
    executeSpellScrollCast,
  } = useSpellcasting({
    setGameState,
    addLogMessage,
  });

  const {
    handleTriggerScriptorium,
    handleScriptoriumSuccess,
    handleScriptoriumFailure,
  } = useScriptoriumHandlers({
    gameState,
    setGameState,
    addLogMessage,
    playSound,
    activeScriptoriumScrollTemplateId,
    setActiveScriptoriumScrollTemplateId,
    setIsScriptoriumOpen,
  });

  const {
    performPlayerAttack,
    getCombatFlavorText,
  } = usePlayerAttack({
    gameState,
    setGameState,
    addLogMessage,
    playSound,
    selectedSpellId,
    interactWithFollower,
    setUnlawfulGuardTarget,
    setActiveRelicDraft,
    gameConfig,
  });

  // Turn Coordinator: step sequencing, player movement, enemy AI turns, brace defense, autoplay, and tile clicks
  const {
    makeMove,
    handleBraceDefense,
    handleTileClick,
    handleConfirmUnlawfulAttack,
  } = useAppTurnCoordinator({
    isPlaying,
    isGameOver,
    setIsGameOver,
    isVictory,
    gameState,
    gameStateRef,
    setGameState,
    playSound,
    addLogMessage,
    hasEquippedTrait,
    setShakeTrigger,
    setActiveTab: handleSetActiveTab,
    executeEnemiesTurn,
    handleOverworldStairsTransition,
    handleResourceHarvest,
    handleOpenDoor,
    descendToDungeonFirstFloor,
    advanceToNextDepth,
    interactWithNpc,
    performPlayerAttack,
    handleOpenChest,
    interactWithFollower,
    executeSpellScrollCast,
    modalState,
  });

  const handleOpenQuartermaster = React.useCallback(() => {
    if (!gameState.isOverworld) return;
    const chunkKey = `${gameState.currentChunkX},${gameState.currentChunkY}`;
    const chunk = gameState.overworldChunks[chunkKey];
    if (chunk?.watchtower) {
      let qm = chunk.watchtower.quartermaster;
      if (!qm) {
        const victor = (chunk.watchtower.controller as any) || 'vanguard';
        qm = createOutpostQuartermaster(chunk.chunkX, chunk.chunkY, victor, 1, 200);
        setGameState((prev) => {
          const nextChunks = { ...prev.overworldChunks };
          if (nextChunks[chunkKey]?.watchtower) {
            nextChunks[chunkKey] = {
              ...nextChunks[chunkKey],
              watchtower: {
                ...nextChunks[chunkKey].watchtower!,
                quartermaster: qm
              }
            };
          }
          return { ...prev, overworldChunks: nextChunks };
        });
      }
      setActiveQuartermaster(qm);
      setIsQuartermasterOpen(true);
      playSound('loot');
    }
  }, [
    gameState.isOverworld,
    gameState.currentChunkX,
    gameState.currentChunkY,
    gameState.overworldChunks,
    setActiveQuartermaster,
    setIsQuartermasterOpen
  ]);

  const { handleGKeyInteract } = useGKeyInteraction({
    gameState,
    setGameState,
    playSound,
    addLogMessage,
    descendToDungeonFirstFloor,
    advanceToNextDepth,
    climbStairsUpToOverworld,
    climbToPreviousDepth,
    handleOverworldStairsTransition,
    setActivePoi,
    setIsSleepOpen,
    interactWithNpc,
    handleInteractWithDungeonShrine,
    openQuartermaster: handleOpenQuartermaster,
  });

  // Global Hotkeys & Keyboard Controller Hook
  useAppHotkeys({
    gameStateRef,
    setGameState,
    isPlaying,
    isGameOver,
    isVictory,
    isLockpickingOpen,
    setIsLockpickingOpen,
    isFishingOpen,
    setIsFishingOpen,
    isScriptoriumOpen,
    setIsScriptoriumOpen,
    activeScriptoriumScrollTemplateId,
    setActiveScriptoriumScrollTemplateId,
    activeLockpickingChestIndex,
    setActiveLockpickingChestIndex,
    unlawfulGuardTarget,
    setUnlawfulGuardTarget,
    activePoi,
    setActivePoi,
    activeDrunkNpc,
    setActiveDrunkNpc,
    activeTravelerNpc,
    setActiveTravelerNpc,
    activeRelicDraft,
    setActiveRelicDraft,
    activeRecallScroll,
    setActiveRecallScroll,
    activeTargetedScroll,
    setActiveTargetedScroll,
    isHelpOpen,
    setIsHelpOpen,
    isPerfHudOpen,
    setIsPerfHudOpen,
    isGodPanelOpen,
    setIsGodPanelOpen,
    isGmPanelOpen,
    setIsGmPanelOpen,
    isBestiaryOpen,
    setIsBestiaryOpen,
    isWorldThreatOpen,
    setIsWorldThreatOpen,
    isAudioSettingsOpen,
    setIsAudioSettingsOpen,
    isSleepOpen,
    setIsSleepOpen,
    isWeatherControlOpen,
    setIsWeatherControlOpen,
    isWorldMapOpen,
    setIsWorldMapOpen,
    activeTab,
    setActiveTab: handleSetActiveTab,
    activeDialogueNpc,
    setActiveDialogueNpc,
    handleBraceDefense,
    climbStairsUpToOverworld,
    climbToPreviousDepth,
    advanceToNextDepth,
    descendToDungeonFirstFloor,
    handleOverworldStairsTransition,
    handleGKeyInteract,
    makeMove,
    addLogMessage,
  });

  // Persistent Save & Load engine hook (auto-save only runs during an active live run)
  const { saveGame, loadGame, exportSaveToFile } = useSaveLoad({
    gameStateRef,
    setGameState,
    addLogMessage,
    enabled: isPlaying && !isGameOver && !isVictory,
  });

  // Detect existing save on startup so StartScreen can offer "Continue Expedition"
  useEffect(() => {
    try {
      const summary = getSavedGameSummary(DEFAULT_SAVE_KEY);
      if (summary) {
        setSavedRunSummary(summary);
      }
    } catch (err) {
      console.warn('Save detection failed:', err);
    }
  }, []);

  const handleContinueSavedGame = () => {
    const loaded = loadGame(DEFAULT_SAVE_KEY);
    if (!loaded) {
      setSavedRunSummary(null);
      playSound('bump');
      return;
    }
    resetSession();
    playSound('loot');
    setIsGameOver(false);
    setIsVictory(false);
    setIsPlaying(true);
    setActiveTab('dungeon');
  };

  const handleSaveGameFromHeader = () => {
    const ok = saveGame(DEFAULT_SAVE_KEY);
    if (ok) {
      playSound('loot');
      setSavedRunSummary(getSavedGameSummary(DEFAULT_SAVE_KEY));
    } else {
      playSound('bump');
    }
    return ok;
  };

  const handleExportSaveFromHeader = () => {
    playSound('click');
    exportSaveToFile();
  };

  // Equipped Gear & Inventory Handlers Hook
  const {
    handleEquipItem,
    handleUnequipArmor,
    handleUnequipHelmet,
    handleUnequipGloves,
    handleUnequipBoots,
    handleUnequipShield,
    handleUnequipAmulet,
    handleUnequipWeapon,
    handleDiscardItem,
    handleDiscardMaterial,
    handleDiscardCatalyst,
  } = useEquipmentHandlers({
    gameState,
    setGameState,
    addLogMessage,
    setActiveTargetedScroll,
    setActiveTab: handleSetActiveTab,
    setActiveRecallScroll,
  });

  // Domain Partitioned Custom Hooks
  const { tickTimeOfDay, triggerWeatherChange } = useOverworldEvents({
    setGameState,
    addLog: addLogMessage,
  });

  const { buyItemFromMerchant, sellItemToMerchant } = useTradeEconomy({
    setGameState,
    addLog: addLogMessage,
    playSound,
  });

  const { acceptGuildQuest, claimQuestReward } = useQuestsAndGuild({
    setGameState,
    addLog: addLogMessage,
    playSound,
  });

  const {
    handleStartCaravanTravel,
    handleAdvanceCaravanTravel,
    handleResolveCaravanEncounterOption,
    handleCompleteCaravanTravel,
  } = useCaravanTravel({
    gameStateRef,
    setGameState,
    addLogMessage,
    playSound,
    setActiveTab: handleSetActiveTab,
  });

  const {
    handleUpgradeBlacksmith,
    handleUpgradeApothecary,
    handleBuyRumor,
    handleTavernRest,
    handleHireMercenary,
  } = useTownServices({
    setGameState,
    addLogMessage,
    playSound,
  });

  const {
    handleAcceptQuest,
    handleTurnInQuest,
  } = useQuestAndGuildHandlers({
    gameState,
    setGameState,
  });

  // Trade/Sellers callbacks hook
  const {
    handleBuyEquipment,
    handleBuyResource,
    handleBuyEnchantedGear,
    handleRecallTeleport,
    handleSellEquipment,
    handleSellResource,
  } = useShopAndTradeHandlers({
    gameState,
    setGameState,
    playSound,
    addLogMessage,
    activeRecallScroll,
    setActiveRecallScroll,
    levelWidth: LEVEL_WIDTH,
    levelHeight: LEVEL_HEIGHT,
  });


  // Consumables, Catalysts & Attributes hook
  const {
    handleShiftCatalyst,
    handleUnstableReactorSurge,
    handleEatMeat,
    handleAdjustAttribute,
  } = useConsumablesAndCatalysts({
    gameState,
    setGameState,
    playSound,
    addLogMessage,
    levelWidth: LEVEL_WIDTH,
    levelHeight: LEVEL_HEIGHT,
  });

  // Reset counters
  const handleClearLogs = () => {
    setGameState((prev) => ({ ...prev, logs: [] }));
  };

  // Dynamic computed stats based on durability / broken state
  const isRightHandBroken = gameState.currentWeapon !== null && gameState.currentWeapon.durability !== undefined && gameState.currentWeapon.durability <= 0;
  const rightHandDamage = gameState.currentWeapon !== null
    ? (isRightHandBroken ? 1 : (gameState.currentWeapon.damage ?? 0))
    : 4;

  const isLeftHandBroken = gameState.equippedShield !== null && gameState.equippedShield.durability !== undefined && gameState.equippedShield.durability <= 0;
  const leftHandDamage = gameState.equippedShield !== null
    ? (isLeftHandBroken ? 0 : (gameState.equippedShield.damage ?? 0))
    : 0;


  let brokenArmorDefReduction = 0;
  const armorSlotsKeysStr = ['equippedArmor', 'equippedHelmet', 'equippedGloves', 'equippedBoots', 'equippedShield', 'equippedAmulet'] as const;
  armorSlotsKeysStr.forEach(slot => {
    const item = gameState[slot];
    if (item && item.durability !== undefined && item.durability <= 0) {
      brokenArmorDefReduction += (item.defense || 0);
    }
  });
  let activeEffectsDefBonus = 0;
  if (gameState.playerStats.activeEffects) {
    gameState.playerStats.activeEffects.forEach(eff => {
      if (eff.statModifiers?.def) activeEffectsDefBonus += eff.statModifiers.def;
    });
  }
  const effectivePlayerDef = Math.max(0, getEffectiveStats(gameState.playerStats).def - brokenArmorDefReduction + activeEffectsDefBonus);
  const effectiveMaxHp = isLunarBlessingActive(gameState, 'waxing_gibbous') ? getEffectiveStats(gameState.playerStats).maxHp + 15 : getEffectiveStats(gameState.playerStats).maxHp;

  useAmbientAudio(gameState);

  return (
    <MainAppLayout
      header={(
        <AppHeaderBar
          isPlaying={isPlaying}
          activeMobileView={activeMobileView}
          gameState={gameState}
          formatGameTime={formatGameTime}
          climbStairsUpToOverworld={climbStairsUpToOverworld}
          climbToPreviousDepth={climbToPreviousDepth}
          forceLayoutMode={forceLayoutMode}
          setForceLayoutMode={handleSetForceLayoutMode}
          isMuted={isMuted}
          toggleAudioMute={toggleAudioMute}
          setIsMuted={setIsMuted}
          getAudioSettings={getAudioSettings}
          setIsAudioSettingsOpen={setIsAudioSettingsOpen}
          setIsHelpOpen={setIsHelpOpen}
          setIsWorldThreatOpen={setIsWorldThreatOpen}
          setIsWorldMapOpen={setIsWorldMapOpen}
          playSound={playSound}
          setActiveTab={handleSetActiveTab}
          setIsGodPanelOpen={setIsGodPanelOpen}
          setIsGmPanelOpen={setIsGmPanelOpen}
          setIsGameOver={setIsGameOver}
          onSaveGame={handleSaveGameFromHeader}
          onExportSave={handleExportSaveFromHeader}
        />
      )}
      overlays={(
        <React.Suspense fallback={null}>
          <AppModalRouter
            {...modalState}
            playSound={playSound}
            gameState={gameState}
            setGameState={setGameState}
            addLogMessage={addLogMessage}
            handleRegenerateCurrentLocation={handleRegenerateCurrentLocation}
            handleConfirmSleep={handleConfirmSleep}
            handleCatchFish={handleCatchFish}
            handleFailFish={handleFailFish}
            handleOpenChest={handleOpenChest}
            handleConsumeLockpick={handleConsumeLockpick}
            handlePoiChoiceSelected={handlePoiChoiceSelected}
            handleDrunkNpcEffects={handleDrunkNpcEffects}
            handleTravelerTrade={handleTravelerTrade}
            handleTravelerAttack={handleTravelerAttack}
            handleAcceptQuest={handleAcceptQuest}
            handleTurnInQuest={handleTurnInQuest}
            handleConfirmUnlawfulAttack={handleConfirmUnlawfulAttack}
            handleRecallTeleport={handleRecallTeleport}
            onAttuneWaystone={handleAttuneWaystone}
            onWaystoneFastTravel={handleWaystoneFastTravel}
            onChallengeGuardian={handleChallengeBiomeGuardian}
            handleResolveCaravanEncounterOption={handleResolveCaravanEncounterOption}
            handleAdvanceCaravanTravel={handleAdvanceCaravanTravel}
            handleCompleteCaravanTravel={handleCompleteCaravanTravel}
            handleScriptoriumSuccess={handleScriptoriumSuccess}
            handleScriptoriumFailure={handleScriptoriumFailure}
            onTriggerScriptorium={handleTriggerScriptorium}
            onOpenNpcTrade={handleOpenNpcTrade}
            setActiveTab={handleSetActiveTab}
          />
        </React.Suspense>
      )}
    >
      {!isPlaying ? (
        <StartScreen
          onStartNewGame={handleStartNewGame}
          savedRunSummary={savedRunSummary}
          onContinueSavedGame={handleContinueSavedGame}
        />
      ) : isGameOver ? (
        <React.Suspense fallback={null}>
          <GameOverScreen
            gameState={gameState}
            onDownloadLogs={handleDownloadLogs}
            onStartNewGame={handleStartNewGame}
          />
        </React.Suspense>
      ) : isVictory ? (
        <React.Suspense fallback={null}>
          <VictoryScreen
            gameState={gameState}
            onDownloadLogs={handleDownloadLogs}
            onStartNewGame={handleStartNewGame}
          />
        </React.Suspense>
      ) : (
        <React.Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center p-8 text-slate-400 text-xs font-mono uppercase tracking-wider">
              Loading dungeon viewport...
            </div>
          }
        >
          <GameMainViewport
            onOpenQuartermaster={handleOpenQuartermaster}
            activeMobileView={activeMobileView}
            activeTab={activeTab}
            setActiveTab={handleSetActiveTab}
            gameState={gameState}
            setGameState={setGameState}
            playSound={playSound}
            scrollTabBar={scrollTabBar}
            effectiveMaxHp={effectiveMaxHp}
            effectivePlayerDef={effectivePlayerDef}
            brokenArmorDefReduction={brokenArmorDefReduction}
            selectedSpellId={selectedSpellId}
            setSelectedSpellId={setSelectedSpellId}
            handleUnequipArmor={handleUnequipArmor}
            handleUnequipWeapon={handleUnequipWeapon}
            handleEquipItem={handleEquipItem}
            setActivePoi={setActivePoi}
            handleInteractWithDungeonShrine={handleInteractWithDungeonShrine}
            setIsFishingOpen={setIsFishingOpen}
            setIsWorldMapOpen={setIsWorldMapOpen}
            handleTileClick={handleTileClick}
            shakeTrigger={shakeTrigger}
            activeTargetedScroll={activeTargetedScroll}
            setActiveTargetedScroll={setActiveTargetedScroll}
            handleClearLogs={handleClearLogs}
            handleDownloadLogs={handleDownloadLogs}
            makeMove={makeMove}
            handleGKeyInteract={handleGKeyInteract}
            handleBraceDefense={handleBraceDefense}
            handleCraftComplete={handleCraftComplete}
            handlePlaceCampfire={handlePlaceCampfire}
            handlePlaceAnvil={handlePlaceAnvil}
            handlePlaceBedroll={handlePlaceBedroll}
            handlePlaceFieldTent={handlePlaceFieldTent}
            handleCookMeat={handleCookMeat}
            handleCookFish={handleCookFish}
            handleCookPrimeMeat={handleCookPrimeMeat}
            handleCraftFishingPole={handleCraftFishingPole}
            handleCraftLockpicks={handleCraftLockpicks}
            handleCraftHatchet={handleCraftHatchet}
            handleCraftPickaxe={handleCraftPickaxe}
            handleRestCampfire={handleRestCampfire}
            handleMutateItem={handleMutateItem}
            handleUpgradeItem={handleUpgradeItem}
            handleCraftRecallScroll={handleCraftRecallScroll}
            handleCraftSpellScroll={handleCraftSpellScroll}
            onTriggerScriptorium={handleTriggerScriptorium}
            handleCookRecipe={handleCookRecipe}
            handleBrewPotion={handleBrewPotion}
            handleUpgradeApothecary={handleUpgradeApothecary}
            handleEatMeat={handleEatMeat}
            handleDiscardItem={handleDiscardItem}
            handleDiscardMaterial={handleDiscardMaterial}
            handleDiscardCatalyst={handleDiscardCatalyst}
            handleShiftCatalyst={handleShiftCatalyst}
            handleUnstableReactorSurge={handleUnstableReactorSurge}
            handleUnequipHelmet={handleUnequipHelmet}
            handleUnequipBoots={handleUnequipBoots}
            handleUnequipShield={handleUnequipShield}
            handleUnequipGloves={handleUnequipGloves}
            handleUnequipAmulet={handleUnequipAmulet}
            handleAdjustAttribute={handleAdjustAttribute}
            handleStartCaravanTravel={handleStartCaravanTravel}
            handleRepairAll={handleRepairAll}
            handleRepairItem={handleRepairItem}
            handleUpgradeBlacksmith={handleUpgradeBlacksmith}
            handleBuyRumor={handleBuyRumor}
            handleTavernRest={handleTavernRest}
            handleHireMercenary={handleHireMercenary}
            handleBuyEnchantedGear={handleBuyEnchantedGear}
            handleBuyEquipment={handleBuyEquipment}
            handleBuyResource={handleBuyResource}
            handleSellEquipment={handleSellEquipment}
            handleSellResource={handleSellResource}
            addLogMessage={addLogMessage}
          />
        </React.Suspense>
      )}
    </MainAppLayout>
  );
}
