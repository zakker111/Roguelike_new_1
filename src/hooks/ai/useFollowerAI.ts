import { Enemy, EnemyState } from '../../types';
import { LEVEL_WIDTH, LEVEL_HEIGHT } from '../../utils/gameUtils';
import { getNextStepTowards, hasLineOfSight, isTileWalkableForEntity } from '../../utils/ai';
import { incrementDefeatedEnemyCount } from '../../utils/bestiary';
import {
  isLuggageFollower,
  LUGGAGE_LOW_HP_RATIO,
  LUGGAGE_PLAYER_DEFEND_HP_RATIO,
  LUGGAGE_RECOVER_HP_RATIO,
} from '../../utils/luggageCompanion';
import { FollowerAIParams, FollowerActionResult } from './types';
import { nextRunInt, runChance } from '../../engine/rules/DeterministicRng';

function safeDispatchEffect(detail: any) {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    const ev = new CustomEvent('spawn-game-effect', { detail });
    window.dispatchEvent(ev);
  }
}

function safeDispatchProjectile(detail: any) {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    const ev = new CustomEvent('spawn-projectile', { detail });
    window.dispatchEvent(ev);
  }
}

export function processFollowerTurn(params: FollowerAIParams): FollowerActionResult {
  const {
    i,
    px,
    py,
    prev,
    nextGuardsHostile,
    nextEnemies,
    updatedEnemiesList,
    updatedStats,
    staticLogs,
    playSound,
    applyDamageToEnemy,
  } = params;

  let e = { ...params.e };
  let nextDefeatedCounts = { ...params.nextDefeatedCounts };

  // Determine follower attack range based on equipped equipment / tags
  let followerRange = e.range || 1;
  let rangedType: 'melee' | 'bow' | 'magic' | 'spear' = 'melee';
  const folNameLower = (e.name || '').toLowerCase();

  const isArto = folNameLower.includes('arto') || folNameLower.includes('berserker');
  const isArcher = folNameLower.includes('archer') || folNameLower.includes('ranger') || folNameLower.includes('hunter') || folNameLower.includes('marksman') || folNameLower.includes('bow');
  const isMage = folNameLower.includes('mage') || folNameLower.includes('wizard') || folNameLower.includes('sorcerer') || folNameLower.includes('warlock') || folNameLower.includes('druid') || folNameLower.includes('cleric');
  const isSpearman = folNameLower.includes('spear') || folNameLower.includes('pikeman') || folNameLower.includes('halberd') || folNameLower.includes('lancer');
  const isCat = folNameLower.includes('cat') || e.char === '🐈' || folNameLower.includes('jekku') || folNameLower.includes('pulla') || folNameLower.includes('alli') || folNameLower.includes('leevi');
  const isThiefOrRogue = folNameLower.includes('thief') || folNameLower.includes('rogue') || folNameLower.includes('scout') || folNameLower.includes('assassin');

  // Check commanded companion mode (follow vs wait/hold ground)
  const linkedFollower = prev.followers?.find((f) => f && (f.id === e.followerId || (Boolean(e.id) && Boolean(f.id) && e.id.includes(f.id))));
  const isLuggage = isLuggageFollower(e) || isLuggageFollower(linkedFollower);
  const isWaitMode = !isLuggage && linkedFollower?.mode === 'wait';

  // Dedicated Luggage AI: immortal, flees when low HP, only attacks if player is low HP, sometimes wanders off & returns
  if (isLuggage) {
    e.hp = Math.max(1, e.hp);
    const maxHp = Math.max(1, e.maxHp || 140);
    const hpRatio = e.hp / maxHp;
    const playerMaxHp = Math.max(1, prev.playerStats?.maxHp ?? 100);
    const playerHp = prev.playerStats?.hp ?? playerMaxHp;
    const playerIsLowHp = playerHp <= Math.max(1, Math.floor(playerMaxHp * LUGGAGE_PLAYER_DEFEND_HP_RATIO));
    const mapW = prev.map?.[0]?.length || LEVEL_WIDTH;
    const mapH = prev.map?.length || LEVEL_HEIGHT;
    const distToPlayer = Math.abs(px - e.x) + Math.abs(py - e.y);

    // Find nearest hostile target
    let nearestHostile: Enemy | null = null;
    let minHostileDist = 999;
    for (let targetIdx = 0; targetIdx < nextEnemies.length; targetIdx++) {
      if (targetIdx === i) continue;
      const target = nextEnemies[targetIdx];
      if (target.hp > 0 && !target.isFollower && (!target.isTownGuard || nextGuardsHostile)) {
        const d = Math.abs(target.x - e.x) + Math.abs(target.y - e.y);
        if (d < minHostileDist) {
          minHostileDist = d;
          nearestHostile = target;
        }
      }
    }

    if (hpRatio <= LUGGAGE_LOW_HP_RATIO) {
      e.state = EnemyState.Retreating;
      e.luggageWanderTurns = 0;
    } else if (e.state === EnemyState.Retreating && hpRatio >= LUGGAGE_RECOVER_HP_RATIO) {
      e.state = EnemyState.Chasing;
      if ((prev.visible[e.y]?.[e.x] ?? false) || (prev.visible[py]?.[px] ?? false)) {
        staticLogs.push(`🧳✨ [LUGGAGE RECOVERED]: Having caught its breath behind a shrub, The Luggage trots eagerly back to your side!`);
      }
    }

    // Regenerate slowly when out of immediate melee or fleeing
    if (e.hp < maxHp && (!nearestHostile || minHostileDist > 1 || e.state === EnemyState.Retreating)) {
      e.hp = Math.min(maxHp, e.hp + (e.state === EnemyState.Retreating ? 4 : 2));
    }

    let attackedWhileProtecting = false;
    if (e.state !== EnemyState.Retreating && playerIsLowHp && nearestHostile) {
      e.luggageWanderTurns = 0;
      const dx = Math.abs(nearestHostile.x - e.x);
      const dy = Math.abs(nearestHostile.y - e.y);
      if (dx <= 1 && dy <= 1 && (dx > 0 || dy > 0)) {
        const luggageDmg = Math.max(4, (e.atk || 18) - Math.floor((nearestHostile.def || 0) * 0.5));
        const isKilled = applyDamageToEnemy(nearestHostile, luggageDmg);
        const isVisible = (prev.visible[nearestHostile.y]?.[nearestHostile.x] ?? false) || (prev.visible[e.y]?.[e.x] ?? false);
        if (isVisible) {
          staticLogs.push(
            `🧳💢 [SAPIENT FURY]: Seeing you critically injured, The Luggage unhinges its brass-bound lid and savagely chomps ${nearestHostile.name} for ${luggageDmg} damage!`
          );
          playSound('heavy_hit', { x: nearestHostile.x, y: nearestHostile.y, playerX: px, playerY: py });
          safeDispatchEffect({ x: nearestHostile.x, y: nearestHostile.y, sourceX: e.x, sourceY: e.y, text: `🧳 -${luggageDmg}`, type: 'crit' });
        }
        if (isKilled) {
          if (isVisible) {
            staticLogs.push(`🧳😋 [CHEST DEVOURED]: The Luggage swallows ${nearestHostile.name} whole and burps a single tarnished button.`);
          }
          nextDefeatedCounts = incrementDefeatedEnemyCount(nextDefeatedCounts, nearestHostile.name, nearestHostile.type, !!nearestHostile.isBoss);
        }
        attackedWhileProtecting = true;
      }
    }

    if (!attackedWhileProtecting) {
      e.luggageWanderCooldown = Math.max(0, (e.luggageWanderCooldown ?? 18) - 1);

      // Start a whimsical wander-off errand occasionally when calm and player is healthy
      if (
        e.state !== EnemyState.Retreating &&
        !playerIsLowHp &&
        (e.luggageWanderTurns ?? 0) <= 0 &&
        (e.luggageWanderCooldown ?? 0) <= 0 &&
        distToPlayer <= 5 &&
        !nearestHostile &&
        runChance(0.045)
      ) {
        e.luggageWanderTurns = nextRunInt(5, 8);
        e.luggageWanderCooldown = 28;
        if ((prev.visible[e.y]?.[e.x] ?? false) || (prev.visible[py]?.[px] ?? false)) {
          staticLogs.push(`🧳🐾 [LUGGAGE WANDERS]: The Luggage suddenly snaps its lid indignantly and scurries off on its own mysterious chest business!`);
        }
      }

      if (e.state === EnemyState.Retreating && nearestHostile) {
        const dirX = Math.sign(e.x - nearestHostile.x) || (px > e.x ? 1 : -1);
        const dirY = Math.sign(e.y - nearestHostile.y) || (py > e.y ? 1 : -1);
        const fleeCandidates = [
          { x: e.x + dirX, y: e.y + dirY },
          { x: e.x + dirX, y: e.y },
          { x: e.x, y: e.y + dirY },
        ];
        for (const cand of fleeCandidates) {
          if (cand.x >= 0 && cand.x < mapW && cand.y >= 0 && cand.y < mapH && (cand.x !== px || cand.y !== py)) {
            const isWalkable = isTileWalkableForEntity(prev.map[cand.y]?.[cand.x], { canOpenDoors: true });
            const isOccupied = updatedEnemiesList.some(o => o.x === cand.x && o.y === cand.y) ||
                               nextEnemies.some((o, idx) => idx > i && o.x === cand.x && o.y === cand.y);
            if (isWalkable && !isOccupied) {
              e.x = cand.x;
              e.y = cand.y;
              break;
            }
          }
        }
      } else if ((e.luggageWanderTurns ?? 0) > 0 && !playerIsLowHp) {
        e.luggageWanderTurns = (e.luggageWanderTurns ?? 1) - 1;
        const wanderOffsets = [
          { dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 },
          { dx: 1, dy: 1 }, { dx: -1, dy: 1 }, { dx: 1, dy: -1 }, { dx: -1, dy: -1 },
        ];
        for (let k = wanderOffsets.length - 1; k > 0; k--) {
          const swapIdx = nextRunInt(0, k);
          const tmp = wanderOffsets[k];
          wanderOffsets[k] = wanderOffsets[swapIdx];
          wanderOffsets[swapIdx] = tmp;
        }

        for (const off of wanderOffsets) {
          const cx = e.x + off.dx;
          const cy = e.y + off.dy;
          if (cx >= 1 && cx < mapW - 1 && cy >= 1 && cy < mapH - 1 && (cx !== px || cy !== py)) {
            const isWalkable = isTileWalkableForEntity(prev.map[cy]?.[cx], { canOpenDoors: false });
            const isOccupied = updatedEnemiesList.some(o => o.x === cx && o.y === cy) ||
                               nextEnemies.some((o, idx) => idx > i && o.x === cx && o.y === cy);
            if (isWalkable && !isOccupied) {
              e.x = cx;
              e.y = cy;
              break;
            }
          }
        }

        if (e.luggageWanderTurns === 0 && ((prev.visible[e.y]?.[e.x] ?? false) || (prev.visible[py]?.[px] ?? false))) {
          staticLogs.push(`🧳💨 [LUGGAGE RETURNS]: Its mysterious errands complete, The Luggage comes bustling back toward you on dozens of pattering feet!`);
        }
      } else if (playerIsLowHp && nearestHostile && minHostileDist <= 8) {
        const nextStep = getNextStepTowards(e.x, e.y, nearestHostile.x, nearestHostile.y, prev.map, true, updatedEnemiesList);
        if (nextStep && (nextStep.x !== px || nextStep.y !== py)) {
          const blocked = updatedEnemiesList.some(o => o.x === nextStep.x && o.y === nextStep.y) ||
                          nextEnemies.some((o, idx) => idx > i && o.x === nextStep.x && o.y === nextStep.y);
          if (!blocked && isTileWalkableForEntity(prev.map[nextStep.y]?.[nextStep.x], { canOpenDoors: true })) {
            e.x = nextStep.x;
            e.y = nextStep.y;
          }
        }
      } else if (distToPlayer >= 12) {
        const offsets = [
          { dx: 0, dy: 1 }, { dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: -1 },
          { dx: 1, dy: 1 }, { dx: -1, dy: -1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 }
        ];
        for (const off of offsets) {
          const cx = px + off.dx;
          const cy = py + off.dy;
          if (cx >= 0 && cx < mapW && cy >= 0 && cy < mapH) {
            const isWalkable = isTileWalkableForEntity(prev.map[cy]?.[cx], { canOpenDoors: true });
            const isOccupied = updatedEnemiesList.some(other => other.x === cx && other.y === cy) ||
                               nextEnemies.some((other, idx) => idx > i && other.x === cx && other.y === cy);
            if (isWalkable && !isOccupied) {
              e.x = cx;
              e.y = cy;
              safeDispatchEffect({ x: cx, y: cy, text: `🧳 Patter-patter!`, type: 'heal' });
              break;
            }
          }
        }
      } else if (distToPlayer > 1) {
        const nextStep = getNextStepTowards(e.x, e.y, px, py, prev.map, true, updatedEnemiesList);
        if (nextStep && (nextStep.x !== px || nextStep.y !== py)) {
          const blocked = updatedEnemiesList.some(o => o.x === nextStep.x && o.y === nextStep.y) ||
                          nextEnemies.some((o, idx) => idx > i && o.x === nextStep.x && o.y === nextStep.y);
          if (!blocked && isTileWalkableForEntity(prev.map[nextStep.y]?.[nextStep.x], { canOpenDoors: true })) {
            e.x = nextStep.x;
            e.y = nextStep.y;
          }
        }
      }
    }

    return {
      e,
      nextDefeatedCounts
    };
  }

  // Follower health & personality fleeing evaluation
  const hpRatio = e.maxHp > 0 ? e.hp / e.maxHp : 1.0;
  const isFleeing = (isCat && hpRatio < 0.5) || (isThiefOrRogue && hpRatio < 0.4) || (isArto ? hpRatio < 0.15 : hpRatio < 0.25);

  if (isFleeing) {
    e.state = EnemyState.Retreating;
  } else if (e.state === EnemyState.Retreating && hpRatio >= 0.6) {
    e.state = EnemyState.Chasing;
  }

  if (folNameLower.includes('alli')) {
    followerRange = Math.max(followerRange, 3);
    rangedType = 'magic';
  } else if (isArcher) {
    followerRange = Math.max(followerRange, 5);
    rangedType = 'bow';
  } else if (isMage) {
    followerRange = Math.max(followerRange, 4);
    rangedType = 'magic';
  } else if (isSpearman) {
    followerRange = Math.max(followerRange, 2);
    rangedType = 'spear';
  }

  // Find nearest hostile target
  let nearestTarget: Enemy | null = null;
  let minTargetDist = 999;

  for (let targetIdx = 0; targetIdx < nextEnemies.length; targetIdx++) {
    if (targetIdx === i) continue;
    const target = nextEnemies[targetIdx];
    if (target.hp > 0 && !target.isFollower && (!target.isTownGuard || nextGuardsHostile)) {
      const d = Math.abs(target.x - e.x) + Math.abs(target.y - e.y);
      if (d < minTargetDist) {
        minTargetDist = d;
        nearestTarget = target;
      }
    }
  }

  let attackedEnemy = false;
  if (nearestTarget) {
    const target = nearestTarget;
    const dx = Math.abs(target.x - e.x);
    const dy = Math.abs(target.y - e.y);
    const inRange = followerRange === 1 
      ? (dx <= 1 && dy <= 1 && (dx > 0 || dy > 0))
      : (dx <= followerRange && dy <= followerRange && (dx > 0 || dy > 0));

    if (inRange) {
      const canAttack = followerRange === 1 || hasLineOfSight(e.x, e.y, target.x, target.y, prev.map);
      if (canAttack) {
        let followerDmg = Math.max(1, e.atk - (target.def || 0));
        
        // Relic Synergy: Crown of Command boosts companion damage by +35%
        if (updatedStats.relics?.includes('crown_of_command')) {
          followerDmg = Math.round(followerDmg * 1.35);
        }

        // Strength Berserker: Arto delivers heavy crushing strikes (+25% damage)
        if (isArto) {
          followerDmg = Math.round(followerDmg * 1.25);
        }

        // Apply critical strike chance to companions based on player Luck
        const isFolCrit = runChance(0.15);
        if (isFolCrit) {
          followerDmg = Math.round(followerDmg * 1.5);
        }

        const isKilled = applyDamageToEnemy(target, followerDmg);
        const isActionVisible = (prev.visible[target.y]?.[target.x] ?? false) || (prev.visible[e.y]?.[e.x] ?? false);

        if (isActionVisible) {
          if (rangedType === 'bow') {
            staticLogs.push(`🏹 [COMPANION RANGED]: ${e.name} shoots an arrow at ${target.name} for ${followerDmg} damage!`);
            playSound('arrow', { x: target.x, y: target.y, playerX: px, playerY: py });
            safeDispatchProjectile({
              startX: e.x,
              startY: e.y,
              targetX: target.x,
              targetY: target.y,
              color: '#d97706',
              projectileType: 'arrow',
              impactText: `-${followerDmg}`,
              impactType: isFolCrit ? 'crit' : 'dmg',
            });
          } else if (rangedType === 'magic') {
            const isAlli = folNameLower.includes('alli');
            staticLogs.push(
              isAlli
                ? `✨ [MYSTICAL CAT]: ${e.name} casts a silver moonlight bolt at ${target.name} for ${followerDmg} damage!`
                : `✨ [COMPANION SPELL]: ${e.name} launches an elemental bolt at ${target.name} for ${followerDmg} damage!`
            );
            playSound('spell', { x: target.x, y: target.y, playerX: px, playerY: py });
            safeDispatchProjectile({
              startX: e.x,
              startY: e.y,
              targetX: target.x,
              targetY: target.y,
              color: isAlli ? '#e2e8f0' : '#38bdf8',
              projectileType: isAlli ? 'spell_orb' : 'magic_staff',
              impactText: `-${followerDmg}`,
              impactType: isFolCrit ? 'crit' : 'dmg',
            });
          } else if (rangedType === 'spear') {
            staticLogs.push(`🔱 [COMPANION REACH]: ${e.name} thrusts their spear at ${target.name} for ${followerDmg} damage!`);
            playSound('slash', { x: target.x, y: target.y, playerX: px, playerY: py });
            safeDispatchEffect({ x: target.x, y: target.y, sourceX: e.x, sourceY: e.y, text: `-${followerDmg}`, type: isFolCrit ? 'crit' : 'dmg' });
          } else if (isCat) {
            const isLeevi = folNameLower.includes('leevi');
            const isJekku = folNameLower.includes('jekku');
            staticLogs.push(
              isLeevi
                ? `🐾 [BATTLE CAT]: ${e.name} unleashes razor-sharp claws on ${target.name} for ${followerDmg} damage!`
                : isJekku
                ? `🐾 [TRICKSTER CAT]: ${e.name} playfully pounces and scratches ${target.name} for ${followerDmg} damage!`
                : `🐾 [FELINE ATTACK]: ${e.name} swipes fiercely at ${target.name} for ${followerDmg} damage!`
            );
            playSound('slash', { x: target.x, y: target.y, playerX: px, playerY: py });
            safeDispatchEffect({ x: target.x, y: target.y, sourceX: e.x, sourceY: e.y, text: `-${followerDmg}`, type: isFolCrit ? 'crit' : 'dmg' });
          } else if (isArto) {
            staticLogs.push(
              isFolCrit
                ? `💥🪓 [TITANIC CLEAVE]: ${e.name} brutally cleaves ${target.name} with overwhelming brute force for ${followerDmg} critical damage!`
                : `🪓 [BERSERKER CLEAVE]: ${e.name} strikes ${target.name} with a colossal battleaxe swing for ${followerDmg} damage!`
            );
            playSound('heavy_hit', { x: target.x, y: target.y, playerX: px, playerY: py });
            safeDispatchEffect({ x: target.x, y: target.y, sourceX: e.x, sourceY: e.y, text: `💥 -${followerDmg}`, type: isFolCrit ? 'crit' : 'dmg' });
          } else {
            staticLogs.push(`🛡️ [COMPANION]: ${e.name} strikes ${target.name} for ${followerDmg} damage!`);
            playSound('slash', { x: target.x, y: target.y, playerX: px, playerY: py });
            safeDispatchEffect({ x: target.x, y: target.y, sourceX: e.x, sourceY: e.y, text: `-${followerDmg}`, type: isFolCrit ? 'crit' : 'dmg' });
          }
        }

        attackedEnemy = true;
        if (isKilled) {
          if (isActionVisible) {
            staticLogs.push(`☠️ [COMPANION KILL]: ${e.name} defeated ${target.name}!`);
          }
          nextDefeatedCounts = incrementDefeatedEnemyCount(nextDefeatedCounts, target.name, target.type, !!target.isBoss);
        }
      }
    }
  }

  // Follower Movement Logic
  if (!attackedEnemy) {
    const mapW = prev.map?.[0]?.length || LEVEL_WIDTH;
    const mapH = prev.map?.length || LEVEL_HEIGHT;
    const distToPlayer = Math.abs(px - e.x) + Math.abs(py - e.y);
    let targetX = px;
    let targetY = py;

    if (isFleeing && nearestTarget) {
      // Flee away from hostile enemy towards player's rear / safety
      const dirX = Math.sign(e.x - nearestTarget.x);
      const dirY = Math.sign(e.y - nearestTarget.y);
      targetX = Math.max(0, Math.min(mapW - 1, e.x + (dirX !== 0 ? dirX * 3 : (px > e.x ? 2 : -2))));
      targetY = Math.max(0, Math.min(mapH - 1, e.y + (dirY !== 0 ? dirY * 3 : (py > e.y ? 2 : -2))));

      if (runChance(0.25) && ((prev.visible[e.y]?.[e.x] ?? false) || (prev.visible[py]?.[px] ?? false))) {
        if (isCat) {
          staticLogs.push(`🐾 [COMPANION FLEEING]: ${e.name} hisses in terror and scurries away! (${e.hp}/${e.maxHp} HP)`);
        } else if (isThiefOrRogue) {
          staticLogs.push(`🗡️ [COMPANION RETREAT]: ${e.name}: "Disengaging, taking cover!" (${e.hp}/${e.maxHp} HP)`);
        } else {
          staticLogs.push(`🛡️ [COMPANION RETREAT]: ${e.name} is critically wounded (${e.hp}/${e.maxHp} HP) and falls back!`);
        }
      }
    } else if (nearestTarget && minTargetDist <= 8 && distToPlayer <= 10) {
      if (followerRange > 1) {
        if (minTargetDist < 2) {
          // Tactical Retreat: Back away from melee attackers to maintain optimal firing distance
          const dirX = Math.sign(e.x - nearestTarget.x);
          const dirY = Math.sign(e.y - nearestTarget.y);
          targetX = Math.max(0, Math.min(mapW - 1, e.x + dirX * 2));
          targetY = Math.max(0, Math.min(mapH - 1, e.y + dirY * 2));
        } else {
          targetX = nearestTarget.x;
          targetY = nearestTarget.y;
        }
      } else {
        targetX = nearestTarget.x;
        targetY = nearestTarget.y;
      }
    } else if (isWaitMode) {
      // Companion is commanded to Hold Ground / Wait: stay at post
      targetX = e.x;
      targetY = e.y;
    } else {
      // Stay near the player
      const offsets = [
        { dx: 0, dy: 1 }, { dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: -1 },
        { dx: 1, dy: 1 }, { dx: -1, dy: -1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 }
      ];
      let bestTile = { x: px, y: py };
      let bestDist = 999;

      for (const off of offsets) {
        const cx = px + off.dx;
        const cy = py + off.dy;
        if (cx >= 0 && cx < mapW && cy >= 0 && cy < mapH) {
          const tile = prev.map[cy]?.[cx];
          const isWalkable = isTileWalkableForEntity(tile, { canOpenDoors: true });
          if (isWalkable) {
            const d = Math.abs(cx - e.x) + Math.abs(cy - e.y);
            if (d < bestDist) {
              bestDist = d;
              bestTile = { x: cx, y: cy };
            }
          }
        }
      }
      targetX = bestTile.x;
      targetY = bestTile.y;
    }

    if (!isWaitMode && distToPlayer >= 12) {
      // Leash / Catch-up: companion fell too far behind (>11 tiles), sprint directly to adjacent safe tile
      const offsets = [
        { dx: 0, dy: 1 }, { dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: -1 },
        { dx: 1, dy: 1 }, { dx: -1, dy: -1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 }
      ];
      for (const off of offsets) {
        const cx = px + off.dx;
        const cy = py + off.dy;
        if (cx >= 0 && cx < mapW && cy >= 0 && cy < mapH) {
          const tile = prev.map[cy]?.[cx];
          const isWalkable = isTileWalkableForEntity(tile, { canOpenDoors: true });
          const isOccupied = updatedEnemiesList.some(other => other.x === cx && other.y === cy) ||
                             nextEnemies.some((other, idx) => idx > i && other.x === cx && other.y === cy);
          if (isWalkable && !isOccupied) {
            e.x = cx;
            e.y = cy;
            safeDispatchEffect({ x: cx, y: cy, text: `💨 Sprints to keep up!`, type: 'heal' });
            break;
          }
        }
      }
    } else if (!isWaitMode && (distToPlayer > 1 || (nearestTarget && minTargetDist > followerRange))) {
      const nextStep = getNextStepTowards(e.x, e.y, targetX, targetY, prev.map, true, updatedEnemiesList);
      if (nextStep && (nextStep.x !== px || nextStep.y !== py)) {
        const isTileBlockedByEnemy = updatedEnemiesList.some(other => other.x === nextStep.x && other.y === nextStep.y) ||
                                     nextEnemies.some((other, idx) => idx > i && other.x === nextStep.x && other.y === nextStep.y);
        const isTileWalkable = isTileWalkableForEntity(prev.map[nextStep.y]?.[nextStep.x], { canOpenDoors: true });
        if (!isTileBlockedByEnemy && isTileWalkable) {
          e.x = nextStep.x;
          e.y = nextStep.y;
        }
      } else if (!nextStep && distToPlayer > 2) {
        // Fallback greedy step towards target when BFS fails on long distances
        const dirX = Math.sign(targetX - e.x);
        const dirY = Math.sign(targetY - e.y);
        const candidates = [
          { x: e.x + dirX, y: e.y },
          { x: e.x, y: e.y + dirY },
          { x: e.x + dirX, y: e.y + dirY }
        ];
        for (const cand of candidates) {
          if (cand.x >= 0 && cand.x < mapW && cand.y >= 0 && cand.y < mapH && (cand.x !== px || cand.y !== py)) {
            const isWalkable = isTileWalkableForEntity(prev.map[cand.y]?.[cand.x], { canOpenDoors: true });
            const isOccupied = updatedEnemiesList.some(o => o.x === cand.x && o.y === cand.y) ||
                               nextEnemies.some((o, idx) => idx > i && o.x === cand.x && o.y === cand.y);
            if (isWalkable && !isOccupied) {
              e.x = cand.x;
              e.y = cand.y;
              break;
            }
          }
        }
      }
    }
  }

  return {
    e,
    nextDefeatedCounts
  };
}
