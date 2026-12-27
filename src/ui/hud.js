import {
  BARRACKS_COORD,
  BARRACKS_TIERS,
  ENEMY_ARCHETYPES,
  GATEHOUSE_TIERS,
  REPAIR_COST,
  RESTORE_HAMLET_COST,
  WEAPON_SPECS
} from '../game/constants.js';
import { hexKey } from '../game/hex.js';
import { getHamletStatus, getIncomePerPulse, getPressureMultiplier } from '../game/simulation.js';
import { ICONS } from './icons.js';

function formatEnemySummary(enemies) {
  const counts = new Map();
  for (const e of enemies) {
    counts.set(e.type, (counts.get(e.type) || 0) + 1);
  }
  const parts = [];
  for (const [type, n] of counts.entries()) {
    const base = ENEMY_ARCHETYPES[type]?.label || 'Raider';
    parts.push(n === 1 ? `1 ${base}` : `${n} ${base}s`);
  }
  return parts.join(', ');
}

export function formatClock(seconds, rounding = 'ceil') {
  const clamped = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalSecs =
    rounding === 'floor'
      ? Math.floor(clamped)
      : rounding === 'round'
        ? Math.round(clamped)
        : Math.ceil(clamped);
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function describeHexActions(state, hex) {
  if (!hex) return { subtitle: 'Tap any hex on the map', actions: [] };

  const actions = [];
  let subtitle = '';

  if (hex.kind === 'wall') {
    if (hex.breached) {
      subtitle = 'Breached perimeter — raiders funnel inward';
    } else {
      const scalingText = hex.scalingProgress > 0 ? ` · Scaling ${Math.round(hex.scalingProgress)}%` : '';
      if (!hex.weapon) {
        subtitle = `Intact stone rampart${scalingText}`;
        actions.push({
          id: 'build-ballista',
          label: 'Ballista',
          cost: WEAPON_SPECS.ballista.buildCost,
          icon: 'ballista',
          primary: true,
          disabled: state.supply < WEAPON_SPECS.ballista.buildCost
        });
        actions.push({
          id: 'build-catapult',
          label: 'Catapult',
          cost: WEAPON_SPECS.catapult.buildCost,
          icon: 'catapult',
          primary: false,
          disabled: state.supply < WEAPON_SPECS.catapult.buildCost
        });
      } else {
        const spec = WEAPON_SPECS[hex.weapon];
        const lvl = spec.levels[hex.weaponLevel];
        subtitle = `${spec.label} Lv${hex.weaponLevel}${scalingText}`;
        if (lvl.upgradeCost > 0) {
          actions.push({
            id: 'upgrade-weapon',
            label: `Upgrade Lv${hex.weaponLevel + 1}`,
            cost: lvl.upgradeCost,
            icon: hex.weapon,
            primary: true,
            disabled: state.supply < lvl.upgradeCost
          });
        } else {
          actions.push({
            id: 'max-weapon',
            label: 'Max Tier',
            cost: null,
            icon: hex.weapon,
            primary: false,
            disabled: true
          });
        }
      }

      const needsMend = hex.hp < hex.maxHp || hex.scalingProgress > 0;
      actions.push({
        id: 'repair-hex',
        label: 'Mend',
        cost: REPAIR_COST,
        icon: 'hammer',
        primary: false,
        disabled: !needsMend || state.supply < REPAIR_COST
      });
    }
  } else if (hex.kind === 'gatehouse') {
    if (hex.breached) {
      subtitle = 'Breached gatehouse — inner ring exposed';
    } else {
      const tier = GATEHOUSE_TIERS[hex.gateMaterial];
      const drPct = Math.round(tier.armor * 100);
      subtitle = `${tier.label} · ${drPct}% breach armor`;
      if (tier.next) {
        const nextLabel = tier.next === 'iron' ? 'Iron Gate' : 'Steel Gate';
        actions.push({
          id: 'upgrade-gatehouse',
          label: nextLabel,
          cost: tier.upgradeCost,
          icon: 'shield',
          primary: true,
          disabled: state.supply < tier.upgradeCost
        });
      } else {
        actions.push({
          id: 'max-gate',
          label: 'Steel Max',
          cost: null,
          icon: 'shield',
          primary: false,
          disabled: true
        });
      }
      actions.push({
        id: 'repair-hex',
        label: 'Mend',
        cost: REPAIR_COST,
        icon: 'hammer',
        primary: false,
        disabled: hex.hp >= hex.maxHp || state.supply < REPAIR_COST
      });
    }
  } else if (hex.kind === 'barracks') {
    const tier = BARRACKS_TIERS[hex.barracksTier];
    if (hex.breached) {
      subtitle = 'Bastion fallen — Keep exposed';
    } else if (state.fallbackActive) {
      subtitle = 'Fallback active — defending inner ward';
    } else {
      subtitle = tier.fallbackCapable
        ? `${tier.label} · Fallback bastion ready`
        : `${tier.label} · Unfortified (no fallback)`;
    }
    if (hex.barracksTier < BARRACKS_TIERS.length - 1 && !hex.breached) {
      actions.push({
        id: 'upgrade-barracks',
        label: hex.barracksTier === 0 ? 'Fortify Bastion' : 'Citadel Tier',
        cost: tier.upgradeCost,
        icon: 'barracks',
        primary: true,
        disabled: state.supply < tier.upgradeCost
      });
    } else {
      actions.push({
        id: 'max-barracks',
        label: hex.breached ? 'Fallen' : 'Citadel Max',
        cost: null,
        icon: 'barracks',
        primary: false,
        disabled: true
      });
    }
    if (!hex.breached) {
      actions.push({
        id: 'repair-hex',
        label: 'Mend',
        cost: REPAIR_COST,
        icon: 'hammer',
        primary: false,
        disabled: hex.hp >= hex.maxHp || state.supply < REPAIR_COST
      });
    }
  } else if (hex.kind === 'hamlet') {
    const occupants = state.enemies.filter((e) => e.hp > 0 && e.hexKey === hex.key);
    if (hex.pillaged) {
      const occupied = occupants.length > 0;
      subtitle = occupied
        ? `Pillaged · ${formatEnemySummary(occupants)}`
        : 'Pillaged · Ready to restore';
      actions.push({
        id: 'restore-hamlet',
        label: 'Restore Croft',
        cost: RESTORE_HAMLET_COST,
        icon: 'hammer',
        primary: true,
        disabled: occupied || state.supply < RESTORE_HAMLET_COST
      });
    } else {
      subtitle =
        occupants.length > 0
          ? `Under raid ${Math.round(hex.pillageProgress)}% · ${formatEnemySummary(occupants)}`
          : hex.pillageProgress > 0
            ? `Recovering · Pillage ${Math.round(hex.pillageProgress)}%`
            : 'Intact supply croft (+2 supply / pulse)';
    }
  } else if (hex.kind === 'keep') {
    subtitle = 'Central Keep — must survive 180s';
    if (hex.hp < hex.maxHp) {
      actions.push({
        id: 'repair-hex',
        label: 'Mend Keep',
        cost: REPAIR_COST,
        icon: 'hammer',
        primary: true,
        disabled: state.supply < REPAIR_COST
      });
    }
  } else if (hex.kind === 'ward') {
    subtitle = state.fallbackActive
      ? 'Inner Ward · Fallback defense active'
      : 'Inner Ward courtyard';
  } else {
    const occupants = state.enemies.filter((e) => e.hp > 0 && e.hexKey === hex.key);
    subtitle =
      occupants.length > 0
        ? `Outer approach · ${formatEnemySummary(occupants)}`
        : 'Outer approach hex';
  }

  if (actions.length === 0) {
    actions.push({
      id: 'jump-barracks',
      label: 'Select Barracks',
      cost: null,
      icon: 'barracks',
      primary: false,
      disabled: false
    });
  }

  return { subtitle, actions };
}

export function renderHud(els, state, uiState) {
  const remaining = Math.max(0, state.duration - state.elapsed);
  els.clockValue.textContent = formatClock(remaining, 'ceil');
  els.supplyValue.textContent = String(state.supply);

  const hamlets = getHamletStatus(state);
  const pressure = getPressureMultiplier(state);
  const income = getIncomePerPulse(state);
  const barracks = state.hexes[hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r)];

  els.hamletsStat.textContent = `${hamlets.intact}/${hamlets.total} crofts (+${income})`;
  els.pressureStat.textContent = `Wave ${pressure.toFixed(1)}x`;

  if (barracks && barracks.breached) {
    els.fallbackStat.textContent = 'Bastion fallen';
    els.fallbackStat.dataset.tone = 'danger';
  } else if (state.fallbackActive) {
    els.fallbackStat.textContent = 'Fallback';
    els.fallbackStat.dataset.tone = 'accent';
  } else if (barracks && barracks.barracksTier >= 1) {
    els.fallbackStat.textContent = 'Bastion ready';
    els.fallbackStat.dataset.tone = 'positive';
  } else {
    els.fallbackStat.textContent = 'No fallback';
    els.fallbackStat.dataset.tone = 'muted';
  }

  // Control button states (avoid replacing innerHTML unless paused state changed)
  const pauseKey = uiState.paused ? 'play' : 'pause';
  if (els.pauseBtn.dataset.icon !== pauseKey) {
    els.pauseBtn.innerHTML = uiState.paused ? ICONS.play : ICONS.pause;
    els.pauseBtn.dataset.icon = pauseKey;
  }
  els.pauseBtn.setAttribute('aria-label', uiState.paused ? 'Resume siege' : 'Pause siege');
  els.speedBtn.textContent = `${uiState.speed}x`;
  els.speedBtn.setAttribute('aria-pressed', uiState.speed === 2 ? 'true' : 'false');
  els.hapticsBtn.setAttribute('aria-pressed', uiState.hapticsEnabled ? 'true' : 'false');

  // Selected hex inspector + thumb deck
  const hex = state.hexes[state.selectedHexKey];
  const { subtitle, actions } = describeHexActions(state, hex);

  els.hexTitle.textContent = hex ? hex.label : 'No hex selected';
  els.hexMeta.textContent = subtitle;

  if (hex && hex.maxHp > 0) {
    const pct = Math.max(0, Math.min(100, Math.round((hex.hp / hex.maxHp) * 100)));
    els.hexHpText.textContent = `${Math.ceil(hex.hp)}/${hex.maxHp}`;
    els.hexHpFill.style.width = `${pct}%`;
    els.hexHpWrap.hidden = false;
  } else {
    els.hexHpWrap.hidden = true;
  }

  const actionsSig = actions
    .map((a) => `${a.id}:${a.label}:${a.cost}:${a.disabled ? 1 : 0}:${a.primary ? 1 : 0}`)
    .join('|');

  if (els.actionRow.dataset.sig !== actionsSig) {
    els.actionRow.dataset.sig = actionsSig;
    els.actionRow.innerHTML = actions
      .map((act) => {
        const cls = act.primary ? 'thumb-btn is-primary' : 'thumb-btn';
        const costHtml = act.cost !== null ? `<span class="btn-cost">${act.cost}</span>` : '';
        return `
          <button
            type="button"
            class="${cls}"
            data-action="${act.id}"
            ${act.disabled ? 'disabled' : ''}
          >
            <span class="btn-icon">${ICONS[act.icon] || ''}</span>
            <span class="btn-label">${act.label}</span>
            ${costHtml}
          </button>
        `;
      })
      .join('');
  }

  if (uiState.feedback) {
    els.feedbackLine.textContent = uiState.feedback;
    els.feedbackLine.dataset.critical = uiState.feedbackCritical ? 'true' : 'false';
    els.feedbackLine.hidden = false;
  } else {
    els.feedbackLine.hidden = true;
    els.feedbackLine.dataset.critical = 'false';
  }

  // End overlay
  if (state.phase !== 'playing') {
    els.endOverlay.hidden = false;
    const won = state.phase === 'won';
    els.endTitle.textContent = won ? 'Rampart held for 180s' : 'Keep fallen';
    let victorySub = 'The outer crofts and stone walls endured until dawn relief';
    if (won) {
      if (barracks && barracks.breached) {
        victorySub = 'The outer walls and bastion fell, yet the central Keep held until dawn relief';
      } else if (state.fallbackActive) {
        victorySub = 'The outer walls broke, but the Barracks bastion held the inner ward until dawn relief';
      } else if (state.stats.wallsBreached > 0) {
        victorySub = 'The ramparts bore breaches, yet the Keep endured until dawn relief';
      } else if (hamlets.pillaged > 0) {
        victorySub = 'Outer crofts burned, yet the stone ramparts held until dawn relief';
      }
    }
    els.endSubtitle.textContent = won ? victorySub : state.lossReason;
    els.endStats.innerHTML = `
      <div class="stat-cell"><span class="stat-label">Time</span><span class="stat-val">${formatClock(state.elapsed, 'floor')}</span></div>
      <div class="stat-cell"><span class="stat-label">Raiders</span><span class="stat-val">${state.stats.raidersDefeated}</span></div>
      <div class="stat-cell"><span class="stat-label">Volleys</span><span class="stat-val">${state.stats.boltsFired + state.stats.catapultVolleys}</span></div>
      <div class="stat-cell"><span class="stat-label">Breaches</span><span class="stat-val">${state.stats.wallsBreached}</span></div>
    `;
  } else {
    els.endOverlay.hidden = true;
  }
}
