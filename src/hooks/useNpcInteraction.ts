import { Dispatch, SetStateAction, useCallback } from 'react';
import { GameState, NPC, Follower, Enemy, EnemyState, GameLogMessage, TileType, AppTabSetter, SoundCallback, LogCallback } from '../types';
import { LEVEL_WIDTH, LEVEL_HEIGHT } from '../utils/gameUtils';
import { computeFOV } from '../utils/ai';
import { generateOverworldChunk, formatGameTime, ensureChunkDecompressed } from '../utils/overworld';
import { combatVfxEngine } from '../canvas/combatVfxEngine';
import {
  SPECIAL_CAT_NAMES,
  SPECIAL_CATS_DATA,
  isSpecialCat,
  getStandardFollowerCount,
  createAllCatsFoundCelebrationLog
} from '../utils/specialCats';
import { isLuggageFollower } from '../utils/luggageCompanion';

export interface UseNpcInteractionParams {
  gameState: GameState;
  setGameState: Dispatch<SetStateAction<GameState>>;
  addLogMessage: LogCallback;
  playSound: SoundCallback;
  setActiveTab: AppTabSetter;
  setActiveDialogueNpc: (npc: NPC | null) => void;
  setActiveTravelerNpc: (npc: NPC | null) => void;
  setActiveDrunkNpc: (npc: NPC | null) => void;
  spawnFollowersOnLevelLoadByReset: (
    enemies: Enemy[],
    followers: Follower[],
    targetX: number,
    targetY: number,
    map: TileType[][],
    activeCompanionQuestsList?: GameState['activeCompanionQuests']
  ) => Enemy[];
}

export function useNpcInteraction({
  gameState,
  setGameState,
  addLogMessage,
  playSound,
  setActiveTab,
  setActiveDialogueNpc,
  setActiveTravelerNpc,
  setActiveDrunkNpc,
  spawnFollowersOnLevelLoadByReset,
}: UseNpcInteractionParams) {

  const handleOpenNpcTrade = useCallback((npcId: string) => {
    const npc = gameState.npcs?.find(n => n.id === npcId);
    const rep = gameState.townReputation !== undefined ? gameState.townReputation : 100;
    if (rep <= 20 && npc?.role !== 'merchant_seppo') {
      playSound('deny');
      addLogMessage(`😡 ${npc?.name || 'The merchant'} spits on the ground: "I don't deal with infamous Sunder Outlaws! Scram before I call the guards!"`, 'danger');
    } else {
      setGameState(prev => ({ ...prev, activeTradeNpcId: npcId }));
      setActiveTab('market');
      addLogMessage(`🛒 Trading store opened with ${npc?.name || 'Merchant'}! Buy equipment or sell materials and excess gear.`, 'craft');
    }
  }, [gameState.npcs, gameState.townReputation, playSound, addLogMessage, setGameState, setActiveTab]);

  const interactWithFollower = useCallback((follower: Enemy) => {
    const linkedFollower = gameState.followers.find(f => f.id === follower.followerId);
    const archetype = linkedFollower?.archetypeId || 'generic';
    
    // Choose appropriate sound
    const isLuggage = archetype === 'luggage' || isLuggageFollower(follower) || isLuggageFollower(linkedFollower);
    if (archetype === 'cat') {
      playSound('levelUp');
    } else {
      playSound('loot');
    }

    const lowercaseName = follower.name.toLowerCase();
    let quote = '';
    let effectText = '💬 Chat!';

    if (isLuggage) {
      const luggageQuotes = [
        `*CLACK!* The Luggage snaps its mahogany lid shut and shuffles indignantly on hundreds of tiny legs.`,
        `*Creak-thump!* The Luggage opens a tiny crack, stares silently from its pitch-black interior, and snaps shut again.`,
        `*Patter-patter-patter.* The Sapient Pearwood chest taps its brass clasp on your boot impatiently.`
      ];
      quote = luggageQuotes[Math.floor(Math.random() * luggageQuotes.length)];
      effectText = '*Clack!*';

      const normTime = gameState.gameTime % 1440;
      const { timeStr } = formatGameTime(normTime);
      setGameState(prev => {
        const truncatedLogs = prev.logs.length > 35 ? prev.logs.slice(1) : prev.logs;
        return {
          ...prev,
          activeFollowerIdForInspect: linkedFollower?.id || prev.activeFollowerIdForInspect,
          logs: [
            ...truncatedLogs,
            {
              id: `talk_fol_${Date.now()}_${Math.random()}`,
              text: `[Companion] ${follower.name}: ${quote}`,
              type: 'info',
              timestamp: timeStr
            }
          ]
        };
      });
      const talkEvent = new CustomEvent('spawn-game-effect', {
        detail: { x: follower.x, y: follower.y, text: effectText, type: 'heal' },
      });
      window.dispatchEvent(talkEvent);
      return;
    }

    if (archetype === 'cat' || lowercaseName.includes('cat') || lowercaseName.includes('purr') || lowercaseName.includes('whiskers') || lowercaseName.includes('meow')) {
      const catQuotes = [
        `"Meow! 🐾 *rubs happily against your boots*"`,
        `"Prrr... *stares into your soul with brilliant, round eyes*"`,
        `"Meow? *playfully bats at your shiny weapon straps*"`,
        `"*stretches gracefully on the floor, letting out a soft purr*"`,
        `"Meow! *chirps excitedly and points its whiskers toward hidden corridors*"`
      ];
      quote = catQuotes[Math.floor(Math.random() * catQuotes.length)];
      effectText = '🐾 Purr!';
    } else if (archetype === 'berserker' || lowercaseName.includes('arto')) {
      const artoQuotes = [
        `"Gwahaha! With two hands on the battleaxe and a stout heart, no monster can stand against us!"`,
        `"I feel invincible today, comrade! Let's cleave a path through whatever dares cross our path!"`,
        `"Stand firm, my friend. A father's strength never wavers, and neither will my axe! (In memory of my father)"`,
        `"Point the way! We fight with titanic strength and relentless resolve!"`
      ];
      quote = artoQuotes[Math.floor(Math.random() * artoQuotes.length)];
      effectText = '🪓 Titanic!';
    } else if (archetype === 'guard' || archetype === 'merchant_guard' || lowercaseName.includes('guard') || lowercaseName.includes('shield')) {
      const guardQuotes = [
        `"Watching your back, commander! Let no raider ambush us."`,
        `"My heavy shield stands ready. No blade shall touch you while I draw breath!"`,
        `"Stay sharp, friend. The ambient flow of this dungeon feels dangerous."`,
        `"I've got your flank fully covered. Lead the way!"`,
        `"Ready for the next clash. Just give the order!"`
      ];
      quote = guardQuotes[Math.floor(Math.random() * guardQuotes.length)];
      effectText = '🛡️ Shield!';
    } else if (archetype === 'thief' || lowercaseName.includes('thief') || lowercaseName.includes('rogue')) {
      const thiefQuotes = [
        `"Keep it quiet... we don't want to alert the whole dungeon floor."`,
        `"Always scanning the dark. Say, spotted any locked chests nearby?"`,
        `"My daggers are clean, oiled, and ready. Let me know if you need lockpicks!"`,
        `"Slinking through the shadows is my specialty. What's our next move?"`,
        `"Shh! I heard a scuttle... or maybe it was just the wind."`
      ];
      quote = thiefQuotes[Math.floor(Math.random() * thiefQuotes.length)];
      effectText = '🗡️ Rogue!';
    } else if (follower.isCaptive && follower.isFreed) {
      quote = `"Thank you again for releasing me from that cage! Let's cleanse these dark ruins together!"`;
      effectText = '🔓 Freed!';
    } else {
      const genericQuotes = [
        `"With you to the end, adventurer! Let's conquer these levels."`,
        `"Lead on! I'll be right behind you to watch our rear."`,
        `"An honor to fight by your side. What's our next target?"`,
        `"We make quite the team, don't we? Let's find some legendary treasure!"`,
        `"We've survived this far. Together, we're completely unstoppable!"`
      ];
      quote = genericQuotes[Math.floor(Math.random() * genericQuotes.length)];
      effectText = '🤝 Ally!';
    }

    // Add speech message to the log
    const normTime = gameState.gameTime % 1440;
    const { timeStr } = formatGameTime(normTime);
    
    setGameState(prev => {
      const truncatedLogs = prev.logs.length > 35 ? prev.logs.slice(1) : prev.logs;
      return {
        ...prev,
        logs: [
          ...truncatedLogs,
          {
            id: `talk_fol_${Date.now()}_${Math.random()}`,
            text: `🗣️ [Companion] ${follower.name} says: ${quote}`,
            type: 'info',
            timestamp: timeStr
          }
        ]
      };
    });

    // Spawn floating interaction text
    const talkEvent = new CustomEvent('spawn-game-effect', {
      detail: { x: follower.x, y: follower.y, text: effectText, type: 'heal' },
    });
    window.dispatchEvent(talkEvent);
  }, [gameState.followers, gameState.gameTime, playSound, setGameState]);

  const interactWithNpc = useCallback((npc: NPC) => {
    playSound('loot');
    const normTime = gameState.gameTime % 1440;
    const hr = Math.floor(normTime / 60);
    const isNight = hr >= 21 || hr < 7;
    let text = '';
    
    // 1. QUEST BOARD
    if (npc.role === ('quest_board' as any) || npc.id?.startsWith('npc_questboard_')) {
      setGameState(prev => ({ ...prev, activeQuestBoardOpen: true }));
      addLogMessage('📜 You examine the Oakhaven notice Quest Board.', 'system');
      return;
    }

    // 2. COMPANION HIRE
    if (npc.role === ('companion_hire' as any)) {
      const stdFollowers = getStandardFollowerCount(gameState.followers);
      if (stdFollowers >= 3) {
        addLogMessage('🗣️ Sade says: "Your party is full! You can only manage up to 3 standard companions. (Special cats do not count toward this limit.)"', 'system');
        return;
      }

      const isArto = npc.name.toLowerCase().includes('arto') || npc.char === '🪓' || npc.id === 'npc_arto_unique';
      const isGuard = !isArto && npc.char === '🛡';
      const rep = gameState.townReputation !== undefined ? gameState.townReputation : 100;
      const isEliteGuard = isGuard && rep >= 81;
      const cost = isArto ? 350 : (isEliteGuard ? 220 : 180);

      if (gameState.playerStats.gold < cost) {
        if (isArto) {
          addLogMessage(`🗣️ Arto says: "Gwahaha! I require 350 Gold for travel supplies and rations before I pledge my steel, comrade. (In memory of my father)"`, 'system');
        } else {
          addLogMessage(`🗣️ ${npc.name} says: "I require ${cost} Gold to pledge my steel. You look a bit short on pouch."`, 'system');
        }
        return;
      }

      // Process hire
      setGameState((prev) => {
        const nextFollower: Follower = {
          id: `fol_${Date.now()}`,
          name: isArto
            ? 'Arto the Iron Breaker (Strength Berserker)'
            : isEliteGuard 
            ? `${npc.name.split(' (')[0]} (Elite Shield Guard)` 
            : npc.name.split(' (')[0],
          archetypeId: isArto ? 'berserker' : (isGuard ? 'guard' : 'thief'),
          role: 'follower',
          char: npc.char,
          color: isArto ? '#ea580c' : (isEliteGuard ? '#f59e0b' : npc.color),
          hp: isArto ? 95 : (isEliteGuard ? 65 : (isGuard ? 40 : 30)),
          maxHp: isArto ? 95 : (isEliteGuard ? 65 : (isGuard ? 40 : 30)),
          atk: isArto ? 16 : (isEliteGuard ? 10 : (isGuard ? 6 : 5)),
          def: isArto ? 6 : (isEliteGuard ? 6 : (isGuard ? 3 : 1)),
          level: isArto ? 5 : (isEliteGuard ? 4 : 1),
          xp: 0,
          xpNext: 350,
          mode: 'follow',
          equipment: {
            weapon: isArto ? {
              id: `w_arto_axe_${Date.now()}`,
              name: 'Heavy Iron Battleaxe',
              type: 'weapon',
              subType: 'two_handed_axe' as any,
              damage: 8,
              defense: 0,
              critChance: 0.15,
              range: 1,
              color: '#ea580c',
              value: 140,
              description: 'A colossal two-handed battleaxe wielded with unstoppable strength.'
            } : null,
            armor: isArto ? {
              id: `a_arto_plate_${Date.now()}`,
              name: 'Reinforced Iron Cuirass',
              type: 'armor',
              subType: 'heavy_armor' as any,
              damage: 0,
              defense: 4,
              critChance: 0,
              range: 0,
              color: '#94a3b8',
              value: 95,
              description: 'Heavy plate armor worn by the legendary berserker.'
            } : null
          },
          inventory: [],
          injuries: [],
          personality: isArto
            ? 'A legendary berserker of colossal strength, fearless courage, and unbreakable loyalty. In memory of my father.'
            : isEliteGuard 
            ? 'Elite heavy-plate peacekeeper sworn to defend the Sunder Champion.' 
            : (isGuard ? 'Shield-bearer defender' : 'Agile critical lockpicker'),
          temperament: isArto ? 'Fearless & Boisterous' : 'Loyal'
        };

        // Remove from town npcs lists
        const nextNpcs = prev.npcs.filter(n => n.id !== npc.id);

        const newActor: Enemy = {
          id: `actor_${nextFollower.id}`,
          x: npc.x,
          y: npc.y,
          type: 'Goblin' as any,
          name: nextFollower.name,
          hp: nextFollower.hp,
          maxHp: nextFollower.maxHp,
          atk: nextFollower.atk,
          def: nextFollower.def,
          range: 1,
          speed: 1,
          color: nextFollower.color,
          char: nextFollower.char,
          state: EnemyState.Chasing,
          isElite: isEliteGuard || isArto,
          patrolPath: [],
          patrolIndex: 0,
          debuffs: [],
          isFollower: true,
          followerId: nextFollower.id
        };

        const logsText = isArto
          ? `🪓 [SPECIAL COMPANION RECRUITED]: Arto pledges his colossal strength and battleaxe to your party! (-${cost} Gold)`
          : isEliteGuard 
          ? `👥 COMPANION JOINED: ${nextFollower.name} pledged heavy plate steel to the Champion! (-${cost} Gold)`
          : `👥 COMPANION JOINED: ${nextFollower.name} joins your party! (-${cost} Gold)`;

        const nextLogs: GameLogMessage[] = [
          ...prev.logs,
          {
            id: `hire_${Date.now()}`,
            text: logsText,
            type: 'loot',
            timestamp: 'RECRUIT'
          }
        ];

        if (isArto) {
          nextLogs.push({
            id: `memorial_arto_${Date.now()}`,
            text: `🕊️ [MEMORIAL TRIBUTE]: In memory of my father — a pillar of unwavering strength, love, and protection. Arto fights at your side.`,
            type: 'event',
            timestamp: 'MEMORIAL'
          });
        }

        return {
          ...prev,
          playerStats: {
            ...prev.playerStats,
            gold: Math.max(0, prev.playerStats.gold - cost)
          },
          followers: [...prev.followers, nextFollower],
          enemies: [...prev.enemies, newActor],
          npcs: nextNpcs,
          spawnedArto: isArto ? true : prev.spawnedArto,
          foundArto: isArto ? true : prev.foundArto,
          logs: nextLogs
        };
      });

      const talkEvent = new CustomEvent('spawn-game-effect', {
        detail: { x: npc.x, y: npc.y, text: `👥 Allied!`, type: 'heal' },
      });
      window.dispatchEvent(talkEvent);
      return;
    }

    // 2.5 SPECIAL CAT HIRE (Does NOT take a companion slot!)
    if (npc.role === 'special_cat') {
      setGameState((prev) => {
        const cleanName = npc.name.replace(/^[🐈🐱\s]+/, '').split(' (')[0].trim();
        const catName = (SPECIAL_CAT_NAMES.find(c => cleanName.includes(c)) || cleanName) as any;
        const catData = SPECIAL_CATS_DATA[catName as keyof typeof SPECIAL_CATS_DATA] || {
          personality: 'Elusive Legendary Town Cat',
          temperament: 'Loyal but Flee-prone',
          hp: 15,
          atk: 3,
          def: 1,
          specialPerk: 'Feline Agility'
        };

        const nextFollower: Follower = {
          id: `fol_cat_${catName.toLowerCase()}_${Date.now()}`,
          name: catName,
          archetypeId: 'cat',
          role: 'follower',
          char: npc.char || '🐈',
          color: npc.color || '#fb923c',
          hp: catData.hp,
          maxHp: catData.hp,
          atk: catData.atk,
          def: catData.def,
          level: 1,
          xp: 0,
          xpNext: 100,
          mode: 'follow',
          equipment: { weapon: null, armor: null },
          inventory: [],
          injuries: [],
          personality: catData.personality,
          temperament: catData.temperament,
          isSpecialCat: true
        };

        const nextNpcs = prev.npcs.filter(n => n.id !== npc.id);

        const newActor: Enemy = {
          id: `actor_${nextFollower.id}`,
          x: npc.x,
          y: npc.y,
          type: 'Goblin' as any,
          name: `🐈 ${nextFollower.name}`,
          hp: nextFollower.hp,
          maxHp: nextFollower.maxHp,
          atk: nextFollower.atk,
          def: nextFollower.def,
          range: catName === 'Alli' ? 3 : 1,
          speed: 1,
          color: nextFollower.color,
          char: nextFollower.char,
          state: EnemyState.Chasing,
          isElite: true,
          patrolPath: [],
          patrolIndex: 0,
          debuffs: [],
          isFollower: true,
          followerId: nextFollower.id
        };

        const catSpawns = prev.spawnedCats ? [...prev.spawnedCats] : [];
        if (!catSpawns.includes(catName)) {
          catSpawns.push(catName);
        }

        const prevFound = prev.foundCats || [];
        const nextFoundCats = Array.from(new Set([...prevFound, catName]));
        const hadAllBefore = SPECIAL_CAT_NAMES.every(c => prevFound.includes(c));
        const hasAllNow = SPECIAL_CAT_NAMES.every(c => nextFoundCats.includes(c));

        let nextPlayerStats = { ...prev.playerStats };
        const newLogs: any[] = [
          {
            id: `hire_cat_${Date.now()}`,
            text: `🐈 [SPECIAL COMPANION]: ${nextFollower.name} decides to accompany you! Special companions do not occupy standard companion slots! (${nextFoundCats.length}/4 Special Cats Found: ${nextFoundCats.join(', ')})`,
            type: 'loot',
            timestamp: 'RECRUIT'
          }
        ];

        // Milestone: All 4 Special Cats Found!
        if (hasAllNow && (!hadAllBefore || !nextPlayerStats.hasCatLover)) {
          nextPlayerStats.hasCatLover = true;
          nextPlayerStats.maxHp = (nextPlayerStats.maxHp || 100) + 15;
          nextPlayerStats.hp = (nextPlayerStats.hp || 100) + 15;
          nextPlayerStats.lck = (nextPlayerStats.lck || 10) + 10;
          nextPlayerStats.def = (nextPlayerStats.def || 0) + 5;
          newLogs.push(createAllCatsFoundCelebrationLog());

          setTimeout(() => {
            playSound('victory');
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('spawn-game-effect', {
                detail: { x: npc.x, y: npc.y, text: `🌟 ALL 4 CATS REUNITED!`, type: 'heal' }
              }));
            }
          }, 150);
        }

        return {
          ...prev,
          followers: [...prev.followers, nextFollower],
          enemies: [...prev.enemies, newActor],
          npcs: nextNpcs,
          spawnedCats: catSpawns,
          foundCats: nextFoundCats,
          playerStats: nextPlayerStats,
          logs: [...prev.logs, ...newLogs]
        };
      });

      const talkEvent = new CustomEvent('spawn-game-effect', {
        detail: { x: npc.x, y: npc.y, text: `🐾 Purr!`, type: 'heal' },
      });
      window.dispatchEvent(talkEvent);
      return;
    }

    // 3. BOAT JOURNEY PASSAGE
    if (npc.role === ('harbor_captain' as any)) {
      if (gameState.playerStats.gold < 200) {
        addLogMessage(`🗣️ Captain Jack says: "Paid passage fare is 200 Gold coins. No free loading!"`, 'system');
        return;
      }

      const inHarbor = (gameState.currentChunkX === 3 && gameState.currentChunkY === -2);
      const targetCx = inHarbor ? 0 : 3;
      const targetCy = inHarbor ? 0 : -2;
      const destName = inHarbor ? 'Oakhaven Hamlet' : 'Vanguard Harbor Port';

      setGameState((prev) => {
        // Advanced game clock 8 hours (480 minutes)
        const advancedTime = (prev.gameTime + 480) % 1440;
        const nextLogs = [...prev.logs, {
          id: `sail_${Date.now()}`,
          text: `⛵ Captain Jack hoists the anchors! You sail across cresting waves to ${destName}... (-200 Gold, 8 hours passage time)`,
          type: 'info' as const,
          timestamp: 'VOYAGE'
        }];

        const curKey = `${prev.currentChunkX},${prev.currentChunkY}`;
        const nextOverworldChunks = prev.overworldChunks ? { ...prev.overworldChunks } : {};
        if (nextOverworldChunks[curKey]) {
          nextOverworldChunks[curKey] = {
            ...nextOverworldChunks[curKey],
            enemies: prev.enemies,
            corpses: prev.corpses || [],
            bloodSplatters: prev.bloodSplatters || [],
            props: prev.dungeonProps || []
          };
        }

        const targetChunkKey = `${targetCx},${targetCy}`;
        let targetChunk = prev.overworldChunks?.[targetChunkKey]
          ? ensureChunkDecompressed(prev.overworldChunks[targetChunkKey])
          : undefined;
        let nextSpawnedCats = prev.spawnedCats ? [...prev.spawnedCats] : [];
        let nextOverworldChunksUpdated = { ...nextOverworldChunks };
        if (!targetChunk) {
          targetChunk = generateOverworldChunk(targetCx, targetCy, LEVEL_WIDTH, LEVEL_HEIGHT, nextSpawnedCats, prev.spawnedSeppo, prev.playerStats, prev.currentWeapon);
          nextOverworldChunksUpdated[targetChunkKey] = targetChunk;
        }

        const destPx = 10;
        const destPy = 12;
        const fov = computeFOV(destPx, destPy, targetChunk.map, 6);
        const discovered = targetChunk.map.map((row, y) =>
          row.map((cell, x) => ((targetChunk.discovered && targetChunk.discovered[y] && targetChunk.discovered[y][x]) || (fov && fov[y] && fov[y][x]) || false))
        );

        return {
          ...prev,
          currentChunkX: targetCx,
          currentChunkY: targetCy,
          playerX: destPx, 
          playerY: destPy,
          isOverworld: true,
          overworldChunks: nextOverworldChunksUpdated,
          map: targetChunk.map,
          discovered: discovered,
          visible: fov,
          enemies: spawnFollowersOnLevelLoadByReset(targetChunk.enemies, prev.followers, destPx, destPy, targetChunk.map, prev.activeCompanionQuests),
          traps: targetChunk.traps,
          chests: targetChunk.chests,
          npcs: targetChunk.npcs,
          lootPiles: targetChunk.lootPiles || [],
          corpses: targetChunk.corpses || [],
          bloodSplatters: targetChunk.bloodSplatters || [],
          dungeonProps: targetChunk.props || [],
          gameTime: advancedTime,
          playerStats: {
            ...prev.playerStats,
            gold: Math.max(0, prev.playerStats.gold - 200)
          },
          logs: nextLogs
        };
      });

      combatVfxEngine.clearAll();

      const talkEvent = new CustomEvent('spawn-game-effect', {
        detail: { x: npc.x, y: npc.y, text: `⛵ Set Sail!`, type: 'heal' },
      });
      window.dispatchEvent(talkEvent);
      return;
    }

    if (npc.role === 'traveler_herbalist' || npc.role === 'traveler_hunter' || npc.role === 'traveler_pilgrim') {
      setActiveTravelerNpc(npc);
      addLogMessage(`🧭 You approach ${npc.name} resting in the Sunder wilderness.`, 'system');
      return;
    }

    if ((npc.role as any) === 'drunk_villager') {
      setActiveDrunkNpc(npc);
      addLogMessage(`🍻 You pull up a wooden stool to sit with ${npc.name}.`, 'system');
      return;
    }

    if (isNight && npc.isAsleep) {
      text = npc.dialogue?.[3] || "Zzz... resting after a long day...";
      addLogMessage(`🗣️ ${npc.name} dreams: "${text}"`, 'system');
      const talkEvent = new CustomEvent('spawn-game-effect', {
        detail: { x: npc.x, y: npc.y, text: `💤 Zzz...`, type: 'heal' },
      });
      window.dispatchEvent(talkEvent);
    } else {
      setActiveDialogueNpc(npc);
      addLogMessage(`🗣️ You strike up a conversation with ${npc.name}.`, 'system');
      const talkEvent = new CustomEvent('spawn-game-effect', {
        detail: { x: npc.x, y: npc.y, text: `🗣️ Hello!`, type: 'heal' },
      });
      window.dispatchEvent(talkEvent);
    }
  }, [
    gameState.gameTime,
    gameState.followers.length,
    gameState.playerStats.gold,
    gameState.currentChunkX,
    gameState.currentChunkY,
    playSound,
    addLogMessage,
    setGameState,
    setActiveTravelerNpc,
    setActiveDrunkNpc,
    setActiveDialogueNpc,
    spawnFollowersOnLevelLoadByReset,
  ]);

  return {
    handleOpenNpcTrade,
    interactWithNpc,
    interactWithFollower,
  };
}
