# Roguelike Engine Improvement Plan

## 🎯 Goal
Turn the existing `Roguelike_new_1` project into a reliable, modular, reusable roguelike engine capable of powering multiple genres (fantasy, sci-fi, horror, dungeon crawlers) without breaking the current game or rewriting working systems.

---
- [x] **AssetPreloader Completion (`src/canvas/AssetPreloader.ts`)**: Single-flight deduplicated PNG atlas preloading (`preloadPng`, `preloadAllPngs`), progress/readiness reporting (`getPreloadProgress`, `isAllPngsReady`), headless fallback, and status reset helpers.
- [x] **Companion Care, Consumables & STR Carry Capacity (`src/utils/followerCare.ts`, `FollowerInspectOverlay.tsx`, `AlliesRosterView.tsx`)**: Rest HP recovery (100% Field Tent / Tavern Inn, 65% Campfire, 50% open wilderness, 30% Safehouse, 25% Bed cot), +1 passive HP regen every 5 turns when injured, manual Give/Take/Use rations & potions (`follower.consumables`), automatic emergency consumption at `<= 45%` max HP, and STR-based carry weight limits across follower equipment and consumables.
## 🏛️ Top 5 Architecture & Code Problems (Audited)

1. **Fragmented Enemy Spawning & Template Resolution Pipelines [High Severity]**
   - *Files:* `src/world/dungeon/dungeonEntities.ts`, `src/hooks/ai/aiTurnEnvironment.ts`, `src/world/outposts/outpostSiegeSpawner.ts`
   - *Issue:* At least 4 ad-hoc entity instantiation pathways existed. `spawnDungeonStandardEnemies` maintained an inline hardcoded weight array mutated by depth checks instead of using `SpawnTableRegistry`.
   - *Resolution:* Registered `dungeon_standard` in `SpawnTableRegistry` with min/max depth scaling and connected `spawnDungeonStandardEnemies` and roaming spawns in `aiTurnEnvironment.ts` directly to `SpawnTableRegistry.rollEnemy('dungeon_standard', depth)`.

2. **Hardcoded Special Cases in Combat Drops & AI Behaviors [High Severity]**
   - *Files:* `src/hooks/combat/combatLoot.ts`, `src/hooks/ai/tactics/aiTelegraphTactics.ts`, `src/hooks/ai/tactics/aiSupportTactics.ts`, `src/hooks/ai/tactics/aiFlankingTactics.ts`, `src/hooks/ai/tactics/aiKitingTactics.ts`
   - *Issue:* Entity roles and drops relied on hardcoded `e.type === EnemyType.Hiisi` checks instead of checking `e.dropMaterials`, `e.aiRole === 'telegraph'`, `e.aiRole === 'support'`, or `e.tags.includes('water_walk')`.
   - *Resolution:* Converted drop calculation in `combatLoot.ts` to iterate over `enemy.dropMaterials` and `enemy.dropCatalysts`. Refactored `aiTelegraphTactics.ts`, `aiSupportTactics.ts`, and movement checks to evaluate `aiRole`, `abilities`, and `tags` cleanly.

3. **Rigid Enum-Bound Entity Taxonomy (`EnemyType`) [Medium Severity]**
   - *Files:* `src/types/entities.ts`, `src/engine/entities/EnemyRegistry.ts`, `src/world/dungeon/dungeonEntities.ts`
   - *Issue:* `Enemy.type` was constrained by the fantasy `EnemyType` enum, impeding modding or alternative genre content packs.
   - *Resolution:* Relaxed `Enemy.type: EnemyType | string`, added `abilities?: string[]`, `tags?: string[]`, and `isWaterWalkable?: boolean` to the canonical `Enemy` interface, and enabled string ID lookups and dynamic aliases in `EnemyRegistry`.

4. **Coupling of Core Game Rules & Math to React Hooks & DOM Events [Medium Severity]**
   - *Files:* `src/hooks/combat/combatMath.ts`, `src/hooks/usePlayerAttack.ts`, `src/engine/combat/CombatEngine.ts`
   - *Issue:* Turn-based game logic and damage calculations were intertwined with React state dispatchers, audio hooks, and DOM CustomEvents rather than executing through a pure headless simulation engine.
   - *Resolution:* Leveraged headless `CombatEngine`, `TurnEngine`, `GridMap`, and `Pathfinder` in `src/engine/` to enable pure simulation tests and genre hot-swapping outside React lifecycles.

5. **Content Validator Gaps in Spawn Tables, Abilities & AI Roles [Low-Medium Severity]**
   - *Files:* `scripts/validateContent.cjs`, `src/engine/validation/ContentValidator.ts`
   - *Issue:* Validation scripts checked enemy base stats and item names, but failed to validate spawn table references, enemy ability existence in `AbilityRegistry`, and AI role strings.
   - *Resolution:* Upgraded `scripts/validateContent.cjs` to validate `aiRole` values against known strategies and cross-referenced abilities against `AbilityRegistry`. Caught and resolved 2 real data bugs (`Hiisi` and `Nakki` using obsolete `'flanker'` instead of canonical `'flanking'`).

6. **The Luggage (Terry Pratchett / Discworld Sapient Pearwood Chest) [COMPLETED]**
   - *Files:* `src/utils/luggageCompanion.ts`, `src/canvas/luggageSpriteRenderer.ts`, `src/canvas/entityLayerRenderer.ts`, `src/hooks/ai/useFollowerAI.ts`, `src/hooks/ai/useEnemyAI.ts`, `src/hooks/ai/aiTurnEnvironment.ts`, `src/hooks/usePlayerAttack.ts`, `src/hooks/useSpellcasting.ts`, `src/components/FollowerInspectOverlay.tsx`, `src/components/inventory/AlliesRosterView.tsx`, `src/components/DungeonGlancePanel.tsx`
   - *Resolution:* Implemented periodic `Angry Luggage` minor-boss random event until subdued (`<= 25%` HP) into a unique rare companion (`max 1`, free party slot). Stays passive unless player HP is low (`<= 35%`), takes damage yet cannot die (`hp >= 1`), flees combat at low HP (`<= 25%`), cannot equip gear, returns zero tactical advice, provides a weight-limited (`10.0 st`) gear vault + infinite gold storage (`storedGold`), ignores wait stance while occasionally wandering off and returning on its own, and renders with a custom procedural many-legged mahogany chest sprite.
   
---

## 🗺️ Implementation Progress

### Phase 1: Canonical Enemy & Entity Creation Pipeline
- [x] **1.1**: Audit existing enemy spawning pathways across dungeon, town, outposts, and overworld.
- [x] **1.2**: Connect `dungeonEntities.ts` (`spawnDungeonStandardEnemies`) to `SpawnTableRegistry` with depth filtering.
- [x] **1.3**: Wire roaming monster spawns in `aiTurnEnvironment.ts` to `SpawnTableRegistry.rollEnemy`.
- [x] **1.4**: Extend `getEnemyTemplate` and `spawnDungeonBoss` to pass full data-driven `dropMaterials`, `dropCatalysts`, `aiRole`, `abilities`, and `tags`.

### Phase 2: Data-Driven AI Roles, Capabilities & Loot Drops
- [x] **2.1**: Refactor `combatLoot.ts` to read drops directly from `enemy.dropMaterials` and `enemy.dropCatalysts`.
- [x] **2.2**: Refactor `aiTelegraphTactics.ts` to trigger on `aiRole === 'telegraph'` or `abilities.includes('ground_slam')` / `'heavy_cleave'`.
- [x] **2.3**: Refactor `aiSupportTactics.ts` to trigger on `aiRole === 'support'` or registered healing/buff abilities (`heal_ally`, `bloodlust`).
- [x] **2.4**: Refactor terrain traversal checks in `aiFlankingTactics.ts`, `aiKitingTactics.ts`, and `aiRetreatPatrolTactics.ts` to check `tags.includes('water_walk')` or `isWaterWalkable`.

### Phase 3: Entity Taxonomy & Registry Independence
- [x] **3.1**: Relax `Enemy.type` in `/src/types/entities.ts` to support `EnemyType | string`.
- [x] **3.2**: Add `abilities`, `tags`, and `isWaterWalkable` fields to the runtime `Enemy` interface.
- [x] **3.3**: Ensure `EnemyRegistry.createRuntimeEnemy` passes these fields to created runtime entities.

### Phase 4: Enhanced Content Validation & Referential Integrity
- [x] **4.1**: Upgrade `scripts/validateContent.cjs` to validate `aiRole` values against known strategies.
- [x] **4.2**: Register boss abilities (`ground_slam`, `heavy_cleave`, `blizzard`, `heal_ally`, `bloodlust`) into `AbilityRegistry`'s `DEFAULT_ABILITIES` and `gameAbilities.ts`.
- [x] **4.3**: Register strategy aliases (`flanking`, `flanker`, `telegraph`) in `AIStrategyRegistry`.
- [x] **4.4**: Verify standalone `validateContent.cjs` passes with 0 errors, 0 warnings.

### Phase 5: Reusable Engine Demonstration & Test Scenario
- [x] **5.1**: Verified hot-swapping demonstration via `bootstrapSciFiRoguelike` and `src/tests/engine/EngineGameSeparation.test.ts`.
- [x] **5.2**: Proved that entities, combat, weapons, and abilities resolve cleanly on an entirely different genre without modifying core engine files.

### Phase 6: Verification & CI Stability
- [x] **6.1**: Run full test suite: 98/98 test files passed (726/726 tests green).
- [x] **6.2**: Run static typecheck (`npm run lint` / `tsc --noEmit`): 0 errors.
- [x] **6.3**: Build and bundle compilation (`compile_applet`): 100% successful.
- [x] **6.4**: Verify Arto the Iron Breaker special rare companion (350g, once-per-session spawn, developer memorial tribute).

### Phase 7: Dynamic Radiant Quest & Contract Engine (`src/engine/quests/`) [COMPLETED]
- [x] **7.1**: Design `RadiantQuestContract` and `QuestObjective` domain schemas in `/src/engine/quests/types.ts` with backwards-compatible legacy adapters (`contractToLegacyQuest`, `legacyQuestToContract`).
- [x] **7.2**: Implement `QuestRegistry` bootstrapping `quests.json` and dynamic contract registration.
- [x] **7.3**: Implement procedural `QuestGenerator` scaling 5 contract archetypes (Bounty, Beast Hunt, Supply Requisition, Relic Delve, Faction Skirmish) by player level, difficulty tiers, and chunk geography.
- [x] **7.4**: Implement `QuestEngine` (`replenishTownBoard`, `updateProgress`, `canTurnIn`, `claimRewards`) and expose via `ContentRegistry.getInstance().quests`.
- [x] **7.5**: Connect procedural contract dispatchers to `useQuestAndGuildHandlers.ts`, `QuestBoardOverlay.tsx`, `usePlayerAttack.ts` (enemy/boss kills), and `usePlayerMovement.ts` (dungeon depth delves), verified with 16 automated unit tests (`QuestEngine.test.ts`).

### Phase 8: Adaptive 4-Season Environmental Engine (`src/engine/environment/`) [COMPLETED]
- [x] **8.1**: Implement modular `SeasonEngine` (`src/engine/environment/SeasonEngine.ts`) with mathematical turn-to-season progression, phase transitions, and seasonal modifier contracts.
- [x] **8.2**: Define comprehensive mechanical season modifiers: Spring (wild harvest abundance, 2.0x yield), Summer (solar heat dehydration, Focus/MP drain, 1.5x fire spread), Autumn (stealth mist, +40% backstab crits, 1.5x harvest), Winter (lake surface freeze into walkable ice, barren bushes, slipping hazards).
- [x] **8.3**: Integrate with `aiTurnEnvironment.ts`, `usePlayerTurnMovement.ts`, `useTerrainHazards.ts`, and foraging hooks (`useGKeyInteraction.ts`).
- [x] **8.4**: Add ambient seasonal particle rendering in canvas (cherry blossom petals in Spring, golden heat motes in Summer, fluttering amber leaves in Autumn, glacial frost crystals in Winter).
- [x] **8.5**: Provide interactive 4-Season Cycle Controller in God Mode (`GodWorldEditor.tsx`) and add comprehensive automated test suite (`SeasonEngine.test.ts`, 9 passing unit tests).

---

## 🚀 Playtest & Production Readiness Roadmap

### Priority 1: Fix Player-Facing Bugs Before Sharing (Highest ROI) [COMPLETED]
- [x] **1.1 Save & Continue UX Flow (`App.tsx`, `StartScreen.tsx`, `useSaveLoad.ts`, `AppHeaderBar.tsx`)**:
  - Guarded startup `localStorage` access with `try/catch` via `getSavedGameSummary()` instead of unguarded top-level `localStorage.getItem()`.
  - Added **Continue Saved Expedition** (`#continue-saved-btn`) on `StartScreen` displaying saved level, depth, turns played, and gold so reloading no longer traps or overwrites runs.
  - Disabled periodic 60s auto-save while on `StartScreen`, Game Over, or Victory (`enabled: isPlaying && !isGameOver && !isVictory`).
  - Wired manual **Save** (`#header-save-btn` with confirmation feedback) and **Export JSON** (`#header-export-save-btn`) controls into `AppHeaderBar`.
- [x] **1.2 React Purity, Audio & Layout Bug Fixes (`App.tsx`, `useCaravanTravel.ts`)**:
  - Extracted pure helpers (`buildAdvanceCaravanState`, `resolveCaravanEncounterOutcome`) in `useCaravanTravel.ts` so `setActiveTab`, `addLogMessage`, `playSound`, and `ChunkBackgroundCache.invalidate()` never execute inside `setGameState` updaters.
  - Removed the global `window` `pointerdown` `'click'` SFX listener in `App.tsx` that double-fired audio alongside explicit per-button handlers.
  - Added manual layout override tracking (`hasManualLayoutOverrideRef`) in `App.tsx` so user Desktop/Mobile toggles persist across window `resize` events.
  - Replaced the cascading `activeTab === 'chaos'` `useEffect` with a direct `handleSetActiveTab` handler opening the GM panel cleanly.

---

### Priority 2: Bundle, Repo & Engine Polish (Next Before Public Release) [COMPLETED]
- [x] **2.1 Bundle Size & Code Splitting**: Converted heavy overlays/modals (`AppModalRouter`, `GodPanelOverlay` sub-tabs), secondary tabs (`GameMainViewport`), and end screens (`GameOverScreen`, `VictoryScreen`) to `React.lazy` + `Suspense`, and configured acyclic Vite `manualChunks` (`vendor-react`, `vendor-lucide`, `game-catalogs`, `canvas-engine`, `audio-story-engine`, `world-and-engine`) to drop initial main JS bundle well below 500 kB.
- [x] **2.2 Repo & Documentation Cleanup**: Removed duplicate `/bun.lock` so `/package-lock.json` is the single lockfile matching `.github/workflows/deploy.yml`, replaced temporary AI Studio URLs in `README.md`, and updated test suite documentation counts.
- [x] **2.3 Unify Data Registry Bootstrapping**: Consolidated `initCustomRegistries()` (`/src/utils/customRegistryInit.ts`) and `bootstrapGame()` (`/src/game/bootstrap.ts`) so `ContentRegistry` bootstraps all enemies, items, weapons, abilities, and status effects once from JSON catalogs and feeds `window.customEnemies` cleanly.
- [x] **2.4 Unify Status Effect Engines**: Synced `STATUS_EFFECT_REGISTRY` into `ContentRegistry.effects` (`gameEffects.ts`) and refactored `/src/effects/statusEngine.ts` to delegate creation, stacking, removal, lookup, and stat aggregation through `EffectManager` / `EffectRegistry`.
- [x] **2.5 Activate Remaining Event Pipelines**: Wired `executeMovementPipeline` (`usePlayerTurnMovement.ts`), `executeLootPipeline` (`combatLoot.ts`), and `executeSpellPipeline` (`useSpellcasting.ts`) into gameplay hooks and added integration tests in `/src/tests/hookPipeline.test.ts`.

---

### Priority 3: Architectural Debt Cleanup (Long-Term Maintainability)
- [x] **3.1 Remove Legacy/Dead Modules**: Removed stale `src/context/` references in `AGENTS.md` and pruned obsolete `fx.type === 'projectile'` dead code & unused drift import from `GameCanvas.tsx`.
- [x] **3.2 Tighten TypeScript Contracts**: Eliminated `: any` props on `GameMainViewportProps`, `AppHeaderBarProps`, `UseAppHotkeysParams`, `PlayerStats.statuses`, `GameState` chunk/stair fields, and `src/hooks/ai/` + `src/hooks/ai/tactics/` interfaces.
- [x] **3.3 Headless Turn & Dungeon Unification**: Connected `TurnEngine` speed scheduling (`scheduleTurnActors`, normalized enemy/boss/archetype `speed` semantics where higher = faster) and `DungeonManager` layout contracts (`rooms_and_corridors`, `bsp_dungeon`, `cellular_cave`) to runtime loops with deterministic seeded PRNG support (`DeterministicRng`) across map, combat, loot, spellcasting, AI, traps/hazards, elemental propagation, scars, caravans, quests, and replayable `ErrorBoundary` bug reports.

---

## 📊 Verification & Test Metrics (v8.19.0)
- Test Suites: 105 passing (790/790 unit/integration tests).
- Linting: 0 TypeScript errors (`tsc --noEmit`).
- Data Catalogs: 31 JSON catalogs validated.
- Standalone Validation: 0 errors, 0 warnings across all enemies, items, weapons, and drops.
- Deployment & Landing: Version `v8.19.0` visible on landing screen; GitHub Pages workflow & subpath compatibility verified.
- Gameplay Simulations: 100% green across all 28 simulated gameplay runs.

