import React, { useState, useEffect } from 'react';
import { X, Shield, Swords, UserCheck, RefreshCw, MessageSquare } from 'lucide-react';
import { GameState, Follower, EquipmentItem, GameLogMessage } from '../types';
import { getCompanionAdvice } from '../utils/companionAdvice';
import { isSpecialCat, SPECIAL_CATS_DATA, SPECIAL_CAT_NAMES, SpecialCatName } from '../utils/specialCats';
import {
  calculateEquipmentWeight,
  canLuggageStoreItem,
  depositGoldToLuggage,
  getLuggageMaxWeight,
  getLuggageUsedWeight,
  isLuggageFollower,
  withdrawGoldFromLuggage,
} from '../utils/luggageCompanion';
import {
  FOLLOWER_CONSUMABLES,
  FOLLOWER_CONSUMABLE_IDS,
  canFollowerCarryItem,
  canFollowerCarryWeight,
  consumeFollowerItem,
  getFollowerMaxCarryWeight,
  getFollowerStr,
  getFollowerUsedWeight,
  giveConsumableToFollower,
  takeConsumableFromFollower,
} from '../utils/followerCare';
import { getMaterialUnitWeight } from '../utils/itemWeight';
import { LuggageIcon } from './LuggageIcon';

interface FollowerInspectOverlayProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  followerId: string;
  onClose: () => void;
}

export default function FollowerInspectOverlay({ gameState, setGameState, followerId, onClose }: FollowerInspectOverlayProps) {
  const f = gameState.followers.find((fol) => fol.id === followerId);
  const [activeAdvice, setActiveAdvice] = useState<string | null>(null);

  // Close follower inspector on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  if (!f) return null;

  const isLuggage = isLuggageFollower(f);
  const luggageUsedWeight = isLuggage ? getLuggageUsedWeight(f) : 0;
  const luggageMaxWeight = isLuggage ? getLuggageMaxWeight(f) : 0;
  const luggageGold = f.storedGold ?? 0;
  const folStr = getFollowerStr(f);
  const folUsedWeight = isLuggage ? luggageUsedWeight : getFollowerUsedWeight(f);
  const folMaxWeight = isLuggage ? luggageMaxWeight : getFollowerMaxCarryWeight(f);

  const handleDepositGold = (amount: number) => {
    if (!isLuggage) return;
    setGameState((prev) => {
      const fol = prev.followers.find((item) => item.id === followerId);
      if (!fol) return prev;
      const res = depositGoldToLuggage(prev.playerStats.gold, fol, amount);
      if (res.transferred <= 0) return prev;
      return {
        ...prev,
        playerStats: {
          ...prev.playerStats,
          gold: res.nextPlayerGold,
        },
        followers: prev.followers.map((item) => (item.id === followerId ? res.nextFollower : item)),
      };
    });
  };

  const handleWithdrawGold = (amount: number) => {
    if (!isLuggage) return;
    setGameState((prev) => {
      const fol = prev.followers.find((item) => item.id === followerId);
      if (!fol) return prev;
      const res = withdrawGoldFromLuggage(prev.playerStats.gold, fol, amount);
      if (res.transferred <= 0) return prev;
      return {
        ...prev,
        playerStats: {
          ...prev.playerStats,
          gold: res.nextPlayerGold,
        },
        followers: prev.followers.map((item) => (item.id === followerId ? res.nextFollower : item)),
      };
    });
  };

  const handleAskAdvice = () => {
    if (isLuggage) return;
    const advice = getCompanionAdvice(gameState, f);
    setActiveAdvice(advice);

    // Also push message to GameLog
    setGameState((prev) => {
      const logEntry: GameLogMessage = {
        id: `log_companion_advice_${Date.now()}`,
        text: advice,
        type: 'info',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      };
      return {
        ...prev,
        logs: [logEntry, ...prev.logs].slice(0, 100)
      };
    });
  };

  const handleToggleMode = () => {
    if (isLuggage) return;
    setGameState((prev) => {
      const nextFollowers = prev.followers.map((fol) => {
        if (fol.id === followerId) {
          const nextMode = fol.mode === 'follow' ? 'wait' : 'follow';
          return { ...fol, mode: nextMode as any };
        }
        return fol;
      });
      return {
        ...prev,
        followers: nextFollowers
      };
    });
  };

  const handleGiveItem = (item: EquipmentItem) => {
    setGameState((prev) => {
      const targetFol = prev.followers.find((fol) => fol.id === followerId);
      if (!targetFol) return prev;
      if (isLuggageFollower(targetFol)) {
        const capCheck = canLuggageStoreItem(targetFol, item);
        if (!capCheck.allowed) return prev;
      } else {
        const capCheck = canFollowerCarryItem(targetFol, item);
        if (!capCheck.allowed) return prev;
      }

      // Remove from player inventory
      const nextPlayerInv = prev.equipmentInventory.filter((it) => it.id !== item.id);
      
      // Add to follower inventory
      const nextFollowers = prev.followers.map((fol) => {
        if (fol.id === followerId) {
          return {
            ...fol,
            inventory: [...fol.inventory, item]
          };
        }
        return fol;
      });

      return {
        ...prev,
        equipmentInventory: nextPlayerInv,
        followers: nextFollowers
      };
    });
  };

  const handleGiveConsumable = (itemId: string) => {
    setGameState((prev) => {
      const res = giveConsumableToFollower(prev.inventoryMaterials || {}, prev.followers, followerId, itemId);
      if (!res.success) return prev;
      return {
        ...prev,
        inventoryMaterials: res.nextMaterials,
        followers: res.nextFollowers,
      };
    });
  };

  const handleTakeConsumable = (itemId: string) => {
    setGameState((prev) => {
      const res = takeConsumableFromFollower(prev.inventoryMaterials || {}, prev.followers, followerId, itemId);
      if (!res.success) return prev;
      return {
        ...prev,
        inventoryMaterials: res.nextMaterials,
        followers: res.nextFollowers,
      };
    });
  };

  const handleUseFollowerConsumable = (itemId: string) => {
    setGameState((prev) => {
      const res = consumeFollowerItem(prev.followers, prev.enemies, followerId, itemId);
      if (!res.used) return prev;
      const folName = prev.followers.find((fol) => fol.id === followerId)?.name || 'Companion';
      const logEntry: GameLogMessage = {
        id: `fol_feed_${Date.now()}_${Math.random()}`,
        text: `🩹 You feed ${FOLLOWER_CONSUMABLES[itemId]?.emoji || '🧪'} ${res.itemName} to ${folName}, restoring +${res.healAmount} HP!`,
        type: 'loot',
        timestamp: 'CARE',
      };
      return {
        ...prev,
        followers: res.nextFollowers,
        enemies: res.nextEnemies,
        logs: [...prev.logs, logEntry].slice(-200),
      };
    });
  };

  const handleTakeItem = (item: EquipmentItem) => {
    setGameState((prev) => {
      // Add to player inventory
      const nextPlayerInv = [...prev.equipmentInventory, item];

      // Remove from follower inventory
      const nextFollowers = prev.followers.map((fol) => {
        if (fol.id === followerId) {
          return {
            ...fol,
            inventory: fol.inventory.filter((it) => it.id !== item.id)
          };
        }
        return fol;
      });

      return {
        ...prev,
        equipmentInventory: nextPlayerInv,
        followers: nextFollowers
      };
    });
  };

  const handleEquipFollower = (item: EquipmentItem) => {
    setGameState((prev) => {
      const nextFollowers = prev.followers.map((fol) => {
        if (fol.id === followerId) {
          if (isLuggageFollower(fol)) return fol;
          let updatedInv = fol.inventory.filter((it) => it.id !== item.id);
          let prevEquip: EquipmentItem | null = null;
          let nextWeapon = fol.equipment.weapon;
          let nextArmor = fol.equipment.armor;

          if (item.type === 'weapon') {
            prevEquip = fol.equipment.weapon;
            nextWeapon = item;
          } else if (item.type === 'armor') {
            prevEquip = fol.equipment.armor;
            nextArmor = item;
          }

          if (prevEquip) {
            updatedInv.push(prevEquip);
          }

          // Recalculate stats: baseline + gear
          const isBerserker = fol.archetypeId === 'berserker' || (fol.name || '').toLowerCase().includes('arto');
          const baseAtk = isBerserker ? 10 : (fol.archetypeId === 'thief' ? 4 : 6);
          const baseDef = isBerserker ? 4 : (fol.archetypeId === 'thief' ? 1 : 3);

          const finalAtk = baseAtk + (nextWeapon ? nextWeapon.damage : 0);
          const finalDef = baseDef + (nextArmor ? nextArmor.defense : 0);

          return {
            ...fol,
            equipment: {
              weapon: nextWeapon,
              armor: nextArmor
            },
            inventory: updatedInv,
            atk: finalAtk,
            def: finalDef
          };
        }
        return fol;
      });

      return {
        ...prev,
        followers: nextFollowers
      };
    });
  };

  const handleUnequipFollower = (slot: 'weapon' | 'armor') => {
    setGameState((prev) => {
      const nextFollowers = prev.followers.map((fol) => {
        if (fol.id === followerId) {
          const item = fol.equipment[slot];
          if (!item) return fol;

          const updatedInv = [...fol.inventory, item];
          const nextWeapon = slot === 'weapon' ? null : fol.equipment.weapon;
          const nextArmor = slot === 'armor' ? null : fol.equipment.armor;

          const isBerserker = fol.archetypeId === 'berserker' || (fol.name || '').toLowerCase().includes('arto');
          const baseAtk = isBerserker ? 10 : (fol.archetypeId === 'thief' ? 4 : 6);
          const baseDef = isBerserker ? 4 : (fol.archetypeId === 'thief' ? 1 : 3);

          const finalAtk = baseAtk + (nextWeapon ? nextWeapon.damage : 0);
          const finalDef = baseDef + (nextArmor ? nextArmor.defense : 0);

          return {
            ...fol,
            equipment: {
              weapon: nextWeapon,
              armor: nextArmor
            },
            inventory: updatedInv,
            atk: finalAtk,
            def: finalDef
          };
        }
        return fol;
      });

      return {
        ...prev,
        followers: nextFollowers
      };
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-xs font-sans text-left">
      <div 
        id="follower-modal"
        className="bg-slate-900 border border-slate-800 rounded-xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl animate-in fade-in duration-100"
      >
        {/* Header */}
        <div className="border-b border-slate-800 p-4 flex items-center justify-between bg-slate-950/40">
          <div className="flex items-center gap-2">
            {isLuggage ? <LuggageIcon size={22} /> : <UserCheck className="w-5 h-5 text-amber-500" />}
            <span className="text-sm font-bold uppercase tracking-wider text-slate-200">Follower Inspector: {f.name}</span>
            {isLuggage && (
              <span className="text-[9px] px-2 py-0.5 rounded-full font-bold font-mono bg-amber-500/20 text-amber-300 border border-amber-500/50 inline-flex items-center gap-1">
                <LuggageIcon size={12} /> Rare Living Chest (Free Slot)
              </span>
            )}
            {isSpecialCat(f) && (
              <span className="text-[9px] px-2 py-0.5 rounded-full font-bold font-mono bg-amber-500/20 text-amber-300 border border-amber-500/50">
                🐈 Special Companion (Free Slot)
              </span>
            )}
          </div>
          <button 
            id="close-follower-btn"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800/50 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content body split: stats vs inventory */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5 overflow-y-auto">
          
          {/* Col 1: Attributes & commands (for Luggage: Sapient Chest Lore & Infinite Gold Vault, NO tactical info or gear slots) */}
          <div className="space-y-4">
            {isLuggage ? (
              <>
                <div className="bg-amber-950/30 border border-amber-600/40 rounded-lg p-3.5 text-xs space-y-2 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-300 text-xs flex items-center gap-1.5">
                      <LuggageIcon size={18} />
                      <span>Sapient Pearwood Chest</span>
                    </span>
                    <span className="text-[9px] font-mono text-amber-400/80 bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-800/40">
                      IMMORTAL
                    </span>
                  </div>
                  <p className="text-slate-300 italic text-[11px] leading-relaxed">
                    Follows you relentlessly on hundreds of tiny pale feet, occasionally wanders off on mysterious chest business, flees combat when bruised, and only bites enemies if your health drops critically low.
                  </p>
                  <div className="text-[10px] text-amber-400 font-semibold pt-1 border-t border-amber-900/50">
                    Cannot die • Cannot equip gear • Offers zero tactical advice
                  </div>
                </div>

                {/* Health bar without tactical stats */}
                <div className="bg-slate-950/40 border border-slate-850 p-3.5 rounded-lg space-y-2 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Timber Integrity (Cannot Die):</span>
                    <span className="text-slate-200 font-bold">{Math.max(1, f.hp)} / {f.maxHp}</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden">
                    <div className="h-full bg-amber-500" style={{ width: `${Math.min(100, (Math.max(1, f.hp) / f.maxHp) * 100)}%` }} />
                  </div>
                </div>

                {/* Infinite Gold Vault */}
                <div className="bg-slate-950/50 border border-amber-700/40 p-3.5 rounded-lg space-y-2.5 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                    <span className="font-bold text-[10px] text-amber-400 uppercase tracking-wider">💰 Infinite Gold Vault</span>
                    <span className="text-[10px] font-mono text-amber-300 font-bold">Stored: {luggageGold.toLocaleString()}g (∞)</span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono flex justify-between">
                    <span>Your Purse:</span>
                    <span className="text-slate-200 font-bold">{gameState.playerStats.gold.toLocaleString()}g</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      onClick={() => handleDepositGold(10)}
                      disabled={gameState.playerStats.gold <= 0}
                      className="px-2 py-1 bg-amber-950/40 hover:bg-amber-900/50 disabled:opacity-40 border border-amber-700/50 text-amber-300 font-bold text-[9px] rounded cursor-pointer"
                    >
                      +10g
                    </button>
                    <button
                      onClick={() => handleDepositGold(100)}
                      disabled={gameState.playerStats.gold <= 0}
                      className="px-2 py-1 bg-amber-950/40 hover:bg-amber-900/50 disabled:opacity-40 border border-amber-700/50 text-amber-300 font-bold text-[9px] rounded cursor-pointer"
                    >
                      +100g
                    </button>
                    <button
                      onClick={() => handleDepositGold(gameState.playerStats.gold)}
                      disabled={gameState.playerStats.gold <= 0}
                      className="px-2 py-1 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold text-[9px] rounded cursor-pointer"
                    >
                      Deposit All
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      onClick={() => handleWithdrawGold(10)}
                      disabled={luggageGold <= 0}
                      className="px-2 py-1 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-bold text-[9px] rounded cursor-pointer"
                    >
                      -10g
                    </button>
                    <button
                      onClick={() => handleWithdrawGold(100)}
                      disabled={luggageGold <= 0}
                      className="px-2 py-1 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-bold text-[9px] rounded cursor-pointer"
                    >
                      -100g
                    </button>
                    <button
                      onClick={() => handleWithdrawGold(luggageGold)}
                      disabled={luggageGold <= 0}
                      className="px-2 py-1 bg-emerald-900/50 hover:bg-emerald-800/60 disabled:opacity-40 border border-emerald-700/50 text-emerald-300 font-bold text-[9px] rounded cursor-pointer"
                    >
                      Take All
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                {isSpecialCat(f) && (() => {
                  const cleanName = (f?.name || '').replace(/^[🐈🐱🛡️⚔️🏹\s]+/, '').split(' (')[0].trim();
                  const matchedCat = SPECIAL_CAT_NAMES.find((c) => cleanName.includes(c) || (f?.name || '').includes(c));
                  const catData = matchedCat ? SPECIAL_CATS_DATA[matchedCat] : null;
                  if (!catData) return null;
                  return (
                    <div className="bg-amber-950/30 border border-amber-600/40 rounded-lg p-3 text-xs space-y-1.5 shadow-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-amber-300 text-xs flex items-center gap-1.5">
                          <span>{catData.char}</span>
                          <span>{catData.title}</span>
                        </span>
                        <span className="text-[9px] font-mono text-amber-400/80 bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-800/40">
                          NO PARTY SLOT COST
                        </span>
                      </div>
                      <p className="text-slate-300 italic text-[11px] leading-relaxed">
                        "{catData.quote}"
                      </p>
                      <div className="text-[10px] text-amber-400 font-semibold pt-1 border-t border-amber-900/50">
                        🐾 Perk: {catData.specialPerk}
                      </div>
                    </div>
                  );
                })()}

                {(f.archetypeId === 'berserker' || (f.name || '').toLowerCase().includes('arto')) && (
                  <div className="bg-gradient-to-r from-orange-950/40 via-amber-950/30 to-orange-950/40 border border-amber-600/50 rounded-lg p-3 text-xs space-y-2 shadow-md">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-amber-300 text-xs flex items-center gap-1.5">
                        <span>🪓</span>
                        <span>Arto the Iron Breaker • Colossal Berserker</span>
                      </span>
                      <span className="text-[9px] font-mono text-amber-300 bg-amber-950/80 px-2 py-0.5 rounded border border-amber-700/60 font-bold">
                        SPECIAL ALLY
                      </span>
                    </div>
                    <div className="bg-slate-950/60 rounded p-2 border border-amber-800/40 text-[11px] text-amber-100/95 italic leading-relaxed flex items-start gap-2">
                      <span className="text-base shrink-0">🕊️</span>
                      <div>
                        <strong className="text-amber-300 not-italic block font-sans text-[10px] uppercase tracking-wide">Developer Memorial</strong>
                        "In memory of my father — a pillar of unwavering strength, love, and protection."
                      </div>
                    </div>
                    <p className="text-slate-300 italic text-[11px] leading-relaxed">
                      "Point me at the biggest monster you see, comrade! My battleaxe will split them clean in half!"
                    </p>
                    <div className="text-[10px] text-orange-300 font-semibold pt-1 border-t border-orange-900/50 flex items-center justify-between">
                      <span>🪓 Perk: Titanic Cleave (+25% Melee Dmg)</span>
                      <span className="text-slate-400 font-mono text-[9px]">Fears Nothing (&lt;15% HP)</span>
                    </div>
                  </div>
                )}
                
                {/* Stat Box */}
                <div className="bg-slate-950/40 border border-slate-850 p-4 rounded-lg space-y-3">
                  <div className="flex items-center gap-1.5 border-b border-slate-800 pb-1.5 justify-between">
                    <span className="font-bold text-[10px] text-slate-400 uppercase tracking-wider">Combative Attributes</span>
                    <span className="text-[9px] font-mono bg-amber-500 text-slate-950 font-bold px-1.5 py-0.5 rounded-full">LVL {f.level}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="flex flex-col bg-slate-900/50 p-2 rounded border border-slate-805 text-center">
                      <span className="text-slate-500 text-[10px] uppercase">Attack ATK</span>
                      <strong className="text-amber-500 text-lg flex items-center justify-center gap-1"><Swords className="w-4 h-4" /> {f.atk}</strong>
                    </div>
                    <div className="flex flex-col bg-slate-900/50 p-2 rounded border border-slate-805 text-center">
                      <span className="text-slate-500 text-[10px] uppercase">Defense DEF</span>
                      <strong className="text-blue-500 text-lg flex items-center justify-center gap-1"><Shield className="w-4 h-4" /> {f.def}</strong>
                    </div>
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between text-slate-400">
                      <span>Constitutions HP:</span>
                      <span className="text-slate-200 font-bold">{f.hp} / {f.maxHp}</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden">
                      <div className="h-full bg-rose-500" style={{ width: `${(f.hp / f.maxHp) * 100}%` }} />
                    </div>
                    <div className="flex justify-between text-slate-400 pt-1.5 text-[11px] font-mono">
                      <span>STR {folStr} • Carry Weight:</span>
                      <span className={folUsedWeight >= folMaxWeight ? 'text-rose-400 font-bold' : 'text-amber-300 font-bold'}>
                        {folUsedWeight.toFixed(1)} / {folMaxWeight.toFixed(1)} kg
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${folUsedWeight >= folMaxWeight ? 'bg-rose-500' : 'bg-amber-500'}`}
                        style={{ width: `${Math.min(100, (folUsedWeight / Math.max(0.1, folMaxWeight)) * 100)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-slate-500 text-[9px] font-mono pt-1">
                      <span>Experience Points:</span>
                      <span>{f.xp}/{f.xpNext} XP</span>
                    </div>
                  </div>
                </div>

                {/* Personality & Temperament */}
                <div className="bg-slate-950/40 border border-slate-850 p-3.5 rounded-lg space-y-2">
                  <span className="font-bold text-[9px] text-slate-400 uppercase tracking-wider block">Retainer Persona Traits</span>
                  <div className="text-xs space-y-2">
                    <div className="flex flex-col bg-slate-900/40 p-2 rounded border border-slate-850/60">
                      <span className="text-[8px] text-slate-500 uppercase font-mono font-bold">Personality</span>
                      <span className="font-semibold text-amber-300 mt-0.5">{f.personality || 'Standard'}</span>
                    </div>
                    <div className="flex flex-col bg-slate-900/40 p-2 rounded border border-slate-850/60">
                      <span className="text-[8px] text-slate-500 uppercase font-mono font-bold">Temperament</span>
                      <span className="font-semibold text-indigo-300 mt-0.5">{f.temperament || 'Neutral'}</span>
                    </div>
                  </div>
                </div>

                {/* AI Command Stance & Ask Guidance */}
                <div className="bg-slate-950/30 border border-slate-850 p-3 rounded-lg space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <span className="font-bold text-slate-350 uppercase tracking-widest text-[9px]">Stance Directive:</span>
                      <span className="text-slate-400 text-[11px] capitalize">Companion is currently: <strong>{f.mode}ing</strong></span>
                    </div>
                    <button
                      onClick={handleToggleMode}
                      className="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold uppercase rounded flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Toggle Stand</span>
                    </button>
                  </div>

                  <div className="border-t border-slate-800/80 pt-2 flex flex-col gap-2">
                    <button
                      id="ask-companion-advice-btn"
                      onClick={handleAskAdvice}
                      className="w-full py-1.5 bg-indigo-900/40 hover:bg-indigo-800/50 border border-indigo-700/60 text-indigo-200 font-bold text-[10.5px] uppercase tracking-wide rounded flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-xs"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Ask Tactical Advice</span>
                    </button>

                    {activeAdvice && (
                      <div className="bg-indigo-950/60 border border-indigo-800/70 p-2.5 rounded-lg text-[11px] text-indigo-100 italic leading-relaxed animate-in fade-in duration-150">
                        {activeAdvice}
                      </div>
                    )}
                  </div>
                </div>

                {/* Active Gear Slot card */}
                <div className="bg-slate-950/40 p-4 border border-slate-850 rounded-lg space-y-2 text-xs">
                  <span className="font-bold text-[9px] text-slate-500 uppercase tracking-wider block">Equipped Retainer Slots</span>
                  
                  {/* Weapon slot */}
                  <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-2 rounded">
                    <div className="flex flex-col text-left">
                      <span className="text-[9px] text-slate-500">Left-Hand Weapon:</span>
                      <span className="font-bold text-slate-200" style={{ color: f.equipment.weapon?.color }}>{f.equipment.weapon?.name || 'Default Strike'}</span>
                    </div>
                    {f.equipment.weapon && (
                      <button 
                        onClick={() => handleUnequipFollower('weapon')}
                        className="text-[9px] bg-red-950/20 border border-red-900 text-red-400 font-bold px-2 py-0.5 rounded cursor-pointer"
                      >
                        Unequip
                      </button>
                    )}
                  </div>

                  {/* Armor slot */}
                  <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-2 rounded">
                    <div className="flex flex-col text-left">
                      <span className="text-[9px] text-slate-500">Worn Armor Set:</span>
                      <span className="font-bold text-slate-200" style={{ color: f.equipment.armor?.color }}>{f.equipment.armor?.name || 'Standard Jerkin'}</span>
                    </div>
                    {f.equipment.armor && (
                      <button 
                        onClick={() => handleUnequipFollower('armor')}
                        className="text-[9px] bg-red-950/20 border border-red-900 text-red-400 font-bold px-2 py-0.5 rounded cursor-pointer"
                      >
                        Unequip
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

          </div>

          {/* Col 2: Inventory Transfer */}
          <div className="space-y-4">
            
            {/* Follower Bag Pack / Luggage Interior */}
            <div className="bg-slate-950/40 p-3.5 border border-slate-850 rounded-lg space-y-2 flex flex-col min-h-[160px] max-h-56 overflow-y-auto text-xs">
              <span className="font-bold text-[9px] text-slate-400 uppercase tracking-widest border-b border-slate-800 pb-1 flex justify-between items-center">
                <span className="inline-flex items-center gap-1">
                  {isLuggage ? <LuggageIcon size={13} /> : '🎒'}
                  <span>{isLuggage ? 'Interior Storage' : 'Retainer Bag'}</span>
                </span>
                <span>
                  {isLuggage
                    ? `${luggageUsedWeight.toFixed(1)} / ${luggageMaxWeight.toFixed(1)} st (${f.inventory.length} items)`
                    : `${folUsedWeight.toFixed(1)} / ${folMaxWeight.toFixed(1)} kg (${f.inventory.length} items)`}
                </span>
              </span>

              <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
                <div
                  className={`h-full ${folUsedWeight >= folMaxWeight ? 'bg-rose-500' : 'bg-amber-500'}`}
                  style={{ width: `${Math.min(100, (folUsedWeight / Math.max(0.1, folMaxWeight)) * 100)}%` }}
                />
              </div>
              
              {f.inventory.length > 0 ? (
                <div className="space-y-2">
                  {f.inventory.map((item) => {
                    const wt = isLuggage ? calculateEquipmentWeight(item) : canFollowerCarryItem(f, item).itemWeight;
                    return (
                      <div key={item.id} className="flex justify-between items-center bg-slate-900 border border-slate-800 p-2 rounded">
                        <div className="flex flex-col text-left">
                          <span className="font-bold text-slate-200 text-[11px] leading-tight" style={{ color: item.color }}>{item.name}</span>
                          <span className="text-[9px] text-slate-400 font-mono">
                            {item.type === 'weapon' ? `ATK: +${item.damage}` : `DEF: +${item.defense}`}
                            {` • ${wt.toFixed(1)} ${isLuggage ? 'st' : 'kg'}`}
                          </span>
                        </div>
                        <div className="flex gap-1">
                          {!isLuggage && (
                            <button
                              onClick={() => handleEquipFollower(item)}
                              className="px-2 py-0.5 bg-blue-950/30 border border-blue-900 text-blue-400 font-bold text-[9px] rounded cursor-pointer hover:bg-blue-900/30"
                            >
                              Equip
                            </button>
                          )}
                          <button
                            onClick={() => handleTakeItem(item)}
                            className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[9px] rounded cursor-pointer"
                          >
                            Take
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[11.5px] text-slate-600 italic py-6 text-center my-auto">
                  {isLuggage
                    ? `The Luggage is empty. Store up to ${luggageMaxWeight.toFixed(1)} st of armor & weapons.`
                    : 'Follower bag is empty. Give them weapons/armors.'}
                </div>
              )}
            </div>

            {/* Rations & Potions Pouch (Non-Luggage Followers) */}
            {!isLuggage && (() => {
              const carriedConsumables = FOLLOWER_CONSUMABLE_IDS.filter(
                (id) => (f.consumables?.[id] || 0) > 0
              );
              const playerConsumables = FOLLOWER_CONSUMABLE_IDS.filter(
                (id) => (gameState.inventoryMaterials?.[id] || 0) > 0
              );
              return (
                <div className="bg-slate-950/40 p-3.5 border border-slate-850 rounded-lg space-y-2.5 text-xs">
                  <div className="flex justify-between items-center border-b border-slate-800 pb-1">
                    <span className="font-bold text-[9px] text-emerald-300 uppercase tracking-widest">
                      🧪 Rations &amp; Potions Pouch
                    </span>
                    <span className="text-[9px] font-mono text-slate-400">
                      Auto-uses at &le;45% HP
                    </span>
                  </div>

                  {carriedConsumables.length > 0 ? (
                    <div className="space-y-1.5 max-h-32 overflow-y-auto">
                      {carriedConsumables.map((id) => {
                        const def = FOLLOWER_CONSUMABLES[id];
                        const qty = f.consumables?.[id] || 0;
                        const canUseNow = f.hp > 0 && f.hp < f.maxHp;
                        return (
                          <div key={id} className="flex justify-between items-center bg-slate-900 border border-slate-800 px-2 py-1.5 rounded">
                            <div className="flex flex-col">
                              <span className="font-bold text-slate-200 text-[10.5px]">
                                {def.emoji} {def.name} <span className="text-amber-300">×{qty}</span>
                              </span>
                              <span className="text-[9px] text-slate-400 font-mono">
                                {def.healPercent ? 'Full HP' : `+${def.healAmount} HP`} • {getMaterialUnitWeight(id).toFixed(2)} kg
                              </span>
                            </div>
                            <div className="flex gap-1">
                              <button
                                onClick={() => handleUseFollowerConsumable(id)}
                                disabled={!canUseNow}
                                className="px-2 py-0.5 bg-rose-950/40 border border-rose-800/60 text-rose-300 font-bold text-[9px] rounded cursor-pointer hover:bg-rose-900/50 disabled:opacity-35 disabled:cursor-not-allowed"
                              >
                                Use
                              </button>
                              <button
                                onClick={() => handleTakeConsumable(id)}
                                className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[9px] rounded cursor-pointer"
                              >
                                Take 1
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-[10.5px] text-slate-500 italic py-1.5 text-center">
                      No healing potions or food rations carried yet.
                    </div>
                  )}

                  {playerConsumables.length > 0 && (
                    <div className="border-t border-slate-800/80 pt-2 space-y-1.5 max-h-32 overflow-y-auto">
                      <span className="text-[9px] font-mono uppercase text-slate-500 block">
                        Give from your pack:
                      </span>
                      {playerConsumables.map((id) => {
                        const def = FOLLOWER_CONSUMABLES[id];
                        const playerQty = gameState.inventoryMaterials?.[id] || 0;
                        const wt = getMaterialUnitWeight(id);
                        const wCheck = canFollowerCarryWeight(f, wt);
                        return (
                          <div key={id} className="flex justify-between items-center bg-slate-900/60 border border-slate-850 px-2 py-1 rounded">
                            <span className="text-[10px] text-slate-300 truncate pr-2">
                              {def.emoji} {def.name} ({playerQty}) • {wt.toFixed(2)} kg
                            </span>
                            <button
                              onClick={() => handleGiveConsumable(id)}
                              disabled={!wCheck.allowed}
                              className={`px-2 py-0.5 font-bold text-[9px] rounded shrink-0 ${
                                !wCheck.allowed
                                  ? 'bg-slate-900 border border-slate-800 text-slate-600 cursor-not-allowed'
                                  : 'bg-emerald-950/40 border border-emerald-800 text-emerald-300 cursor-pointer hover:bg-emerald-900/50'
                              }`}
                            >
                              {!wCheck.allowed ? 'Too Heavy' : 'Give 1'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Player Bag Selection */}
            <div className="bg-slate-950/40 p-3.5 border border-slate-850 rounded-lg space-y-2 flex flex-col min-h-[160px] max-h-56 overflow-y-auto text-xs">
              <span className="font-bold text-[9px] text-slate-400 uppercase tracking-widest border-b border-slate-800 pb-1 flex justify-between">
                <span>🧳 Your Loot Stash</span>
                <span>{gameState.equipmentInventory.length} items</span>
              </span>

              {gameState.equipmentInventory.length > 0 ? (
                <div className="space-y-2">
                  {gameState.equipmentInventory.map((item) => {
                    const luggageCheck = isLuggage ? canLuggageStoreItem(f, item) : null;
                    const folWeightCheck = !isLuggage ? canFollowerCarryItem(f, item) : null;
                    const blockedByWeight = luggageCheck
                      ? !luggageCheck.allowed
                      : folWeightCheck
                      ? !folWeightCheck.allowed
                      : false;
                    const itemWt = luggageCheck ? luggageCheck.itemWeight : (folWeightCheck?.itemWeight || 0);
                    return (
                      <div key={item.id} className="flex justify-between items-center bg-slate-900/50 border border-slate-850 p-2 rounded">
                        <div className="flex flex-col text-left">
                          <span className="font-bold text-slate-200 text-[11px] leading-tight" style={{ color: item.color }}>{item.name}</span>
                          <span className="text-[9px] text-slate-500 font-mono">
                            {item.type === 'weapon' ? `ATK: +${item.damage}` : `DEF: +${item.defense}`}
                            {` • ${itemWt.toFixed(1)} ${isLuggage ? 'st' : 'kg'}`}
                          </span>
                        </div>
                        <button
                          onClick={() => handleGiveItem(item)}
                          disabled={blockedByWeight}
                          className={`px-2 py-0.5 font-bold text-[9px] rounded ${
                            blockedByWeight
                              ? 'bg-slate-900 border border-slate-800 text-slate-600 cursor-not-allowed'
                              : 'bg-emerald-950/30 border border-emerald-900 text-emerald-400 cursor-pointer hover:font-black hover:bg-emerald-900/30'
                          }`}
                        >
                          {blockedByWeight ? 'Too Heavy' : isLuggage ? 'Store' : 'Give Item'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[11.5px] text-slate-600 italic py-6 text-center my-auto">No equipment items in your loot stash.</div>
              )}
            </div>

          </div>

        </div>

        {/* Footer */}
        <div className="border-t border-slate-850 p-4 bg-slate-950/40 text-[10px] text-slate-500 text-center font-mono">
          {isLuggage
            ? 'The Luggage cannot die — any stored gear & gold stay safe inside forever.'
            : 'Items transferred drop on their corpse if they fall in dungeons.'}
        </div>

      </div>
    </div>
  );
}
