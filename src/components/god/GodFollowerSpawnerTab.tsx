/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { UserPlus, Heart, RefreshCw, Trash2, Sparkles, Shield } from 'lucide-react';
import { Enemy, EnemyState, Follower, GameLogMessage, GameState } from '../../types';
import {
  SPECIAL_CATS_DATA,
  SPECIAL_CAT_NAMES,
  SpecialCatName,
  getSpecialCatFollowerCount,
  getStandardFollowerCount,
  isSpecialCat,
} from '../../utils/specialCats';
import {
  createLuggageAllyEnemy,
  createLuggageBossEnemy,
  createLuggageFollower,
  findNearbyLuggageTile,
  hasLuggageCompanion,
  isLuggageBoss,
  isLuggageFollower,
} from '../../utils/luggageCompanion';
import { spawnFollowersOnLevelLoadByReset } from '../../utils/dungeon';
import {
  getFollowerMaxCarryWeight,
  getFollowerStr,
  getFollowerUsedWeight,
  healFollowersOnRest,
} from '../../utils/followerCare';

interface GodFollowerSpawnerTabProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  triggerSuccessLog: (msg: string) => void;
  addLogMessage?: (msg: string, type?: string) => void;
}

function buildSpecialCatFollower(catName: SpecialCatName): { follower: Follower; actor: Enemy; px?: number; py?: number } {
  const data = SPECIAL_CATS_DATA[catName];
  const id = `fol_cat_${catName.toLowerCase()}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const follower: Follower = {
    id,
    name: `${catName} (Special Cat)`,
    archetypeId: 'cat',
    role: 'follower',
    char: data.char,
    color: data.color,
    hp: data.hp,
    maxHp: data.hp,
    atk: data.atk,
    def: data.def,
    level: 1,
    xp: 0,
    xpNext: 200,
    mode: 'follow',
    isSpecialCat: true,
    str: 5,
    equipment: { weapon: null, armor: null },
    inventory: [],
    injuries: [],
    personality: data.personality,
    temperament: data.temperament,
  };

  const actor: Enemy = {
    id: `actor_${id}`,
    x: 0,
    y: 0,
    type: 'Rat' as any,
    name: follower.name,
    hp: follower.hp,
    maxHp: follower.maxHp,
    atk: follower.atk,
    def: follower.def,
    range: catName === 'Alli' ? 3 : 1,
    speed: 1,
    color: follower.color,
    char: follower.char,
    state: EnemyState.Chasing,
    isElite: true,
    patrolPath: [],
    patrolIndex: 0,
    debuffs: [],
    isFollower: true,
    followerId: id,
    archetypeId: 'cat',
  };

  return { follower, actor };
}

function buildMercenaryFollower(
  kind: 'novice' | 'veteran' | 'champion' | 'merchant_guard' | 'arto'
): Follower {
  const uid = `${kind}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  if (kind === 'arto') {
    return {
      id: `fol_${uid}`,
      name: 'Arto the Iron Breaker (Strength Berserker)',
      archetypeId: 'berserker',
      role: 'follower',
      char: '🪓',
      color: '#ea580c',
      hp: 95,
      maxHp: 95,
      atk: 16,
      def: 6,
      str: 18,
      level: 5,
      xp: 0,
      xpNext: 350,
      mode: 'follow',
      equipment: {
        weapon: {
          id: `w_arto_${uid}`,
          name: 'Heavy Iron Battleaxe',
          type: 'weapon',
          subType: 'two_handed_axe' as any,
          damage: 8,
          defense: 0,
          critChance: 0.15,
          range: 1,
          color: '#ea580c',
          value: 140,
          description: 'A colossal two-handed battleaxe wielded with unstoppable strength.',
        },
        armor: {
          id: `a_arto_${uid}`,
          name: 'Reinforced Iron Cuirass',
          type: 'armor',
          subType: 'heavy_armor' as any,
          damage: 0,
          defense: 4,
          critChance: 0,
          range: 0,
          color: '#94a3b8',
          value: 95,
          description: 'Heavy plate armor worn by the legendary berserker.',
        },
      },
      inventory: [],
      injuries: [],
      personality: 'A legendary berserker of colossal strength and unbreakable loyalty. In memory of my father.',
      temperament: 'Fearless & Boisterous',
    };
  }

  const presets = {
    novice: { name: 'Sunder Recruit', arch: 'thief', hp: 35, atk: 6, def: 2, str: 10, char: '🗡', color: '#38bdf8', lvl: 2, desc: 'Novice cutthroat hired from the local tavern.' },
    veteran: { name: 'Sunder Veteran', arch: 'thief', hp: 55, atk: 9, def: 4, str: 12, char: '⚔️', color: '#34d399', lvl: 4, desc: 'Veteran sellsword with reinforced chainmail.' },
    merchant_guard: { name: 'Merchant Guard', arch: 'merchant_guard', hp: 60, atk: 8, def: 5, str: 14, char: '💂', color: '#c084fc', lvl: 3, desc: 'Heavily armed safehouse and caravan defender.' },
    champion: { name: 'Champion Gladiator', arch: 'guard', hp: 85, atk: 14, def: 7, str: 15, char: '🏆', color: '#f59e0b', lvl: 6, desc: 'Elite gladiator with master combat training.' },
  };
  const cfg = presets[kind];
  return {
    id: `fol_${uid}`,
    name: cfg.name,
    archetypeId: cfg.arch,
    role: 'follower',
    char: cfg.char,
    color: cfg.color,
    hp: cfg.hp,
    maxHp: cfg.hp,
    atk: cfg.atk,
    def: cfg.def,
    str: cfg.str,
    level: cfg.lvl,
    xp: 0,
    xpNext: 350,
    mode: 'follow',
    equipment: { weapon: null, armor: null },
    inventory: [],
    injuries: [],
    personality: cfg.desc,
    temperament: 'Loyal',
  };
}

export const GodFollowerSpawnerTab: React.FC<GodFollowerSpawnerTabProps> = ({
  gameState,
  setGameState,
  triggerSuccessLog,
  addLogMessage,
}) => {
  const [bypassCap, setBypassCap] = useState<boolean>(true);

  const stdCount = getStandardFollowerCount(gameState.followers);
  const catCount = getSpecialCatFollowerCount(gameState.followers);
  const luggagePresent = hasLuggageCompanion(gameState.followers);

  const handleSpawnSpecialCat = (catName: SpecialCatName) => {
    setGameState((prev) => {
      const alreadyHas = prev.followers.some(
        (f) => f && isSpecialCat(f) && (f.name || '').includes(catName)
      );
      if (alreadyHas) return prev;

      const { follower } = buildSpecialCatFollower(catName);
      const nextFollowers = [...prev.followers, follower];
      const nextFoundCats = Array.from(new Set([...(prev.foundCats || []), catName]));
      const nextSpawnedCats = Array.from(new Set([...(prev.spawnedCats || []), catName]));
      const nextEnemies = spawnFollowersOnLevelLoadByReset(
        prev.enemies,
        [follower],
        prev.playerX,
        prev.playerY,
        prev.map,
        prev.activeCompanionQuests
      );
      const mergedEnemies = [
        ...prev.enemies,
        ...nextEnemies.filter((e) => e.isFollower && e.followerId === follower.id),
      ];

      const logEntry: GameLogMessage = {
        id: `god_spawn_cat_${Date.now()}_${catName}`,
        text: `🐈 [DEV SPAWNER]: Summoned special companion ${catName} right beside you!`,
        type: 'loot',
        timestamp: 'DEV',
      };

      return {
        ...prev,
        followers: nextFollowers,
        foundCats: nextFoundCats,
        spawnedCats: nextSpawnedCats,
        enemies: mergedEnemies,
        logs: [...prev.logs, logEntry].slice(-200),
      };
    });
    triggerSuccessLog(`Summoned Special Cat: ${catName}`);
    addLogMessage?.(`🐈 [DEV]: Summoned Special Cat ${catName}.`, 'loot');
  };

  const handleSpawnAllCats = () => {
    setGameState((prev) => {
      const added: Follower[] = [];
      const nextFound = new Set(prev.foundCats || []);
      const nextSpawned = new Set(prev.spawnedCats || []);

      for (const name of SPECIAL_CAT_NAMES) {
        nextFound.add(name);
        nextSpawned.add(name);
        const alreadyHas = prev.followers.some((f) => f && isSpecialCat(f) && (f.name || '').includes(name));
        if (!alreadyHas) {
          added.push(buildSpecialCatFollower(name).follower);
        }
      }

      if (added.length === 0) return prev;
      const nextFollowers = [...prev.followers, ...added];
      const spawnedAll = spawnFollowersOnLevelLoadByReset(
        prev.enemies,
        nextFollowers,
        prev.playerX,
        prev.playerY,
        prev.map,
        prev.activeCompanionQuests
      );

      return {
        ...prev,
        followers: nextFollowers,
        foundCats: Array.from(nextFound),
        spawnedCats: Array.from(nextSpawned),
        enemies: spawnedAll,
        playerStats: {
          ...prev.playerStats,
          hasCatLover: true,
        },
      };
    });
    triggerSuccessLog('Summoned all 4 Special Cats & activated Cat Lover perk!');
  };

  const handleSpawnMercenary = (kind: 'novice' | 'veteran' | 'champion' | 'merchant_guard' | 'arto') => {
    setGameState((prev) => {
      if (!bypassCap && getStandardFollowerCount(prev.followers) >= 3) {
        return prev;
      }
      if (
        kind === 'arto' &&
        prev.followers.some((f) => f && ((f.name || '').toLowerCase().includes('arto') || f.archetypeId === 'berserker'))
      ) {
        return prev;
      }

      const follower = buildMercenaryFollower(kind);
      const nextFollowers = [...prev.followers, follower];
      const nextEnemies = spawnFollowersOnLevelLoadByReset(
        prev.enemies,
        nextFollowers,
        prev.playerX,
        prev.playerY,
        prev.map,
        prev.activeCompanionQuests
      );

      return {
        ...prev,
        followers: nextFollowers,
        enemies: nextEnemies,
        spawnedArto: kind === 'arto' ? true : prev.spawnedArto,
        foundArto: kind === 'arto' ? true : prev.foundArto,
      };
    });
    triggerSuccessLog(`Spawned companion: ${kind === 'arto' ? 'Arto the Iron Breaker' : kind}`);
  };

  const handleSpawnLuggageCompanion = () => {
    setGameState((prev) => {
      if (hasLuggageCompanion(prev.followers)) return prev;
      const fol = createLuggageFollower();
      const spot = findNearbyLuggageTile(prev.playerX, prev.playerY, prev.map, prev.enemies, 1, 5) || {
        x: prev.playerX,
        y: prev.playerY,
      };
      const actor = createLuggageAllyEnemy(fol, spot.x, spot.y);
      return {
        ...prev,
        followers: [...prev.followers, fol],
        enemies: [...prev.enemies, actor],
      };
    });
    triggerSuccessLog('Summoned The Luggage as companion!');
  };

  const handleSpawnAngryLuggageBoss = () => {
    setGameState((prev) => {
      if (prev.enemies.some((e) => e.hp > 0 && isLuggageBoss(e))) return prev;
      const spot = findNearbyLuggageTile(prev.playerX, prev.playerY, prev.map, prev.enemies, 2, 7) || {
        x: Math.min(prev.levelWidth - 2, prev.playerX + 2),
        y: prev.playerY,
      };
      const boss = createLuggageBossEnemy(
        spot.x,
        spot.y,
        prev.playerStats?.level || 1,
        Math.floor((prev.chaosScore || 0) / 25)
      );
      return {
        ...prev,
        enemies: [...prev.enemies, boss],
      };
    });
    triggerSuccessLog('Spawned Angry Luggage minor boss nearby!');
  };

  const handleHealAllFollowers = () => {
    setGameState((prev) => {
      const healed = healFollowersOnRest(prev.followers, prev.enemies, 1.0);
      return {
        ...prev,
        followers: healed.followers,
        enemies: healed.enemies,
      };
    });
    triggerSuccessLog('Restored all followers to 100% HP!');
  };

  const handleGiveCareKit = () => {
    setGameState((prev) => {
      const nextFollowers = prev.followers.map((f) => {
        if (!f || isLuggageFollower(f)) return f;
        return {
          ...f,
          consumables: {
            ...(f.consumables || {}),
            potion_hp: (f.consumables?.potion_hp || 0) + 2,
            mat_cooked_meat: (f.consumables?.mat_cooked_meat || 0) + 2,
          },
        };
      });
      return {
        ...prev,
        followers: nextFollowers,
      };
    });
    triggerSuccessLog('Gave +2 Health Potions & +2 Cooked Meat to every companion!');
  };

  const handleRespawnActorsNextToPlayer = () => {
    setGameState((prev) => ({
      ...prev,
      enemies: spawnFollowersOnLevelLoadByReset(
        prev.enemies,
        prev.followers,
        prev.playerX,
        prev.playerY,
        prev.map,
        prev.activeCompanionQuests
      ),
    }));
    triggerSuccessLog('Synced & respawned follower actors around player!');
  };

  const handleDismissFollower = (id: string) => {
    setGameState((prev) => ({
      ...prev,
      followers: prev.followers.filter((f) => f.id !== id),
      enemies: prev.enemies.filter((e) => !(e.isFollower && (e.followerId === id || e.id?.includes(id)))),
      activeCompanionQuests: (prev.activeCompanionQuests || []).filter((q) => q.followerId !== id),
    }));
    triggerSuccessLog('Dismissed follower.');
  };

  return (
    <div className="space-y-4 font-sans text-xs">
      <div className="bg-slate-950/60 border border-amber-700/40 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-amber-300 text-sm flex items-center gap-1.5">
            <UserPlus className="w-4 h-4" />
            <span>Special Companion &amp; Follower Spawner</span>
          </h3>
          <p className="text-[11px] text-slate-400">
            Spawn legendary special companions, Arto, The Luggage, or standard mercenaries to test combat, carry weights, and healing.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200">
            Std: {stdCount}/3 • Cats: {catCount}/4 • Luggage: {luggagePresent ? 'Yes' : 'No'}
          </span>
          <label className="flex items-center gap-1.5 text-amber-300 cursor-pointer">
            <input
              type="checkbox"
              checked={bypassCap}
              onChange={(e) => setBypassCap(e.target.checked)}
              className="accent-amber-500"
            />
            <span>Bypass 3-slot cap</span>
          </label>
        </div>
      </div>

      {/* Special Cats */}
      <div className="bg-slate-950/50 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-bold text-amber-300 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Legendary Special Cats (Free Slots)</span>
          </span>
          <button
            onClick={handleSpawnAllCats}
            className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-[10px] rounded cursor-pointer"
          >
            Spawn All 4 Cats + Cat Lover
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {SPECIAL_CAT_NAMES.map((catName) => {
            const info = SPECIAL_CATS_DATA[catName];
            const alreadyOwned = gameState.followers.some(
              (f) => f && isSpecialCat(f) && (f.name || '').includes(catName)
            );
            return (
              <button
                key={catName}
                onClick={() => handleSpawnSpecialCat(catName)}
                disabled={alreadyOwned}
                className="p-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-45 border border-slate-700 rounded-lg text-left transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                <div className="font-bold text-xs" style={{ color: info.color }}>
                  {info.char} {catName}
                </div>
                <div className="text-[10px] text-slate-400 truncate">{info.title}</div>
                <div className="text-[9px] font-mono text-emerald-400 mt-1">
                  {alreadyOwned ? 'Already in party' : `Spawn ${catName}`}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Special Companions & Mercenaries */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-slate-950/50 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
          <span className="font-bold text-orange-300 uppercase tracking-wider text-[10px] block">
            Unique Legends &amp; Discworld Chest
          </span>
          <div className="grid grid-cols-1 gap-2">
            <button
              onClick={() => handleSpawnMercenary('arto')}
              className="p-2 bg-orange-950/30 hover:bg-orange-900/40 border border-orange-700/50 rounded-lg text-left cursor-pointer"
            >
              <div className="font-bold text-orange-300">🪓 Spawn Arto the Iron Breaker (Berserker)</div>
              <div className="text-[10px] text-slate-400">Lvl 5 • Heavy Battleaxe + Plate Armor • STR 18</div>
            </button>
            <button
              onClick={handleSpawnLuggageCompanion}
              disabled={luggagePresent}
              className="p-2 bg-amber-950/30 hover:bg-amber-900/40 disabled:opacity-45 border border-amber-700/50 rounded-lg text-left cursor-pointer"
            >
              <div className="font-bold text-amber-300">🧳 Spawn The Luggage (Companion)</div>
              <div className="text-[10px] text-slate-400">Immortal Sapient Pearwood Chest • 10.0 st Gear + ∞ Gold</div>
            </button>
            <button
              onClick={handleSpawnAngryLuggageBoss}
              className="p-2 bg-rose-950/30 hover:bg-rose-900/40 border border-rose-700/50 rounded-lg text-left cursor-pointer"
            >
              <div className="font-bold text-rose-300">🧳⚡ Spawn Angry Luggage (Minor Boss Event)</div>
              <div className="text-[10px] text-slate-400">Spawns hostile minor boss nearby to test subduing</div>
            </button>
          </div>
        </div>

        <div className="bg-slate-950/50 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
          <span className="font-bold text-sky-300 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" />
            <span>Standard Tavern Mercenaries</span>
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => handleSpawnMercenary('novice')}
              className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg text-left cursor-pointer"
            >
              <div className="font-bold text-sky-300">🗡 Sunder Recruit</div>
              <div className="text-[10px] text-slate-400">Lvl 2 • STR 10</div>
            </button>
            <button
              onClick={() => handleSpawnMercenary('veteran')}
              className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg text-left cursor-pointer"
            >
              <div className="font-bold text-emerald-300">⚔️ Sunder Veteran</div>
              <div className="text-[10px] text-slate-400">Lvl 4 • STR 12</div>
            </button>
            <button
              onClick={() => handleSpawnMercenary('merchant_guard')}
              className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg text-left cursor-pointer"
            >
              <div className="font-bold text-purple-300">💂 Merchant Guard</div>
              <div className="text-[10px] text-slate-400">Lvl 3 • STR 14</div>
            </button>
            <button
              onClick={() => handleSpawnMercenary('champion')}
              className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg text-left cursor-pointer"
            >
              <div className="font-bold text-amber-300">🏆 Champion Gladiator</div>
              <div className="text-[10px] text-slate-400">Lvl 6 • STR 15</div>
            </button>
          </div>
        </div>
      </div>

      {/* Party Care & Utilities */}
      <div className="bg-slate-950/50 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleHealAllFollowers}
            className="px-3 py-1.5 bg-emerald-900/50 hover:bg-emerald-800/60 border border-emerald-700/60 text-emerald-200 font-bold rounded flex items-center gap-1.5 cursor-pointer"
          >
            <Heart className="w-3.5 h-3.5" /> Heal All Followers 100%
          </button>
          <button
            onClick={handleGiveCareKit}
            className="px-3 py-1.5 bg-sky-900/50 hover:bg-sky-800/60 border border-sky-700/60 text-sky-200 font-bold rounded cursor-pointer"
          >
            🧪 Give Potions &amp; Rations to All
          </button>
          <button
            onClick={handleRespawnActorsNextToPlayer}
            className="px-3 py-1.5 bg-amber-900/50 hover:bg-amber-800/60 border border-amber-700/60 text-amber-200 font-bold rounded flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Sync/Respawn Actors
          </button>
        </div>

        <div className="space-y-1.5 max-h-48 overflow-y-auto pt-1">
          {gameState.followers.length === 0 ? (
            <div className="text-slate-500 italic text-[11px] py-2">No active followers in party.</div>
          ) : (
            gameState.followers.map((fol) => (
              <div
                key={fol.id}
                className="flex items-center justify-between bg-slate-900/70 border border-slate-800 px-2.5 py-1.5 rounded text-[11px]"
              >
                <div className="flex items-center gap-2">
                  <span>{fol.char}</span>
                  <span className="font-bold text-slate-200">{fol.name}</span>
                  <span className="font-mono text-[10px] text-rose-300">
                    HP {fol.hp}/{fol.maxHp}
                  </span>
                  {!isLuggageFollower(fol) && (
                    <span className="font-mono text-[10px] text-amber-300">
                      STR {getFollowerStr(fol)} ({getFollowerUsedWeight(fol).toFixed(1)}/{getFollowerMaxCarryWeight(fol).toFixed(1)}kg)
                    </span>
                  )}
                </div>
                <button
                  onClick={() => handleDismissFollower(fol.id)}
                  className="p-1 text-rose-400 hover:text-rose-200 hover:bg-rose-950/40 rounded cursor-pointer"
                  title="Dismiss Companion"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default GodFollowerSpawnerTab;
