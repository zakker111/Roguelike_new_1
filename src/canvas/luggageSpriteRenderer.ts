/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Procedural 2D canvas sprite for The Luggage:
 * A brass-bound mahogany chest scurrying on many tiny animated legs.
 */
export function renderLuggageSprite(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  tileSize: number,
  options: {
    isBoss?: boolean;
    isFleeing?: boolean;
    isEnraged?: boolean;
    isMoving?: boolean;
    animationTick?: number;
  } = {}
): void {
  const { isBoss = false, isFleeing = false, isEnraged = false } = options;
  const now = typeof performance !== 'undefined' ? performance.now() : (options.animationTick || 0) * 16;
  const stepPhase = (now / (isFleeing ? 75 : 130)) % (Math.PI * 2);

  const cx = rx + tileSize / 2;
  const cy = ry + tileSize / 2;
  const s = tileSize / 28; // Reference unit based on 28px tile

  ctx.save();

  // Soft ground shadow beneath the scurrying feet
  ctx.fillStyle = isBoss ? 'rgba(127, 29, 29, 0.45)' : 'rgba(15, 23, 42, 0.45)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 9.2 * s, 9.5 * s, 2.4 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle bounce while trotting
  const bounceY = Math.sin(stepPhase * 2) * (isFleeing ? 1.8 : 0.9) * s;
  ctx.translate(cx, cy + bounceY);

  // 1. Many little pale legs underneath (8 visible animated tiny feet)
  const legCount = 8;
  const legSpread = 16 * s;
  const baseLegY = 5.5 * s;
  ctx.lineWidth = Math.max(1.2, 1.4 * s);
  ctx.lineCap = 'round';
  for (let i = 0; i < legCount; i++) {
    const t = i / (legCount - 1);
    const lx = -legSpread * 0.5 + t * legSpread;
    const kick = Math.sin(stepPhase + i * 1.15) * (isFleeing ? 3.2 : 1.8) * s;
    const footY = baseLegY + 3.2 * s + Math.cos(stepPhase + i * 1.3) * 1.1 * s;

    ctx.strokeStyle = '#fde68a';
    ctx.beginPath();
    ctx.moveTo(lx, baseLegY);
    ctx.lineTo(lx + kick * 0.6, footY);
    ctx.stroke();

    // Tiny pale foot tip
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(lx + kick * 0.65, footY, 1.1 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Mahogany Sapient Pearwood Chest Body
  const boxW = 19 * s;
  const boxH = 12 * s;
  const boxX = -boxW / 2;
  const boxY = -boxH / 2 - 1 * s;

  // Lower trunk
  ctx.fillStyle = '#78350f';
  ctx.fillRect(boxX, boxY + 4 * s, boxW, boxH - 4 * s);

  // Arched lid
  const lidOpenLift = isBoss || isEnraged ? -2.2 * s : 0;
  ctx.fillStyle = '#92400e';
  ctx.fillRect(boxX - 0.5 * s, boxY + lidOpenLift, boxW + 1 * s, 5 * s);

  // Snapping lid teeth when angry boss or defending player
  if (isBoss || isEnraged) {
    ctx.fillStyle = '#fef9c3';
    for (let t = 0; t < 5; t++) {
      const tx = boxX + 2.2 * s + t * 3.4 * s;
      ctx.beginPath();
      ctx.moveTo(tx, boxY + 4.8 * s + lidOpenLift);
      ctx.lineTo(tx + 1.1 * s, boxY + 6.8 * s + lidOpenLift);
      ctx.lineTo(tx + 2.2 * s, boxY + 4.8 * s + lidOpenLift);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Brass straps & corner fittings
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(boxX + 2.2 * s, boxY + lidOpenLift, 1.8 * s, boxH - lidOpenLift);
  ctx.fillRect(boxX + boxW - 4 * s, boxY + lidOpenLift, 1.8 * s, boxH - lidOpenLift);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = Math.max(1, 1.1 * s);
  ctx.strokeRect(boxX, boxY + lidOpenLift, boxW, boxH - lidOpenLift);

  // Central brass keyhole / clasp
  ctx.fillStyle = isBoss ? '#ef4444' : '#fde047';
  ctx.fillRect(-1.8 * s, boxY + 3.8 * s + lidOpenLift * 0.5, 3.6 * s, 3.2 * s);
  ctx.fillStyle = '#1c1917';
  ctx.beginPath();
  ctx.arc(0, boxY + 5.2 * s + lidOpenLift * 0.5, 0.7 * s, 0, Math.PI * 2);
  ctx.fill();

  // Angry glowing eyes when boss or furiously defending
  if (isBoss || isEnraged) {
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(-3.5 * s, boxY + 2.2 * s + lidOpenLift, 1.1 * s, 0, Math.PI * 2);
    ctx.arc(3.5 * s, boxY + 2.2 * s + lidOpenLift, 1.1 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
