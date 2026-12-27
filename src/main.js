import { BARRACKS_COORD, TICK_DT } from './game/constants.js';
import { hexKey } from './game/hex.js';
import {
  buildWeapon,
  createGameState,
  repairHex,
  restoreHamlet,
  selectHex,
  stepVisualEffects,
  tickOnce,
  upgradeBarracks,
  upgradeGatehouse,
  upgradeWeapon
} from './game/simulation.js';
import { createBoardRenderer } from './ui/canvas-board.js';
import { createHaptics } from './ui/haptics.js';
import { renderHud } from './ui/hud.js';
import { ICONS } from './ui/icons.js';

function $(id) {
  return document.getElementById(id);
}

function createInitialSeed(prevSeed = 0) {
  let seed = 0;
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      seed = buf[0] >>> 0;
    }
  } catch {
    // Fall back to timestamp entropy
  }
  if (!seed) {
    seed = ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 20260417;
  }
  if (seed === prevSeed) {
    seed = ((seed + 7919) >>> 0) || 20260417;
  }
  return seed;
}

function init() {
  const haptics = createHaptics(true);

  const els = {
    canvas: $('siege-canvas'),
    clockIcon: $('clock-icon'),
    clockValue: $('clock-value'),
    supplyIcon: $('supply-icon'),
    supplyValue: $('supply-value'),
    hamletsStat: $('hamlets-stat'),
    pressureStat: $('pressure-stat'),
    fallbackStat: $('fallback-stat'),
    pauseBtn: $('pause-btn'),
    speedBtn: $('speed-btn'),
    hapticsBtn: $('haptics-btn'),
    aboutBtn: $('about-btn'),
    hexTitle: $('hex-title'),
    hexMeta: $('hex-meta'),
    hexHpWrap: $('hex-hp-wrap'),
    hexHpText: $('hex-hp-text'),
    hexHpFill: $('hex-hp-fill'),
    actionRow: $('thumb-actions'),
    feedbackLine: $('feedback-line'),
    startOverlay: $('start-overlay'),
    startBtn: $('start-btn'),
    aboutOverlay: $('about-overlay'),
    closeAboutBtn: $('close-about-btn'),
    endOverlay: $('end-overlay'),
    endTitle: $('end-title'),
    endSubtitle: $('end-subtitle'),
    endStats: $('end-stats'),
    restartBtn: $('restart-btn')
  };

  els.clockIcon.innerHTML = ICONS.clock;
  els.supplyIcon.innerHTML = ICONS.supply;
  els.hapticsBtn.innerHTML = ICONS.vibrate;
  els.aboutBtn.innerHTML = ICONS.info;
  els.closeAboutBtn.innerHTML = ICONS.close;

  let state = createGameState(createInitialSeed());
  const vfx = { projectiles: [], flashes: [] };
  const uiState = {
    started: false,
    paused: true,
    speed: 1,
    hapticsEnabled: true,
    feedback: '',
    feedbackTimer: 0,
    feedbackCritical: false
  };

  let prevBreaches = 0;
  let prevFallback = false;
  let prevBarracksBreached = false;
  let pausedBeforeAbout = null;
  let lastTime = performance.now();
  let accumulator = 0;

  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);

  const board = createBoardRenderer(els.canvas, (key) => {
    const res = selectHex(state, key);
    if (res.ok) {
      haptics.tap();
      if (!uiState.feedbackCritical) {
        uiState.feedback = '';
        uiState.feedbackTimer = 0;
      }
      syncView();
    }
  });

  function showFeedback(text, { duration = 2.2, critical = false } = {}) {
    uiState.feedback = text;
    uiState.feedbackTimer = duration;
    uiState.feedbackCritical = critical;
  }

  function syncView() {
    board.render(state, vfx);
    renderHud(els, state, uiState);
  }

  function openAbout() {
    if (!els.aboutOverlay.hidden) return;
    pausedBeforeAbout = uiState.paused;
    if (uiState.started && state.phase === 'playing') {
      uiState.paused = true;
    }
    els.aboutOverlay.hidden = false;
    syncView();
  }

  function closeAbout() {
    if (els.aboutOverlay.hidden) return;
    els.aboutOverlay.hidden = true;
    if (pausedBeforeAbout !== null && uiState.started && state.phase === 'playing') {
      uiState.paused = pausedBeforeAbout;
    }
    pausedBeforeAbout = null;
    syncView();
  }

  function resetSiege(startImmediately = true) {
    const nextSeed = createInitialSeed(state.seed);
    state = createGameState(nextSeed);
    vfx.projectiles.length = 0;
    vfx.flashes.length = 0;
    accumulator = 0;
    lastTime = performance.now();
    prevBreaches = 0;
    prevFallback = false;
    prevBarracksBreached = false;
    pausedBeforeAbout = null;
    uiState.started = startImmediately;
    uiState.paused = !startImmediately;
    uiState.feedback = '';
    uiState.feedbackTimer = 0;
    uiState.feedbackCritical = false;
    els.startOverlay.hidden = startImmediately;
    els.aboutOverlay.hidden = true;
    syncView();
  }

  els.startBtn.addEventListener('click', () => {
    haptics.build();
    uiState.started = true;
    uiState.paused = false;
    lastTime = performance.now();
    els.startOverlay.hidden = true;
    syncView();
  });

  els.restartBtn.addEventListener('click', () => {
    haptics.build();
    resetSiege(true);
  });

  els.pauseBtn.addEventListener('click', () => {
    if (!uiState.started || state.phase !== 'playing') return;
    haptics.tap();
    uiState.paused = !uiState.paused;
    syncView();
  });

  els.speedBtn.addEventListener('click', () => {
    haptics.tap();
    uiState.speed = uiState.speed === 1 ? 2 : 1;
    syncView();
  });

  els.hapticsBtn.addEventListener('click', () => {
    uiState.hapticsEnabled = !uiState.hapticsEnabled;
    haptics.setEnabled(uiState.hapticsEnabled);
    if (uiState.hapticsEnabled) haptics.tap();
    syncView();
  });

  els.aboutBtn.addEventListener('click', () => {
    haptics.tap();
    openAbout();
  });

  els.closeAboutBtn.addEventListener('click', () => {
    haptics.tap();
    closeAbout();
  });

  els.aboutOverlay.addEventListener('click', (ev) => {
    if (ev.target === els.aboutOverlay) {
      haptics.tap();
      closeAbout();
    }
  });

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !els.aboutOverlay.hidden) {
      haptics.tap();
      closeAbout();
    }
  });

  els.actionRow.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.action;
    const key = state.selectedHexKey;
    let res = { ok: false, reason: '' };

    if (action === 'build-ballista') {
      res = buildWeapon(state, key, 'ballista');
      if (res.ok) haptics.build();
    } else if (action === 'build-catapult') {
      res = buildWeapon(state, key, 'catapult');
      if (res.ok) haptics.build();
    } else if (action === 'upgrade-weapon') {
      res = upgradeWeapon(state, key);
      if (res.ok) haptics.upgrade();
    } else if (action === 'upgrade-gatehouse') {
      res = upgradeGatehouse(state, key);
      if (res.ok) haptics.upgrade();
    } else if (action === 'upgrade-barracks') {
      res = upgradeBarracks(state, key);
      if (res.ok) haptics.upgrade();
    } else if (action === 'repair-hex') {
      res = repairHex(state, key);
      if (res.ok) haptics.tap();
    } else if (action === 'restore-hamlet') {
      res = restoreHamlet(state, key);
      if (res.ok) haptics.build();
    } else if (action === 'jump-barracks') {
      res = selectHex(state, barracksKey);
      if (res.ok) haptics.tap();
    }

    if (!res.ok && res.reason) {
      haptics.warn();
      showFeedback(res.reason, { duration: 2.2, critical: false });
    } else if (!uiState.feedbackCritical) {
      uiState.feedback = '';
      uiState.feedbackTimer = 0;
    }
    syncView();
  });

  function frame(now) {
    const deltaSec = Math.min(0.25, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    let dirty = false;
    let vfxDirty = false;

    if (uiState.feedbackTimer > 0) {
      uiState.feedbackTimer = Math.max(0, uiState.feedbackTimer - deltaSec);
      if (uiState.feedbackTimer === 0) {
        uiState.feedback = '';
        uiState.feedbackCritical = false;
        dirty = true;
      }
    }

    if (uiState.started && !uiState.paused && state.phase === 'playing') {
      const simDelta = deltaSec * uiState.speed;
      if (vfx.projectiles.length > 0 || vfx.flashes.length > 0) {
        vfxDirty = stepVisualEffects(vfx, simDelta);
      }

      accumulator += simDelta;
      while (accumulator >= TICK_DT && state.phase === 'playing') {
        tickOnce(state);
        if (state.projectiles.length > 0) {
          vfx.projectiles.push(...state.projectiles.splice(0));
          vfxDirty = true;
        }
        if (state.flashes.length > 0) {
          vfx.flashes.push(...state.flashes.splice(0));
          vfxDirty = true;
        }
        accumulator -= TICK_DT;
        dirty = true;
      }

      if (dirty) {
        if (state.stats.wallsBreached > prevBreaches) {
          prevBreaches = state.stats.wallsBreached;
          haptics.breach();
        }
        if (state.fallbackActive && !prevFallback) {
          prevFallback = true;
          showFeedback('Curtain breached — defenders rallied to Barracks bastion', {
            duration: 4.5,
            critical: true
          });
        }
        const barracks = state.hexes[barracksKey];
        if (barracks && barracks.breached && !prevBarracksBreached) {
          prevBarracksBreached = true;
          haptics.breach();
          showFeedback('Bastion fallen — Keep exposed to inner raids', {
            duration: 4.5,
            critical: true
          });
        }
      }
    } else if (!uiState.paused && (vfx.projectiles.length > 0 || vfx.flashes.length > 0)) {
      vfxDirty = stepVisualEffects(vfx, deltaSec);
    }

    if (dirty) {
      syncView();
    } else if (vfxDirty) {
      board.render(state, vfx);
    }
    requestAnimationFrame(frame);
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }

  syncView();
  requestAnimationFrame(frame);
}

init();
