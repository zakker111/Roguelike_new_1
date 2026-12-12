/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense } from 'react';
import {
  GameState,
  NPC,
  EquipmentItem,
  GlyphScribingResult,
  CaravanEncounter,
  OverworldChunk,
  AppTabSetter,
  SoundCallback,
  LogCallback,
  UnlawfulGuardTarget,
} from '../../types';
import type { PoiType } from '../PoiInteractionOverlay';
import type { SanctumRelic } from '../../utils/relics';
import type { PoiChoiceEffects, DrunkNpcEffects } from '../../hooks/poi/types';
import { generateCaravanSkirmishMap } from '../../world/caravanSkirmishGen';
import { ChunkBackgroundCache } from '../../canvas/chunkBackgroundCache';
import { performanceMonitor } from '../../utils/performanceMonitor';
import type { OutpostQuartermasterState } from '../../types/worldEvents';

// Lazy-loaded Modals and Overlays
const HelpOverlay = lazy(() => import('../HelpOverlay'));
const GodPanelOverlay = lazy(() => import('../GodPanelOverlay'));
const GmPanelOverlay = lazy(() => import('../GmPanelOverlay'));
const SleepOverlay = lazy(() => import('../SleepOverlay'));
const BestiaryOverlay = lazy(() => import('../BestiaryOverlay'));
const FishingMiniGame = lazy(() => import('../FishingMiniGame'));
const LockpickingMiniGame = lazy(() => import('../LockpickingMiniGame'));
const ScriptoriumMiniGame = lazy(() => import('../ScriptoriumMiniGame'));
const PoiInteractionOverlay = lazy(() => import('../PoiInteractionOverlay'));
const DrunkInteractionOverlay = lazy(() => import('../DrunkInteractionOverlay'));
const TravelerInteractionOverlay = lazy(() => import('../TravelerInteractionOverlay'));
const DialogueModal = lazy(() => import('./DialogueModal'));
const SanctumRelicsDraftOverlay = lazy(() => import('../SanctumRelicsDraftOverlay'));
const RecallScrollOverlay = lazy(() => import('../RecallScrollOverlay'));
const FollowerInspectOverlay = lazy(() => import('../FollowerInspectOverlay'));
const QuestBoardOverlay = lazy(() => import('../QuestBoardOverlay'));
const UnlawfulAssaultModal = lazy(() => import('./UnlawfulAssaultModal'));
const WorldThreatModal = lazy(() => import('./WorldThreatModal'));
const WorldMapModal = lazy(() => import('../worldmap/WorldMapModal').then((m) => ({ default: m.WorldMapModal })));
const PerformanceHud = lazy(() => import('../PerformanceHud').then((m) => ({ default: m.PerformanceHud })));
const CaravanActiveOverlay = lazy(() => import('./CaravanActiveOverlay'));
const AudioSettingsModal = lazy(() => import('../AudioSettingsModal'));
const OutpostQuartermasterModal = lazy(() =>
  import('../outpost/OutpostQuartermasterModal').then((m) => ({ default: m.OutpostQuartermasterModal }))
);

export interface AppModalRouterProps {
  // UI Visibilities
  isQuartermasterOpen?: boolean;
  setIsQuartermasterOpen?: (val: boolean) => void;
  activeQuartermaster?: OutpostQuartermasterState | null;
  setActiveQuartermaster?: (val: OutpostQuartermasterState | null) => void;
  playSound?: SoundCallback;
  isPerfHudOpen?: boolean;
  setIsPerfHudOpen?: (val: boolean) => void;
  isHelpOpen: boolean;
  setIsHelpOpen: (val: boolean) => void;
  isWorldThreatOpen?: boolean;
  setIsWorldThreatOpen?: (val: boolean) => void;
  isWorldMapOpen?: boolean;
  setIsWorldMapOpen?: (val: boolean) => void;
  isGodPanelOpen: boolean;
  setIsGodPanelOpen: (val: boolean) => void;
  isGmPanelOpen: boolean;
  setIsGmPanelOpen: (val: boolean) => void;
  isSleepOpen: boolean;
  setIsSleepOpen: (val: boolean) => void;
  isBestiaryOpen: boolean;
  setIsBestiaryOpen: (val: boolean) => void;
  isFishingOpen: boolean;
  setIsFishingOpen: (val: boolean) => void;
  isLockpickingOpen: boolean;
  setIsLockpickingOpen: (val: boolean) => void;
  isScriptoriumOpen?: boolean;
  setIsScriptoriumOpen?: (val: boolean) => void;
  activeScriptoriumScrollTemplateId?: string | null;
  setActiveScriptoriumScrollTemplateId?: (val: string | null) => void;
  activeLockpickingChestIndex: number | null;
  setActiveLockpickingChestIndex: (val: number | null) => void;
  activePoi: PoiType | null;
  setActivePoi: (val: PoiType | null) => void;
  activeDrunkNpc: NPC | null;
  setActiveDrunkNpc: (val: NPC | null) => void;
  activeTravelerNpc: NPC | null;
  setActiveTravelerNpc: (val: NPC | null) => void;
  activeDialogueNpc?: NPC | null;
  setActiveDialogueNpc?: (val: NPC | null) => void;
  onOpenNpcTrade?: (npcId: string) => void;
  unlawfulGuardTarget: UnlawfulGuardTarget | null;
  setUnlawfulGuardTarget: (val: UnlawfulGuardTarget | null) => void;
  activeRelicDraft: SanctumRelic[] | null;
  setActiveRelicDraft: (val: SanctumRelic[] | null) => void;
  activeRecallScroll: EquipmentItem | null;
  setActiveRecallScroll: (val: EquipmentItem | null) => void;
  isAutoplayActive: boolean;
  setIsAutoplayActive: (val: boolean) => void;
  isAudioSettingsOpen?: boolean;
  setIsAudioSettingsOpen?: (val: boolean) => void;

  // Game State
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;

  // Action Callbacks
  addLogMessage: LogCallback;
  handleRegenerateCurrentLocation: () => void;
  handleConfirmSleep: (hours: number, hpHealed?: number, mpHealed?: number) => void;
  handleCatchFish: (fishType: string, fishId?: string) => void;
  handleFailFish: () => void;
  handleOpenChest: (index: number, isPerfect: boolean) => void;
  handleConsumeLockpick: () => void;
  handlePoiChoiceSelected: (poiId: string, choiceId: string, effects: PoiChoiceEffects) => void;
  handleDrunkNpcEffects: (effects: DrunkNpcEffects) => void;
  handleTravelerTrade: () => void;
  handleTravelerAttack: (witnessed?: boolean) => void;
  handleAcceptQuest: (questId: string) => void;
  handleTurnInQuest: (questId: string) => void;
  handleConfirmUnlawfulAttack: () => void;
  handleRecallTeleport: (destX: number, destY: number, destName: string) => void;
  onAttuneWaystone?: (poiId: string) => void;
  onWaystoneFastTravel?: (targetChunkX: number, targetChunkY: number, targetX: number, targetY: number, targetName: string) => void;
  onChallengeGuardian?: (poi: PoiType) => void;
  handleResolveCaravanEncounterOption?: (choiceId: string) => void;
  handleAdvanceCaravanTravel?: () => void;
  handleCompleteCaravanTravel?: () => void;
  handleScriptoriumSuccess?: (result: GlyphScribingResult) => void;
  handleScriptoriumFailure?: () => void;
  onTriggerScriptorium?: (scrollTemplateId?: string) => void;
  setActiveTab?: AppTabSetter;
}

/**
 * AppModalRouter: Top-level unified modal and overlay orchestrator.
 * Renders all active minigames, dialogues, and system sheets cleanly outside App.tsx.
 */
export const AppModalRouter: React.FC<AppModalRouterProps> = React.memo((props) => {
  const {
    isQuartermasterOpen,
    setIsQuartermasterOpen,
    activeQuartermaster,
    playSound,
    isPerfHudOpen,
    setIsPerfHudOpen,
    isHelpOpen,
    setIsHelpOpen,
    isWorldThreatOpen,
    setIsWorldThreatOpen,
    isWorldMapOpen,
    setIsWorldMapOpen,
    isGodPanelOpen,
    setIsGodPanelOpen,
    isGmPanelOpen,
    setIsGmPanelOpen,
    isSleepOpen,
    setIsSleepOpen,
    isBestiaryOpen,
    setIsBestiaryOpen,
    isFishingOpen,
    setIsFishingOpen,
    isLockpickingOpen,
    setIsLockpickingOpen,
    isScriptoriumOpen = false,
    setIsScriptoriumOpen,
    activeScriptoriumScrollTemplateId = null,
    setActiveScriptoriumScrollTemplateId,
    activeLockpickingChestIndex,
    setActiveLockpickingChestIndex,
    activePoi,
    setActivePoi,
    activeDrunkNpc,
    setActiveDrunkNpc,
    activeTravelerNpc,
    setActiveTravelerNpc,
    activeDialogueNpc,
    setActiveDialogueNpc,
    onOpenNpcTrade,
    unlawfulGuardTarget,
    setUnlawfulGuardTarget,
    activeRelicDraft,
    setActiveRelicDraft,
    activeRecallScroll,
    setActiveRecallScroll,
    isAutoplayActive,
    setIsAutoplayActive,
    isAudioSettingsOpen = false,
    setIsAudioSettingsOpen,
    gameState,
    setGameState,
    addLogMessage,
    handleRegenerateCurrentLocation,
    handleConfirmSleep,
    handleCatchFish,
    handleFailFish,
    handleOpenChest,
    handleConsumeLockpick,
    handlePoiChoiceSelected,
    handleDrunkNpcEffects,
    handleTravelerTrade,
    handleTravelerAttack,
    handleAcceptQuest,
    handleTurnInQuest,
    handleConfirmUnlawfulAttack,
    handleRecallTeleport,
    onAttuneWaystone,
    onWaystoneFastTravel,
    onChallengeGuardian,
    handleResolveCaravanEncounterOption,
    handleAdvanceCaravanTravel,
    handleCompleteCaravanTravel,
    handleScriptoriumSuccess,
    handleScriptoriumFailure,
    setActiveTab,
  } = props;

  const handleDeployTacticalBattle = (encounter: CaravanEncounter) => {
    setActiveTab?.('dungeon');
    const skirmish = generateCaravanSkirmishMap(gameState, encounter);
    ChunkBackgroundCache.getInstance().invalidate();
    setGameState((prev) => ({
      ...prev,
      activeTradeNpcId: null,
      map: skirmish.map,
      levelWidth: skirmish.map[0]?.length || 24,
      levelHeight: skirmish.map.length || 18,
      discovered: skirmish.discovered,
      visible: skirmish.visible,
      enemies: skirmish.enemies,
      dungeonProps: skirmish.props,
      corpses: [],
      bloodSplatters: [],
      lootPiles: [],
      playerX: skirmish.playerX,
      playerY: skirmish.playerY,
      caravanTravel: prev.caravanTravel ? {
        ...prev.caravanTravel,
        wagonX: skirmish.wagonX,
        wagonY: skirmish.wagonY,
        isTacticalCombat: true,
        savedOverworldState: {
          map: prev.map,
          levelWidth: prev.levelWidth,
          levelHeight: prev.levelHeight,
          discovered: prev.discovered,
          visible: prev.visible,
          enemies: prev.enemies,
          dungeonProps: prev.dungeonProps || [],
          corpses: prev.corpses || [],
          bloodSplatters: prev.bloodSplatters || [],
          lootPiles: prev.lootPiles || [],
          playerX: prev.playerX,
          playerY: prev.playerY,
          currentChunkX: prev.currentChunkX,
          currentChunkY: prev.currentChunkY,
        },
        currentEncounter: {
          ...encounter,
          isTacticalCombat: true,
          resolved: false,
        },
      } : null,
    }));
  };

  return (
    <Suspense fallback={null}>
      {/* 1. Help & Instructions Overlay */}
      {isHelpOpen && (
        <HelpOverlay onClose={() => setIsHelpOpen(false)} />
      )}

      {/* 2. Recall Scroll Fast Teleport */}
      {activeRecallScroll && (
        <RecallScrollOverlay
          isOpen={true}
          gameState={gameState}
          onClose={() => setActiveRecallScroll(null)}
          onTeleport={handleRecallTeleport}
        />
      )}

      {/* 3. Follower Details & Inspection */}
      {gameState.activeFollowerIdForInspect && (
        <FollowerInspectOverlay
          gameState={gameState}
          setGameState={setGameState}
          followerId={gameState.activeFollowerIdForInspect}
          onClose={() => setGameState((prev) => ({ ...prev, activeFollowerIdForInspect: null }))}
        />
      )}

      {/* 4. Sunder Guild Quest Board */}
      {gameState.activeQuestBoardOpen && (
        <QuestBoardOverlay
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setGameState((prev) => ({ ...prev, activeQuestBoardOpen: false }))}
          onAcceptQuest={handleAcceptQuest}
          onTurnInQuest={handleTurnInQuest}
        />
      )}

      {/* 5. Sovereign Developer / God Mode Console */}
      {isGodPanelOpen && (
        <GodPanelOverlay
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setIsGodPanelOpen(false)}
          onRegenerateCurrentLocation={handleRegenerateCurrentLocation}
          onTriggerLockpicking={() => {
            setActiveLockpickingChestIndex(-1);
            setIsLockpickingOpen(true);
          }}
          onTriggerFishing={() => {
            setIsFishingOpen(true);
          }}
          onTriggerScriptorium={(scrollTemplateId) => {
            if (setActiveScriptoriumScrollTemplateId) {
              setActiveScriptoriumScrollTemplateId(scrollTemplateId || 'scroll_fireball');
            }
            if (setIsScriptoriumOpen) {
              setIsScriptoriumOpen(true);
            }
          }}
          onTriggerDrunkGame={() => {
            setActiveDrunkNpc({
              id: 'npc_drunk_seppo_sandbox',
              name: 'Drunk Seppo (Sandbox)',
              role: 'drunk_villager',
              char: 'S',
              color: '#f59e0b',
              x: gameState.playerX,
              y: gameState.playerY,
              homeX: gameState.playerX,
              homeY: gameState.playerY,
              workX: gameState.playerX,
              workY: gameState.playerY,
              scheduleState: 'leisure',
              dialogue: [
                'Hic! Welcome to the Sovereign Tavern Sandbox! Wanna bet on a coin flip?',
                'Hic! Let me buy you a drink! Or you buy me one!',
                'Two gold coins walk into an Abyss dungeon... hic!'
              ]
            });
          }}
          isAutoplayActive={isAutoplayActive}
          setIsAutoplayActive={setIsAutoplayActive}
          isPerfHudOpen={isPerfHudOpen}
          setIsPerfHudOpen={setIsPerfHudOpen}
          addLogMessage={addLogMessage}
        />
      )}

      {/* 6. Game Master Narrative Panel */}
      {isGmPanelOpen && (
        <GmPanelOverlay
          gameState={gameState}
          setGameState={setGameState}
          addLogMessage={addLogMessage}
          onClose={() => setIsGmPanelOpen(false)}
        />
      )}

      {/* 7. Wilderness Campsite Sleep & Rest */}
      {isSleepOpen && (
        <SleepOverlay
          playerStats={gameState.playerStats}
          currentGameTime={gameState.gameTime}
          gameState={gameState}
          onClose={() => setIsSleepOpen(false)}
          onConfirmSleep={handleConfirmSleep}
        />
      )}

      {/* 8. Bestiary & Monster Lore */}
      {isBestiaryOpen && (
        <BestiaryOverlay
          defeatedEnemiesCount={gameState.defeatedEnemiesCount || {}}
          onClose={() => setIsBestiaryOpen(false)}
        />
      )}

      {/* 9. Fishing Mini-Game */}
      {isFishingOpen && (
        <FishingMiniGame
          onClose={() => setIsFishingOpen(false)}
          onCatch={handleCatchFish}
          onFail={handleFailFish}
        />
      )}

      {/* 10. Lockpicking Mini-Game */}
      {isLockpickingOpen && (
        <LockpickingMiniGame
          onClose={() => {
            setIsLockpickingOpen(false);
            setActiveLockpickingChestIndex(null);
            addLogMessage('🔒 You stepped away from the locked chest.', 'info');
          }}
          onSuccess={(isPerfect) => {
            setIsLockpickingOpen(false);
            const chestIdx = activeLockpickingChestIndex ?? -1;
            if (chestIdx === -1) {
              addLogMessage(`🎁 Sovereign Chest Opened Successfully!${isPerfect ? ' (⭐ Perfect Lockpicking Bonus +40 XP Applied)' : ''}`, 'loot');
            } else {
              handleOpenChest(chestIdx, isPerfect);
            }
            setActiveLockpickingChestIndex(null);
          }}
          lockpickCount={(activeLockpickingChestIndex === -1 || activeLockpickingChestIndex === null) ? 99 : (gameState.inventoryMaterials['mat_lockpick'] || 0)}
          onConsumeLockpick={() => {
            if (activeLockpickingChestIndex !== -1 && activeLockpickingChestIndex !== null) {
              handleConsumeLockpick();
            }
          }}
          skeletonKeyCount={(activeLockpickingChestIndex === -1 || activeLockpickingChestIndex === null) ? 2 : (gameState.inventoryMaterials['mat_skeleton_key'] || 0)}
          onUseSkeletonKey={() => {
            setIsLockpickingOpen(false);
            const chestIdx = activeLockpickingChestIndex ?? -1;
            if (chestIdx !== -1) {
              setGameState((prev) => {
                const nextMats = { ...prev.inventoryMaterials };
                nextMats['mat_skeleton_key'] = Math.max(0, (nextMats['mat_skeleton_key'] || 0) - 1);
                return {
                  ...prev,
                  inventoryMaterials: nextMats,
                };
              });
              addLogMessage('💀 Grim Skeleton Key inserted! The heavy lock dissolves instantly with a ghastly click!', 'loot');
              handleOpenChest(chestIdx, false);
            } else {
              addLogMessage('💀 Master Skeleton Key unlocked the Sovereign Testing Vault instantly!', 'loot');
            }
            setActiveLockpickingChestIndex(null);
          }}
          chestName={
            activeLockpickingChestIndex === -1 || activeLockpickingChestIndex === null
              ? 'Sovereign Testing Vault'
              : gameState.chests[activeLockpickingChestIndex]?.id?.includes('camp_chest')
              ? 'Hostile Outlaw Camp Cache'
              : gameState.chests[activeLockpickingChestIndex]?.id?.includes('ruined_chest')
              ? 'Ancient Ruins Treasure Vault'
              : gameState.chests[activeLockpickingChestIndex]?.id?.includes('oasis_chest')
              ? 'Gilded Sarcophagus'
              : gameState.chests[activeLockpickingChestIndex]?.id?.startsWith('chest_')
              ? `Abyss Floor ${gameState.playerStats.depth} Dungeon Vault`
              : 'Locked Treasure Chest'
          }
        />
      )}

      {/* 11. Scriptorium Arcane Scribing Mini-Game */}
      {isScriptoriumOpen && (
        <ScriptoriumMiniGame
          targetScrollTemplateId={activeScriptoriumScrollTemplateId || undefined}
          onClose={() => {
            if (setIsScriptoriumOpen) setIsScriptoriumOpen(false);
            if (setActiveScriptoriumScrollTemplateId) setActiveScriptoriumScrollTemplateId(null);
            addLogMessage('📜 You set aside the arcane parchment and quill.', 'info');
          }}
          onSuccess={(result) => {
            if (handleScriptoriumSuccess) {
              handleScriptoriumSuccess(result);
            }
            if (setIsScriptoriumOpen) setIsScriptoriumOpen(false);
            if (setActiveScriptoriumScrollTemplateId) setActiveScriptoriumScrollTemplateId(null);
          }}
          onFail={() => {
            if (handleScriptoriumFailure) {
              handleScriptoriumFailure();
            } else {
              addLogMessage('💥 The glyph destabilized and fizzled into ethereal smoke.', 'danger');
            }
            if (setIsScriptoriumOpen) setIsScriptoriumOpen(false);
            if (setActiveScriptoriumScrollTemplateId) setActiveScriptoriumScrollTemplateId(null);
          }}
        />
      )}

      {/* 12. Point of Interest (POI) & Shrines Interaction */}
      {activePoi && (
        <PoiInteractionOverlay
          poi={activePoi}
          playerStats={gameState.playerStats}
          townReputation={gameState.townReputation ?? 100}
          inventoryMaterials={gameState.inventoryMaterials}
          inventoryCatalysts={gameState.inventoryCatalysts}
          attunedWaystones={gameState.attunedWaystones || []}
          allKnownWaystones={(() => {
            const list: PoiType[] = [];
            Object.values(gameState.overworldChunks || {}).forEach((chunk: OverworldChunk) => {
              if (chunk.pois) list.push(...(chunk.pois as PoiType[]));
            });
            return list;
          })()}
          onClose={() => setActivePoi(null)}
          onSelectOption={handlePoiChoiceSelected}
          onAttuneWaystone={onAttuneWaystone}
          onFastTravel={onWaystoneFastTravel}
          onChallengeGuardian={onChallengeGuardian}
        />
      )}

      {/* 13. Drunk NPC Interaction */}
      {activeDrunkNpc && (
        <DrunkInteractionOverlay
          npc={activeDrunkNpc}
          playerStats={gameState.playerStats}
          onClose={() => setActiveDrunkNpc(null)}
          onApplyEffects={handleDrunkNpcEffects}
        />
      )}

      {/* 14. Traveling Merchant Interaction */}
      {activeTravelerNpc && (
        <TravelerInteractionOverlay
          npc={activeTravelerNpc}
          playerStats={gameState.playerStats}
          visibleTiles={gameState.visible}
          otherNpcs={gameState.npcs}
          onClose={() => setActiveTravelerNpc(null)}
          onTrade={handleTravelerTrade}
          onAttack={handleTravelerAttack}
          gameStateQuests={gameState.quests}
          inventoryMaterials={gameState.inventoryMaterials}
          onAcceptQuest={handleAcceptQuest}
          onTurnInQuest={handleTurnInQuest}
        />
      )}

      {/* 15. NPC Dialogue & Gossip */}
      {activeDialogueNpc && (
        <DialogueModal
          npc={activeDialogueNpc}
          playerStats={gameState.playerStats}
          townReputation={gameState.townReputation ?? 100}
          quests={gameState.quests}
          inventoryMaterials={gameState.inventoryMaterials}
          weather={gameState.weather}
          gameTime={gameState.gameTime}
          biome={gameState.biome}
          season={gameState.season}
          onClose={() => setActiveDialogueNpc?.(null)}
          onBuyTavernDrink={() => {
            if (setGameState && addLogMessage) {
              setGameState((prev) => {
                if (prev.playerStats.gold < 5) return prev;
                return {
                  ...prev,
                  playerStats: {
                    ...prev.playerStats,
                    gold: prev.playerStats.gold - 5,
                    hp: Math.min(prev.playerStats.maxHp, prev.playerStats.hp + 15),
                    mp: Math.min(prev.playerStats.maxMp, prev.playerStats.mp + 15),
                  },
                };
              });
              addLogMessage('🍻 Shared a tavern toast! Restored +15 HP & +15 MP (-5 Gold)', 'loot');
            }
          }}
          onOpenTrade={() => {
            if (onOpenNpcTrade && activeDialogueNpc) {
              onOpenNpcTrade(activeDialogueNpc.id);
            }
          }}
          addLogMessage={addLogMessage}
        />
      )}

      {/* 16. Unlawful Assault Warning */}
      <UnlawfulAssaultModal
        unlawfulGuardTarget={unlawfulGuardTarget}
        onCancel={() => setUnlawfulGuardTarget(null)}
        onConfirm={handleConfirmUnlawfulAttack}
      />

      {/* 17. World Threat & Chaos Ascension */}
      {isWorldThreatOpen && setIsWorldThreatOpen && (
        <WorldThreatModal
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setIsWorldThreatOpen(false)}
          addLogMessage={addLogMessage}
        />
      )}

      {/* 18. Cartography World Map */}
      {isWorldMapOpen && setIsWorldMapOpen && (
        <WorldMapModal
          isOpen={isWorldMapOpen}
          onClose={() => setIsWorldMapOpen(false)}
          gameState={gameState}
          onFastTravelToChunk={(targetChunkX, targetChunkY, name) => {
            if (onWaystoneFastTravel) {
              onWaystoneFastTravel(targetChunkX, targetChunkY, 15, 10, name || 'Leyline Waystone');
            }
          }}
          onAddPin={(pin) => {
            setGameState((prev) => ({
              ...prev,
              customMapPins: [...(prev.customMapPins || []), pin],
            }));
            addLogMessage(`📍 [CARTOGRAPHY]: Placed map marker "${pin.label}" at chunk [${pin.chunkX}, ${pin.chunkY}]`, 'info');
          }}
          onUpdatePin={(pin) => {
            setGameState((prev) => ({
              ...prev,
              customMapPins: (prev.customMapPins || []).map((p) => (p.id === pin.id ? pin : p)),
            }));
            addLogMessage(`✏️ [CARTOGRAPHY]: Updated map marker "${pin.label}"`, 'info');
          }}
          onDeletePin={(pinId) => {
            setGameState((prev) => ({
              ...prev,
              customMapPins: (prev.customMapPins || []).filter((p) => p.id !== pinId),
            }));
            addLogMessage('🗑️ [CARTOGRAPHY]: Removed map marker', 'info');
          }}
        />
      )}

      {/* 19. Sanctum Relics 3-Card Draft */}
      {activeRelicDraft && (
        <SanctumRelicsDraftOverlay
          draft={activeRelicDraft}
          onClose={() => setActiveRelicDraft(null)}
          onSelectRelic={(relic) => {
            setGameState((prev) => {
              const stats = { ...prev.playerStats };
              const relicsList = [...(stats.relics || [])];
              if (!relicsList.includes(relic.id)) {
                relicsList.push(relic.id);
              }
              return {
                ...prev,
                playerStats: {
                  ...stats,
                  relics: relicsList,
                },
              };
            });
            addLogMessage(`🌟 Fused Sanctum Relic: Claimed the ${relic.name}!`, 'craft');
            setActiveRelicDraft(null);
          }}
        />
      )}

      {/* 20. Real-Time Performance HUD */}
      {(isPerfHudOpen ?? performanceMonitor.isHudOpen()) && (
        <PerformanceHud
          gameState={gameState}
          onClose={() => {
            if (setIsPerfHudOpen) {
              setIsPerfHudOpen(false);
            }
            performanceMonitor.setHudOpen(false);
          }}
        />
      )}

      {/* 21. Caravan Travel Active Journey Overlay */}
      <CaravanActiveOverlay
        gameState={gameState}
        setGameState={setGameState}
        handleResolveCaravanEncounterOption={handleResolveCaravanEncounterOption}
        handleAdvanceCaravanTravel={handleAdvanceCaravanTravel}
        handleCompleteCaravanTravel={handleCompleteCaravanTravel}
        handleDeployTacticalBattle={handleDeployTacticalBattle}
      />

      {/* 22. Procedural Audio & Soundscape Controls Modal */}
      {setIsAudioSettingsOpen && (
        <AudioSettingsModal
          isOpen={isAudioSettingsOpen}
          onClose={() => setIsAudioSettingsOpen(false)}
        />
      )}

      {/* 23. Contested Frontier Outpost Quartermaster Modal */}
      {isQuartermasterOpen && activeQuartermaster && (
        <OutpostQuartermasterModal
          isOpen={isQuartermasterOpen}
          onClose={() => setIsQuartermasterOpen?.(false)}
          quartermaster={activeQuartermaster}
          gameState={gameState}
          setGameState={setGameState}
          addLogMessage={addLogMessage}
          playSound={playSound}
        />
      )}
    </Suspense>
  );
});

export default AppModalRouter;
