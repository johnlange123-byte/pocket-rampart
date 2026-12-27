import { axialToPixel, hexCornerOffsets, hexDistance, hexKey, pixelToAxial } from '../game/hex.js';
import { BARRACKS_COORD, BARRACKS_TIERS, WEAPON_SPECS } from '../game/constants.js';

const PALETTE = {
  bg: '#161513',
  field: '#1a1816',
  hamletIntact: '#202b23',
  hamletRoof: '#8a6b3e',
  hamletPillaged: '#2b1b19',
  ward: '#22201d',
  wardFallback: '#272924',
  wall: '#312d28',
  wallParapet: '#544d44',
  wallBreached: '#1b1514',
  gateWood: '#6f4827',
  gateIron: '#4b535d',
  gateSteel: '#7a8694',
  barracks0: '#2e2923',
  barracks1: '#2b382f',
  barracks2: '#334538',
  keep: '#393127',
  hairline: 'rgba(239, 233, 222, 0.11)',
  text: '#efe9de',
  muted: '#8a847a',
  accent: '#d98a2b',
  positive: '#4cc38a',
  danger: '#e5484d',
  skirmisher: '#d97b59',
  scaler: '#e5484d',
  ram: '#c9a66b'
};

export function computeBoardLayout(rectWidth, rectHeight, dpr = 1) {
  const width = Math.max(160, Math.round(rectWidth > 0 ? rectWidth : 360));
  const height = Math.max(120, Math.round(rectHeight > 0 ? rectHeight : 340));
  const size = Math.max(12, Math.floor(Math.min(width / 12.6, height / 11.2)));
  return {
    width,
    height,
    size,
    cx: width / 2,
    cy: height / 2,
    dpr
  };
}

export function clientToLogicalPoint(clientX, clientY, rect, layout) {
  const scaleX = rect.width > 0 ? layout.width / rect.width : 1;
  const scaleY = rect.height > 0 ? layout.height / rect.height : 1;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY
  };
}

export function createBoardRenderer(canvas, onSelectHex) {
  const ctx = canvas.getContext('2d');
  let layout = computeBoardLayout(360, 340, 1);
  let sized = false;
  let lastState = null;
  let lastVfx = null;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    layout = computeBoardLayout(rect.width, rect.height, dpr);

    const backingW = Math.round(layout.width * dpr);
    const backingH = Math.round(layout.height * dpr);
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }
    sized = true;
  }

  function traceHex(x, y, radius, corners) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const px = x + corners[i].x * (radius / layout.size);
      const py = y + corners[i].y * (radius / layout.size);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function drawBar(x, y, w, h, ratio, fillColor) {
    const clamped = Math.max(0, Math.min(1, ratio));
    ctx.fillStyle = 'rgba(18, 17, 15, 0.85)';
    ctx.fillRect(x - w / 2, y, w, h);
    ctx.fillStyle = fillColor;
    ctx.fillRect(x - w / 2, y, w * clamped, h);
  }

  function drawRangeOverlay(state, corners) {
    const sel = state.hexes[state.selectedHexKey];
    if (!sel || sel.breached) return;

    let range = 0;
    let isPreview = false;

    if (sel.kind === 'wall') {
      if (sel.weapon) {
        range = WEAPON_SPECS[sel.weapon].levels[sel.weaponLevel].range;
      } else {
        range = WEAPON_SPECS.ballista.levels[1].range;
        isPreview = true;
      }
    } else if (sel.kind === 'barracks') {
      if (sel.barracksTier >= 1) {
        range = BARRACKS_TIERS[sel.barracksTier].range;
      } else {
        range = BARRACKS_TIERS[1].range;
        isPreview = true;
      }
    }

    if (range <= 0) return;
    const r = layout.size - 1.5;

    ctx.save();
    for (const hex of Object.values(state.hexes)) {
      if (hex.key === sel.key) continue;
      if (hexDistance(sel, hex) > range) continue;
      const { x, y } = axialToPixel(hex.q, hex.r, layout.size, layout.cx, layout.cy);
      traceHex(x, y, r - 0.5, corners);
      ctx.fillStyle = isPreview
        ? 'rgba(239, 233, 222, 0.055)'
        : 'rgba(217, 138, 43, 0.095)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = isPreview
        ? 'rgba(239, 233, 222, 0.16)'
        : 'rgba(217, 138, 43, 0.28)';
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawHex(hex, state, corners) {
    const { x, y } = axialToPixel(hex.q, hex.r, layout.size, layout.cx, layout.cy);
    const r = layout.size - 1.5;

    let fill = PALETTE.field;
    let stroke = PALETTE.hairline;
    let lineWidth = 1;

    if (hex.kind === 'hamlet') {
      fill = hex.pillaged ? PALETTE.hamletPillaged : PALETTE.hamletIntact;
      stroke = hex.pillaged ? 'rgba(229, 72, 77, 0.4)' : 'rgba(76, 195, 138, 0.32)';
    } else if (hex.kind === 'ward') {
      fill = state.fallbackActive ? PALETTE.wardFallback : PALETTE.ward;
      if (state.fallbackActive) stroke = 'rgba(217, 138, 43, 0.35)';
    } else if (hex.kind === 'wall') {
      fill = hex.breached ? PALETTE.wallBreached : PALETTE.wall;
      stroke = hex.breached ? 'rgba(229, 72, 77, 0.55)' : PALETTE.wallParapet;
      lineWidth = hex.breached ? 1.5 : 2;
    } else if (hex.kind === 'gatehouse') {
      if (hex.breached) {
        fill = PALETTE.wallBreached;
        stroke = 'rgba(229, 72, 77, 0.65)';
      } else if (hex.gateMaterial === 'steel') {
        fill = PALETTE.gateSteel;
        stroke = '#c8d1dc';
      } else if (hex.gateMaterial === 'iron') {
        fill = PALETTE.gateIron;
        stroke = '#939da8';
      } else {
        fill = PALETTE.gateWood;
        stroke = '#a87544';
      }
      lineWidth = 2;
    } else if (hex.kind === 'barracks') {
      if (hex.breached) {
        fill = PALETTE.wallBreached;
        stroke = PALETTE.danger;
      } else if (hex.barracksTier === 2) {
        fill = PALETTE.barracks2;
        stroke = PALETTE.accent;
      } else if (hex.barracksTier === 1) {
        fill = PALETTE.barracks1;
        stroke = 'rgba(76, 195, 138, 0.7)';
      } else {
        fill = PALETTE.barracks0;
        stroke = 'rgba(239, 233, 222, 0.25)';
      }
      lineWidth = hex.barracksTier >= 1 || hex.breached ? 2 : 1.25;
    } else if (hex.kind === 'keep') {
      fill = PALETTE.keep;
      stroke = PALETTE.accent;
      lineWidth = 2;
    }

    traceHex(x, y, r, corners);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();

    // Kind-specific inner craft details
    if (hex.kind === 'hamlet') {
      // Small croft roof silhouette
      ctx.save();
      ctx.translate(x, y - 2);
      ctx.fillStyle = hex.pillaged ? '#4a2b28' : PALETTE.hamletRoof;
      ctx.beginPath();
      ctx.moveTo(-6, 2);
      ctx.lineTo(0, -5);
      ctx.lineTo(6, 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = hex.pillaged ? '#2b1b19' : '#c9beab';
      ctx.fillRect(-4, 2, 8, 5);
      ctx.restore();
      if (!hex.pillaged && hex.pillageProgress > 0) {
        drawBar(x, y + r * 0.45, r * 0.9, 3, hex.pillageProgress / 100, PALETTE.danger);
      }
    } else if (hex.kind === 'wall') {
      if (hex.breached) {
        ctx.strokeStyle = 'rgba(229, 72, 77, 0.7)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x - 7, y - 5);
        ctx.lineTo(x + 7, y + 5);
        ctx.moveTo(x + 6, y - 6);
        ctx.lineTo(x - 6, y + 6);
        ctx.stroke();
      } else {
        // Parapet inner stone ring
        traceHex(x, y, r * 0.74, corners);
        ctx.strokeStyle = 'rgba(239, 233, 222, 0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Stone crenellation ticks along each parapet facet
        ctx.save();
        ctx.strokeStyle = 'rgba(239, 233, 222, 0.28)';
        ctx.lineWidth = 1.5;
        const scale = r / layout.size;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const c1 = corners[i];
          const c2 = corners[(i + 1) % 6];
          const mx = ((c1.x + c2.x) * 0.5) * scale;
          const my = ((c1.y + c2.y) * 0.5) * scale;
          ctx.moveTo(x + mx * 0.74, y + my * 0.74);
          ctx.lineTo(x + mx * 0.94, y + my * 0.94);
        }
        ctx.stroke();
        ctx.restore();

        // Weapon glyphs or buildable stone mount socket pip
        if (hex.weapon === 'ballista') {
          drawBallistaIcon(x, y - 1, hex.weaponLevel, hex.weaponCooldown, WEAPON_SPECS.ballista.levels[hex.weaponLevel].cooldown);
        } else if (hex.weapon === 'catapult') {
          drawCatapultIcon(x, y - 1, hex.weaponLevel, hex.weaponCooldown, WEAPON_SPECS.catapult.levels[hex.weaponLevel].cooldown);
        } else {
          ctx.save();
          ctx.strokeStyle = 'rgba(239, 233, 222, 0.24)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(x, y, 4.4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(217, 138, 43, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x - 2, y);
          ctx.lineTo(x + 2, y);
          ctx.moveTo(x, y - 2);
          ctx.lineTo(x, y + 2);
          ctx.stroke();
          ctx.restore();
        }

        // Scaling ladder indicator placed on outer edge so it never overlaps engine glyphs
        if (hex.scalingProgress > 0) {
          drawScalingLadders(x, y, r, hex.scalingProgress);
        }
        if (hex.hp < hex.maxHp) {
          drawBar(x, y + r * 0.44, r * 0.9, 3, hex.hp / hex.maxHp, PALETTE.positive);
        }
      }
    } else if (hex.kind === 'gatehouse') {
      if (!hex.breached) {
        // Gatehouse portcullis / arch lines
        ctx.strokeStyle = PALETTE.text;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.rect(x - 7, y - 6, 14, 11);
        if (hex.gateMaterial === 'steel') {
          ctx.moveTo(x - 3, y - 6);
          ctx.lineTo(x - 3, y + 5);
          ctx.moveTo(x + 3, y - 6);
          ctx.lineTo(x + 3, y + 5);
          ctx.moveTo(x - 7, y - 1);
          ctx.lineTo(x + 7, y - 1);
        } else if (hex.gateMaterial === 'iron') {
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x, y + 5);
          ctx.moveTo(x - 7, y - 1);
          ctx.lineTo(x + 7, y - 1);
        } else {
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x, y + 5);
        }
        ctx.stroke();
        drawBar(x, y + r * 0.5, r * 0.95, 3, hex.hp / hex.maxHp, hex.gateMaterial === 'steel' ? '#c8d1dc' : PALETTE.accent);
      } else {
        ctx.strokeStyle = PALETTE.danger;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x - 7, y - 5);
        ctx.lineTo(x + 7, y + 5);
        ctx.moveTo(x + 7, y - 5);
        ctx.lineTo(x - 7, y + 5);
        ctx.stroke();
      }
    } else if (hex.kind === 'barracks') {
      if (hex.breached) {
        ctx.strokeStyle = PALETTE.danger;
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(x - 7, y - 6);
        ctx.lineTo(x + 7, y + 6);
        ctx.moveTo(x + 7, y - 6);
        ctx.lineTo(x - 7, y + 6);
        ctx.stroke();
      } else {
        ctx.save();
        ctx.translate(x, y - 1);
        ctx.strokeStyle = hex.barracksTier >= 1 ? PALETTE.accent : '#c9beab';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-7, -5, 14, 10);
        ctx.beginPath();
        ctx.moveTo(-9, -5);
        ctx.lineTo(0, -10);
        ctx.lineTo(9, -5);
        ctx.stroke();
        if (hex.barracksTier >= 1) {
          ctx.fillStyle = hex.barracksTier === 2 ? PALETTE.accent : PALETTE.positive;
          ctx.fillRect(-3, -1, 6, 4);
        }
        ctx.restore();
        if (hex.hp < hex.maxHp || state.fallbackActive) {
          drawBar(x, y + r * 0.5, r * 0.95, 3, hex.hp / hex.maxHp, state.fallbackActive ? PALETTE.accent : PALETTE.positive);
        }
      }
    } else if (hex.kind === 'keep') {
      // Crown tower glyph
      ctx.fillStyle = PALETTE.accent;
      ctx.fillRect(x - 7, y - 3, 14, 9);
      ctx.fillRect(x - 8, y - 7, 4, 4);
      ctx.fillRect(x - 2, y - 8, 4, 5);
      ctx.fillRect(x + 4, y - 7, 4, 4);
      drawBar(x, y + r * 0.52, r, 3.5, hex.hp / hex.maxHp, PALETTE.accent);
    }
  }

  function drawSelectedOutline(state, corners) {
    const sel = state.hexes[state.selectedHexKey];
    if (!sel) return;
    const { x, y } = axialToPixel(sel.q, sel.r, layout.size, layout.cx, layout.cy);
    const r = layout.size - 1.5;
    traceHex(x, y, r - 1, corners);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.accent;
    ctx.stroke();
  }

  function drawBallistaIcon(x, y, level, cd, maxCd) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = PALETTE.text;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-7, 2);
    ctx.quadraticCurveTo(0, -7, 7, 2);
    ctx.moveTo(0, -7);
    ctx.lineTo(0, 6);
    ctx.stroke();
    // Level pips
    for (let i = 0; i < level; i++) {
      ctx.fillStyle = PALETTE.accent;
      ctx.fillRect(-5 + i * 4, 7, 2.5, 2.5);
    }
    if (cd > 0 && maxCd > 0) {
      const ready = 1 - Math.min(1, cd / maxCd);
      ctx.fillStyle = 'rgba(217, 138, 43, 0.55)';
      ctx.fillRect(-7, -10, 14 * ready, 2);
    }
    ctx.restore();
  }

  function drawCatapultIcon(x, y, level, cd, maxCd) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = PALETTE.accent;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(-7, 4);
    ctx.lineTo(7, 4);
    ctx.moveTo(-4, 4);
    ctx.lineTo(3, -5);
    ctx.stroke();
    ctx.fillStyle = PALETTE.text;
    ctx.beginPath();
    ctx.arc(4, -5, 2.6, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < level; i++) {
      ctx.fillStyle = PALETTE.accent;
      ctx.fillRect(-5 + i * 4, 7, 2.5, 2.5);
    }
    if (cd > 0 && maxCd > 0) {
      const ready = 1 - Math.min(1, cd / maxCd);
      ctx.fillStyle = 'rgba(239, 233, 222, 0.55)';
      ctx.fillRect(-7, -10, 14 * ready, 2);
    }
    ctx.restore();
  }

  function drawScalingLadders(x, y, r, progress) {
    // Place compact ladder on the wall's outer horizontal rim (clear of center weapon glyph, top scaling bar, and bottom HP bar)
    const side = x - layout.cx >= 0 ? 1 : -1;
    const lx = x + side * (r * 0.66);
    const ly = y - 1;
    const tilt = side * 0.24;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(tilt);
    // Dark backing halo for contrast over stone parapet
    ctx.strokeStyle = 'rgba(18, 17, 15, 0.9)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-2, -4.5);
    ctx.lineTo(-2, 4.5);
    ctx.moveTo(2, -4.5);
    ctx.lineTo(2, 4.5);
    ctx.stroke();

    // Red ladder rails + rungs
    ctx.strokeStyle = PALETTE.danger;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-2, -4.5);
    ctx.lineTo(-2, 4.5);
    ctx.moveTo(2, -4.5);
    ctx.lineTo(2, 4.5);
    ctx.moveTo(-2, -1.5);
    ctx.lineTo(2, -1.5);
    ctx.moveTo(-2, 1.8);
    ctx.lineTo(2, 1.8);
    ctx.stroke();
    ctx.restore();

    drawBar(x, y - r * 0.62, r * 0.78, 3, progress / 100, PALETTE.danger);
  }

  function drawEnemies(state) {
    const byHex = new Map();
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      if (!byHex.has(e.hexKey)) byHex.set(e.hexKey, []);
      byHex.get(e.hexKey).push(e);
    }

    for (const [key, list] of byHex.entries()) {
      const hex = state.hexes[key];
      if (!hex) continue;
      const center = axialToPixel(hex.q, hex.r, layout.size, layout.cx, layout.cy);
      const visible = list.length > 3 ? list.slice(0, 3) : list;
      const count = visible.length;

      visible.forEach((enemy, idx) => {
        const angle = count === 1 ? 0 : (Math.PI * 2 * idx) / count;
        const spread = count === 1 ? 0 : Math.min(8.5, layout.size * 0.32);
        const ex = center.x + Math.cos(angle) * spread;
        const ey = center.y + Math.sin(angle) * spread;

        ctx.save();
        ctx.translate(ex, ey);
        if (enemy.type === 'skirmisher') {
          ctx.fillStyle = PALETTE.skirmisher;
          ctx.beginPath();
          ctx.moveTo(0, -5);
          ctx.lineTo(5, 0);
          ctx.lineTo(0, 5);
          ctx.lineTo(-5, 0);
          ctx.closePath();
          ctx.fill();
        } else if (enemy.type === 'scaler') {
          ctx.fillStyle = PALETTE.scaler;
          ctx.beginPath();
          ctx.moveTo(0, -6);
          ctx.lineTo(5.5, 4);
          ctx.lineTo(-5.5, 4);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = PALETTE.ram;
          ctx.fillRect(-5.5, -4, 11, 8);
          ctx.strokeStyle = '#12110f';
          ctx.lineWidth = 1;
          ctx.strokeRect(-5.5, -4, 11, 8);
        }
        ctx.restore();

        drawBar(ex, ey - 8, 11, 2, enemy.hp / enemy.maxHp, PALETTE.text);
      });

      // Stacking badge when >2 raiders occupy the same hex
      if (list.length > 2) {
        const bx = center.x + layout.size * 0.44;
        const by = center.y - layout.size * 0.44;
        const label = `×${list.length}`;
        ctx.save();
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        const tw = ctx.measureText(label).width;
        const pw = Math.max(16, tw + 6);
        const ph = 13;
        ctx.fillStyle = 'rgba(18, 17, 15, 0.92)';
        ctx.strokeStyle = 'rgba(217, 138, 43, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx - pw / 2, by - ph / 2, pw, ph, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = PALETTE.text;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx, by + 0.5);
        ctx.restore();
      }
    }
  }

  function drawProjectilesAndFlashes(state, vfx) {
    const projectiles = vfx ? vfx.projectiles : state.projectiles;
    const flashes = vfx ? vfx.flashes : state.flashes;

    for (const p of projectiles) {
      const from = state.hexes[p.fromKey];
      const to = state.hexes[p.toKey];
      if (!from || !to) continue;
      const a = axialToPixel(from.q, from.r, layout.size, layout.cx, layout.cy);
      const b = axialToPixel(to.q, to.r, layout.size, layout.cx, layout.cy);
      const t = Math.max(0, Math.min(1, 1 - p.ttl / p.maxTtl));

      if (p.kind === 'bolt') {
        const t0 = Math.max(0, t - 0.18);
        const t1 = Math.min(1, Math.max(t, 0.06));
        const x0 = a.x + (b.x - a.x) * t0;
        const y0 = a.y + (b.y - a.y) * t0;
        const x1 = a.x + (b.x - a.x) * t1;
        const y1 = a.y + (b.y - a.y) * t1;
        ctx.save();
        ctx.strokeStyle = PALETTE.text;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.fillStyle = PALETTE.accent;
        ctx.beginPath();
        ctx.arc(x1, y1, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        const px = a.x + (b.x - a.x) * t;
        const groundY = a.y + (b.y - a.y) * t;
        const arc = Math.sin(t * Math.PI) * 26;
        const py = groundY - arc;
        ctx.save();
        // Ground shadow conveys lofted trajectory
        ctx.fillStyle = 'rgba(18, 17, 15, 0.45)';
        ctx.beginPath();
        ctx.ellipse(px, groundY + 2, 3.2, 1.7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.accent;
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    for (const f of flashes) {
      const hex = state.hexes[f.key];
      if (!hex) continue;
      const { x, y } = axialToPixel(hex.q, hex.r, layout.size, layout.cx, layout.cy);
      const maxTtl = f.maxTtl || 1;
      const progress = Math.max(0, Math.min(1, 1 - f.ttl / maxTtl));
      const alpha = Math.max(0, 1 - progress);

      ctx.save();
      if (f.kind === 'intercept') {
        if (f.fromKey && state.hexes[f.fromKey]) {
          const src = state.hexes[f.fromKey];
          const fromPx = axialToPixel(src.q, src.r, layout.size, layout.cx, layout.cy);
          ctx.strokeStyle = PALETTE.accent;
          ctx.lineWidth = 1.6;
          ctx.globalAlpha = alpha * 0.75;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(fromPx.x, fromPx.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.strokeStyle = PALETTE.accent;
        ctx.lineWidth = 2;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x, y, layout.size * (0.45 + progress * 0.35), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const strokeColor =
          f.kind === 'fallback'
            ? PALETTE.accent
            : f.kind === 'impact'
              ? PALETTE.text
              : PALETTE.danger;
        const radius = layout.size * (0.48 + progress * 0.48);
        if (f.kind === 'impact') {
          ctx.fillStyle = 'rgba(217, 138, 43, 0.24)';
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(x, y, radius * 0.85, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function render(state, vfx = null) {
    if (!sized) resize();
    lastState = state;
    lastVfx = vfx;
    const corners = hexCornerOffsets(layout.size);

    ctx.save();
    ctx.scale(layout.dpr, layout.dpr);
    ctx.fillStyle = PALETTE.bg;
    ctx.fillRect(0, 0, layout.width, layout.height);

    // Draw outer -> inner hexes cleanly
    const ordered = Object.values(state.hexes).sort((a, b) => b.ring - a.ring);
    for (const hex of ordered) {
      drawHex(hex, state, corners);
    }

    drawRangeOverlay(state, corners);
    drawSelectedOutline(state, corners);

    // Fallback perimeter ring accent when active
    if (state.fallbackActive) {
      const barracks = state.hexes[hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r)];
      const fallen = barracks && barracks.breached;
      ctx.save();
      ctx.strokeStyle = fallen
        ? 'rgba(229, 72, 77, 0.48)'
        : 'rgba(217, 138, 43, 0.45)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(layout.cx, layout.cy, layout.size * 2.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    drawEnemies(state);
    drawProjectilesAndFlashes(state, vfx);
    ctx.restore();
  }

  function handlePointerDown(ev) {
    const rect = canvas.getBoundingClientRect();
    const pt = clientToLogicalPoint(ev.clientX, ev.clientY, rect, layout);
    const axial = pixelToAxial(pt.x, pt.y, layout.size, layout.cx, layout.cy);
    const key = hexKey(axial.q, axial.r);
    onSelectHex(key);
  }

  function handleResizeEvent() {
    resize();
    if (lastState) render(lastState, lastVfx);
  }

  resize();
  canvas.addEventListener('pointerdown', handlePointerDown);

  let resizeObserver = null;
  let usingWindowResize = false;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(handleResizeEvent);
    resizeObserver.observe(canvas);
  } else {
    usingWindowResize = true;
    window.addEventListener('resize', handleResizeEvent);
  }

  return {
    render,
    resize,
    destroy() {
      canvas.removeEventListener('pointerdown', handlePointerDown);
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (usingWindowResize) {
        window.removeEventListener('resize', handleResizeEvent);
        usingWindowResize = false;
      }
    }
  };
}
