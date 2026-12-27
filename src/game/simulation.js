import {
  BARRACKS_COORD,
  BARRACKS_TIERS,
  ENEMY_ARCHETYPES,
  GATEHOUSE_COORDS,
  GATEHOUSE_TIERS,
  HAMLET_COORDS,
  INCOME_INTERVAL,
  KEEP_COORD,
  MATCH_DURATION,
  REPAIR_COST,
  REPAIR_HP,
  REPAIR_SCALING_CLEAR,
  RESTORE_HAMLET_COST,
  TICK_DT,
  WEAPON_SPECS
} from './constants.js';
import { generateHexRadius, hexDistance, hexKey, hexNeighbors } from './hex.js';

function nextRand(state) {
  let t = (state.rngState += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function makeHexLabel(kind, q, r) {
  if (kind === 'keep') return 'Central Keep';
  if (kind === 'barracks') return 'Interior Barracks';
  if (kind === 'ward') return 'Inner Ward';
  if (kind === 'gatehouse') {
    const match = GATEHOUSE_COORDS.find((g) => g.q === q && g.r === r);
    return match ? match.label : 'Gatehouse';
  }
  if (kind === 'wall') return 'Curtain Wall';
  if (kind === 'hamlet') {
    const match = HAMLET_COORDS.find((h) => h.q === q && h.r === r);
    return match ? match.label : 'Outer Hamlet';
  }
  return 'Outer Field';
}

export function createGameState(seed = 20260417) {
  const rawCoords = generateHexRadius(3);
  const gateSet = new Set(GATEHOUSE_COORDS.map((c) => hexKey(c.q, c.r)));
  const hamletSet = new Set(HAMLET_COORDS.map((c) => hexKey(c.q, c.r)));
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);
  const keepKey = hexKey(KEEP_COORD.q, KEEP_COORD.r);

  const hexes = {};
  const ring3Keys = [];

  for (const c of rawCoords) {
    let kind = 'field';
    if (c.key === keepKey) kind = 'keep';
    else if (c.key === barracksKey) kind = 'barracks';
    else if (c.ring === 1) kind = 'ward';
    else if (c.ring === 2 && gateSet.has(c.key)) kind = 'gatehouse';
    else if (c.ring === 2) kind = 'wall';
    else if (c.ring === 3 && hamletSet.has(c.key)) kind = 'hamlet';

    const hex = {
      key: c.key,
      q: c.q,
      r: c.r,
      ring: c.ring,
      kind,
      label: makeHexLabel(kind, c.q, c.r),
      hp: 0,
      maxHp: 0,
      breached: false,
      scalingProgress: 0,
      // Wall weapons
      weapon: null,
      weaponLevel: 0,
      weaponCooldown: 0,
      // Gatehouse
      gateMaterial: kind === 'gatehouse' ? 'wood' : null,
      armor: 0,
      // Barracks
      barracksTier: kind === 'barracks' ? 0 : null,
      // Hamlet
      pillaged: false,
      pillageProgress: 0
    };

    if (kind === 'keep') {
      hex.hp = 220;
      hex.maxHp = 220;
    } else if (kind === 'barracks') {
      hex.hp = BARRACKS_TIERS[0].maxHp;
      hex.maxHp = BARRACKS_TIERS[0].maxHp;
    } else if (kind === 'wall') {
      hex.hp = 150;
      hex.maxHp = 150;
    } else if (kind === 'gatehouse') {
      hex.hp = GATEHOUSE_TIERS.wood.maxHp;
      hex.maxHp = GATEHOUSE_TIERS.wood.maxHp;
      hex.armor = GATEHOUSE_TIERS.wood.armor;
    }

    if (c.ring === 3) {
      ring3Keys.push(c.key);
    }

    hexes[c.key] = hex;
  }

  // Order Ring-3 rim hexes consecutively around the perimeter by polar angle
  ring3Keys.sort((aKey, bKey) => {
    const a = hexes[aKey];
    const b = hexes[bKey];
    const angA = Math.atan2(1.5 * a.r, Math.sqrt(3) * (a.q + a.r / 2));
    const angB = Math.atan2(1.5 * b.r, Math.sqrt(3) * (b.q + b.r / 2));
    return angA - angB;
  });

  return {
    seed,
    rngState: seed >>> 0,
    phase: 'playing', // 'playing' | 'won' | 'lost'
    lossReason: '',
    elapsed: 0,
    tickCount: 0,
    duration: MATCH_DURATION,
    supply: 85,
    incomeTimer: INCOME_INTERVAL,
    waveTimer: 3.0,
    waveNumber: 0,
    nextEnemyId: 1,
    enemies: [],
    projectiles: [], // ephemeral visual bolts/stones
    flashes: [], // ephemeral visual impact/breach alerts
    selectedHexKey: hexKey(1, -2), // North Gate selected by default
    fallbackActive: false,
    fallbackTriggeredAt: null,
    stats: {
      raidersDefeated: 0,
      boltsFired: 0,
      catapultVolleys: 0,
      wallsBreached: 0,
      hamletsPillaged: 0,
      supplyEarned: 85
    },
    ring3Keys,
    hexes
  };
}

export function getHamletStatus(state) {
  let intact = 0;
  let pillaged = 0;
  for (const h of Object.values(state.hexes)) {
    if (h.kind === 'hamlet') {
      if (h.pillaged) pillaged++;
      else intact++;
    }
  }
  return { intact, pillaged, total: intact + pillaged };
}

export function getPressureMultiplier(state) {
  const { pillaged } = getHamletStatus(state);
  const timeFactor = Math.min(1, state.elapsed / state.duration) * 0.45;
  return Number((1 + timeFactor + pillaged * 0.14).toFixed(3));
}

export function getIncomePerPulse(state) {
  const { intact } = getHamletStatus(state);
  return 6 + intact * 2;
}

export function selectHex(state, key) {
  if (!state.hexes[key]) return { ok: false, reason: 'Invalid hex' };
  state.selectedHexKey = key;
  return { ok: true };
}

export function buildWeapon(state, key, weaponType) {
  if (state.phase !== 'playing') return { ok: false, reason: 'Siege has ended' };
  const hex = state.hexes[key];
  if (!hex || hex.kind !== 'wall') return { ok: false, reason: 'Weapons mount on Curtain Walls only' };
  if (hex.breached) return { ok: false, reason: 'Wall is breached' };
  if (hex.weapon) return { ok: false, reason: 'Wall already holds an engine' };
  const spec = WEAPON_SPECS[weaponType];
  if (!spec) return { ok: false, reason: 'Unknown siege engine' };
  if (state.supply < spec.buildCost) return { ok: false, reason: 'Insufficient supply' };

  state.supply -= spec.buildCost;
  hex.weapon = spec.id;
  hex.weaponLevel = 1;
  hex.weaponCooldown = 0.25;
  return { ok: true, weapon: spec.id, level: 1 };
}

export function upgradeWeapon(state, key) {
  if (state.phase !== 'playing') return { ok: false, reason: 'Siege has ended' };
  const hex = state.hexes[key];
  if (!hex || hex.kind !== 'wall' || !hex.weapon) return { ok: false, reason: 'No engine installed' };
  if (hex.breached) return { ok: false, reason: 'Wall is breached' };
  const spec = WEAPON_SPECS[hex.weapon];
  const currentLvl = spec.levels[hex.weaponLevel];
  if (!currentLvl || currentLvl.upgradeCost === 0) return { ok: false, reason: 'Engine at max tier' };
  if (state.supply < currentLvl.upgradeCost) return { ok: false, reason: 'Insufficient supply' };

  state.supply -= currentLvl.upgradeCost;
  hex.weaponLevel += 1;
  hex.weaponCooldown = Math.min(hex.weaponCooldown, 0.25);
  return { ok: true, weapon: hex.weapon, level: hex.weaponLevel };
}

export function upgradeGatehouse(state, key) {
  if (state.phase !== 'playing') return { ok: false, reason: 'Siege has ended' };
  const hex = state.hexes[key];
  if (!hex || hex.kind !== 'gatehouse') return { ok: false, reason: 'Select a Gatehouse' };
  if (hex.breached) return { ok: false, reason: 'Gatehouse is breached' };
  const tier = GATEHOUSE_TIERS[hex.gateMaterial];
  if (!tier || !tier.next) return { ok: false, reason: 'Gatehouse is already steel' };
  if (state.supply < tier.upgradeCost) return { ok: false, reason: 'Insufficient supply' };

  const nextTier = GATEHOUSE_TIERS[tier.next];
  const hpGain = nextTier.maxHp - hex.maxHp;
  state.supply -= tier.upgradeCost;
  hex.gateMaterial = nextTier.material;
  hex.maxHp = nextTier.maxHp;
  hex.hp = Math.min(hex.maxHp, hex.hp + hpGain);
  hex.armor = nextTier.armor;
  return { ok: true, material: hex.gateMaterial };
}

export function upgradeBarracks(state, key = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r)) {
  if (state.phase !== 'playing') return { ok: false, reason: 'Siege has ended' };
  const hex = state.hexes[key];
  if (!hex || hex.kind !== 'barracks') return { ok: false, reason: 'Select the Interior Barracks' };
  if (hex.breached) return { ok: false, reason: 'Barracks has fallen' };
  const current = BARRACKS_TIERS[hex.barracksTier];
  if (!current || hex.barracksTier >= BARRACKS_TIERS.length - 1) {
    return { ok: false, reason: 'Barracks at citadel tier' };
  }
  if (state.supply < current.upgradeCost) return { ok: false, reason: 'Insufficient supply' };

  const next = BARRACKS_TIERS[hex.barracksTier + 1];
  const hpGain = next.maxHp - hex.maxHp;
  state.supply -= current.upgradeCost;
  hex.barracksTier = next.tier;
  hex.maxHp = next.maxHp;
  hex.hp = Math.min(hex.maxHp, hex.hp + hpGain);
  hex.armor = next.armor;
  hex.weaponCooldown = 0.25;
  return { ok: true, tier: hex.barracksTier };
}

export function repairHex(state, key) {
  if (state.phase !== 'playing') return { ok: false, reason: 'Siege has ended' };
  const hex = state.hexes[key];
  if (!hex || !['wall', 'gatehouse', 'barracks', 'keep'].includes(hex.kind)) {
    return { ok: false, reason: 'Cannot fortify this hex' };
  }
  if (hex.breached) return { ok: false, reason: 'Cannot repair breached structure' };
  const needsRepair = hex.hp < hex.maxHp || hex.scalingProgress > 0;
  if (!needsRepair) return { ok: false, reason: 'Structure already intact' };
  if (state.supply < REPAIR_COST) return { ok: false, reason: 'Insufficient supply' };

  state.supply -= REPAIR_COST;
  hex.hp = Math.min(hex.maxHp, hex.hp + REPAIR_HP);
  hex.scalingProgress = Math.max(0, hex.scalingProgress - REPAIR_SCALING_CLEAR);
  return { ok: true, hp: hex.hp };
}

export function restoreHamlet(state, key) {
  if (state.phase !== 'playing') return { ok: false, reason: 'Siege has ended' };
  const hex = state.hexes[key];
  if (!hex || hex.kind !== 'hamlet') return { ok: false, reason: 'Select a pillaged Hamlet' };
  if (!hex.pillaged) return { ok: false, reason: 'Hamlet is intact' };
  const occupied = state.enemies.some((e) => e.hp > 0 && e.hexKey === key);
  if (occupied) return { ok: false, reason: 'Clear raiders on this hamlet first' };
  if (state.supply < RESTORE_HAMLET_COST) return { ok: false, reason: 'Insufficient supply' };

  state.supply -= RESTORE_HAMLET_COST;
  hex.pillaged = false;
  hex.pillageProgress = 0;
  return { ok: true };
}

export function spawnEnemy(state, type, spawnKey) {
  const arch = ENEMY_ARCHETYPES[type] || ENEMY_ARCHETYPES.skirmisher;
  const hex = state.hexes[spawnKey];
  if (!hex) return null;
  const pressure = getPressureMultiplier(state);
  const scaledHp = Math.round(arch.baseHp * (1 + (pressure - 1) * 0.35));
  const enemy = {
    id: state.nextEnemyId++,
    type: arch.type,
    label: arch.label,
    hexKey: hex.key,
    q: hex.q,
    r: hex.r,
    hp: scaledHp,
    maxHp: scaledHp,
    moveTickCounter: 0,
    scaling: false,
    pillaging: false,
    targetHexKey: null
  };
  state.enemies.push(enemy);
  return enemy;
}

function spawnWave(state) {
  state.waveNumber += 1;
  const pressure = getPressureMultiplier(state);
  const progress = Math.min(1, state.elapsed / state.duration);
  const baseCount = progress < 0.25 ? 2 : progress < 0.65 ? 3 : 4;
  const extra = pressure >= 1.35 && state.waveNumber % 2 === 0 ? 1 : 0;
  const count = baseCount + extra;

  const rim = state.ring3Keys;
  const anchorIdx = Math.floor(nextRand(state) * rim.length);

  for (let i = 0; i < count; i++) {
    // Cluster pairs sometimes so catapult AoE shines, plus spread raids
    const offset = i === 1 && count >= 3 ? 0 : Math.floor(nextRand(state) * 5) - 2;
    const idx = (anchorIdx + offset + rim.length) % rim.length;
    const spawnKey = rim[idx];
    const roll = nextRand(state);
    let type = 'skirmisher';
    if (progress > 0.15 && roll > 0.42 && roll <= 0.78) type = 'scaler';
    else if (progress > 0.30 && roll > 0.78) type = 'ram';
    spawnEnemy(state, type, spawnKey);
  }
}

function isWalkableHex(hex) {
  const isBarrier = (hex.kind === 'wall' || hex.kind === 'gatehouse') && !hex.breached;
  return !isBarrier && hex.kind !== 'keep';
}

function chooseStepToward(state, enemy, destHex) {
  const cur = state.hexes[enemy.hexKey];
  if (!cur || !destHex || cur.key === destHex.key) return null;

  const arch = ENEMY_ARCHETYPES[enemy.type];
  const maxAllowedRing = cur.ring <= 2 ? cur.ring : 3;

  const candidates = hexNeighbors(cur.q, cur.r)
    .map((n) => state.hexes[hexKey(n.q, n.r)])
    .filter((nb) => nb && isWalkableHex(nb) && nb.ring <= maxAllowedRing);

  if (candidates.length === 0) return null;

  // Deterministic reverse BFS from destHex across walkable hexes prevents Ring-3 oscillation around barriers
  const distMap = new Map([[destHex.key, 0]]);
  const queue = [destHex];
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const nextDist = distMap.get(u.key) + 1;
    for (const n of hexNeighbors(u.q, u.r)) {
      const v = state.hexes[hexKey(n.q, n.r)];
      if (!v || distMap.has(v.key)) continue;
      if (!isWalkableHex(v) || v.ring > maxAllowedRing) continue;
      distMap.set(v.key, nextDist);
      queue.push(v);
    }
  }

  let best = null;
  let bestScore = Infinity;
  for (const nb of candidates) {
    const bfsDist = distMap.has(nb.key) ? distMap.get(nb.key) : 100 + hexDistance(nb, destHex);
    const hamletBonus = arch.prefersHamlet && nb.kind === 'hamlet' && !nb.pillaged ? -1 : 0;
    const score = bfsDist * 100 + hexDistance(nb, destHex) * 5 + hamletBonus;
    if (score < bestScore) {
      bestScore = score;
      best = nb;
    }
  }
  return best;
}

function findDestinationForEnemy(state, enemy) {
  const cur = state.hexes[enemy.hexKey];
  const arch = ENEMY_ARCHETYPES[enemy.type];

  // Already on a breached Ring 2 hex or inside Ring 1: advance inward to fortified Barracks first, else Keep
  if (cur.ring <= 1 || (cur.ring === 2 && cur.breached)) {
    const barracks = state.hexes[hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r)];
    if (barracks && !barracks.breached && barracks.barracksTier >= 1) {
      return barracks;
    }
    return state.hexes[hexKey(KEEP_COORD.q, KEEP_COORD.r)];
  }

  // Funnel toward a Ring-2 breach within distance 2-3 (or any breach for non-scaling raiders)
  const breachedPerimeter = Object.values(state.hexes).filter(
    (h) => h.ring === 2 && h.breached
  );
  if (breachedPerimeter.length > 0) {
    breachedPerimeter.sort((a, b) => hexDistance(cur, a) - hexDistance(cur, b));
    const nearestBreach = breachedPerimeter[0];
    if (enemy.type !== 'scaler' || hexDistance(cur, nearestBreach) <= 3) {
      return nearestBreach;
    }
  }

  // On Ring 3, skirmishers (prefersHamlet) seek nearest unpillaged hamlet within distance <= 3
  if (cur.ring === 3 && arch.prefersHamlet) {
    const unpillagedHamlets = Object.values(state.hexes).filter(
      (h) => h.kind === 'hamlet' && !h.pillaged && hexDistance(cur, h) <= 3
    );
    if (unpillagedHamlets.length > 0) {
      unpillagedHamlets.sort((a, b) => hexDistance(cur, a) - hexDistance(cur, b));
      return unpillagedHamlets[0];
    }
  }

  // Rams prefer Gatehouses; scalers prefer Curtain Walls
  const ring2Intact = Object.values(state.hexes).filter(
    (h) => h.ring === 2 && !h.breached
  );
  if (ring2Intact.length > 0) {
    const preferred = ring2Intact.filter((h) =>
      enemy.type === 'ram' ? h.kind === 'gatehouse' : h.kind === 'wall'
    );
    const pool = preferred.length > 0 ? preferred : ring2Intact;
    pool.sort((a, b) => hexDistance(cur, a) - hexDistance(cur, b));
    return pool[0];
  }

  return state.hexes[hexKey(KEEP_COORD.q, KEEP_COORD.r)];
}

function handlePerimeterBreach(state, hex) {
  if (hex.breached) return;
  hex.breached = true;
  hex.hp = 0;
  hex.scalingProgress = 0;
  hex.weapon = null;
  hex.weaponLevel = 0;
  state.stats.wallsBreached += 1;

  state.flashes.push({
    key: hex.key,
    kind: 'breach',
    ttl: 1.5,
    maxTtl: 1.5
  });

  const barracks = state.hexes[hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r)];
  if (!barracks || (!state.fallbackActive && (barracks.breached || barracks.barracksTier < 1))) {
    state.phase = 'lost';
    state.lossReason = `${hex.label} breached before the Interior Barracks was fortified`;
    return;
  }

  if (!state.fallbackActive) {
    state.fallbackActive = true;
    state.fallbackTriggeredAt = state.elapsed;
    barracks.hp = Math.min(barracks.maxHp, barracks.hp + 45);
    state.flashes.push({
      key: barracks.key,
      kind: 'fallback',
      ttl: 2.0,
      maxTtl: 2.0
    });
  }
}

function damageEnemy(state, enemy, amount) {
  if (enemy.hp <= 0) return false;
  enemy.hp = Math.max(0, enemy.hp - amount);
  if (enemy.hp === 0) {
    const arch = ENEMY_ARCHETYPES[enemy.type];
    state.stats.raidersDefeated += 1;
    state.supply += arch.bounty;
    state.stats.supplyEarned += arch.bounty;
    return true;
  }
  return false;
}

function fireDefenseEngines(state, dt) {
  const allHexes = Object.values(state.hexes);

  // Decrement weapon & armed barracks cooldowns every tick, even during zero-enemy lulls
  for (const hex of allHexes) {
    if (hex.breached) continue;
    if ((hex.kind === 'wall' && hex.weapon) || (hex.kind === 'barracks' && hex.barracksTier >= 1)) {
      hex.weaponCooldown = Math.max(0, hex.weaponCooldown - dt);
    }
  }

  const living = state.enemies.filter((e) => e.hp > 0);
  if (living.length === 0) return;

  for (const hex of allHexes) {
    if (hex.breached) continue;

    // Wall Ballista & Catapult
    if (hex.kind === 'wall' && hex.weapon) {
      if (hex.weaponCooldown > 0) continue;

      const spec = WEAPON_SPECS[hex.weapon];
      const lvl = spec.levels[hex.weaponLevel];
      const inRange = living.filter((e) => e.hp > 0 && hexDistance(hex, e) <= lvl.range);
      if (inRange.length === 0) continue;

      if (hex.weapon === 'ballista') {
        // Prioritize active scalers first, then closest to Keep, then lowest HP
        inRange.sort((a, b) => {
          if (a.scaling !== b.scaling) return a.scaling ? -1 : 1;
          const da = hexDistance(KEEP_COORD, a);
          const db = hexDistance(KEEP_COORD, b);
          if (da !== db) return da - db;
          return a.hp - b.hp;
        });
        const target = inRange[0];
        const totalDmg = lvl.damage + (target.scaling ? lvl.scalerBonus : 0);
        damageEnemy(state, target, totalDmg);

        if (target.targetHexKey && state.hexes[target.targetHexKey]) {
          const wall = state.hexes[target.targetHexKey];
          wall.scalingProgress = Math.max(0, wall.scalingProgress - lvl.scalingKnockback);
        }
        if (target.hp <= 0) target.scaling = false;

        hex.weaponCooldown = lvl.cooldown;
        state.stats.boltsFired += 1;
        state.projectiles.push({
          kind: 'bolt',
          fromKey: hex.key,
          toKey: target.hexKey,
          ttl: 0.32,
          maxTtl: 0.32
        });
      } else if (hex.weapon === 'catapult') {
        // Pick target hex that maximizes cluster hits in splashRadius (prefer outer hamlets/clusters)
        let bestCenter = null;
        let bestScore = -1;
        for (const candidate of inRange) {
          const clusterCount = living.filter(
            (e) => e.hp > 0 && hexDistance(candidate, e) <= lvl.splashRadius
          ).length;
          const cHex = state.hexes[candidate.hexKey];
          const pillageBonus = cHex && cHex.kind === 'hamlet' && !cHex.pillaged ? 0.5 : 0;
          const score = clusterCount + pillageBonus;
          if (score > bestScore) {
            bestScore = score;
            bestCenter = candidate;
          }
        }
        if (!bestCenter) continue;

        const centerCoord = { q: bestCenter.q, r: bestCenter.r };
        for (const e of living) {
          if (e.hp <= 0) continue;
          const d = hexDistance(centerCoord, e);
          if (d === 0) {
            damageEnemy(state, e, lvl.damage);
          } else if (d <= lvl.splashRadius) {
            damageEnemy(state, e, lvl.splashDamage);
          }
        }

        hex.weaponCooldown = lvl.cooldown;
        state.stats.catapultVolleys += 1;
        state.projectiles.push({
          kind: 'stone',
          fromKey: hex.key,
          toKey: bestCenter.hexKey,
          ttl: 0.55,
          maxTtl: 0.55,
          impactTriggered: false
        });
      }
    }

    // Armed Interior Barracks Bastion auto-fire
    if (hex.kind === 'barracks' && hex.barracksTier >= 1) {
      if (hex.weaponCooldown > 0) continue;
      const tierSpec = BARRACKS_TIERS[hex.barracksTier];
      const inRange = living.filter((e) => e.hp > 0 && hexDistance(hex, e) <= tierSpec.range);
      if (inRange.length === 0) continue;

      inRange.sort((a, b) => hexDistance(hex, a) - hexDistance(hex, b) || a.hp - b.hp);
      const shots = Math.min(tierSpec.targets || 1, inRange.length);
      for (let i = 0; i < shots; i++) {
        const target = inRange[i];
        damageEnemy(state, target, tierSpec.damage);
        state.stats.boltsFired += 1;
        state.projectiles.push({
          kind: 'bolt',
          fromKey: hex.key,
          toKey: target.hexKey,
          ttl: 0.32,
          maxTtl: 0.32
        });
      }
      const cdMult = state.fallbackActive ? 0.75 : 1.0;
      hex.weaponCooldown = tierSpec.cooldown * cdMult;
    }
  }
}

function updateEnemies(state, dt) {
  const allHexes = Object.values(state.hexes);
  const breachedPerimeter = allHexes.filter((h) => h.ring === 2 && h.breached);
  const unpillagedHamlets = allHexes.filter((h) => h.kind === 'hamlet' && !h.pillaged);
  const intactGatehouses = allHexes.filter((h) => h.kind === 'gatehouse' && !h.breached);

  for (const enemy of state.enemies) {
    if (enemy.hp <= 0) continue;
    const arch = ENEMY_ARCHETYPES[enemy.type];
    const curHex = state.hexes[enemy.hexKey];
    enemy.scaling = false;
    enemy.pillaging = false;
    enemy.targetHexKey = null;

    // Check breach funneling early so raiders rushing an open breach don't stall on Ring-3 hamlets
    const shouldFunnelBreach =
      curHex.ring === 3 &&
      breachedPerimeter.length > 0 &&
      (enemy.type !== 'scaler' ||
        breachedPerimeter.some((b) => hexDistance(curHex, b) <= 3));

    // 1. Pillaging an intact outer Hamlet (unless rushing an open breach)
    if (curHex.kind === 'hamlet' && !curHex.pillaged && !shouldFunnelBreach) {
      enemy.pillaging = true;
      curHex.pillageProgress = Math.min(100, curHex.pillageProgress + arch.pillageRate * dt);
      if (curHex.pillageProgress >= 100 && !curHex.pillaged) {
        curHex.pillaged = true;
        state.stats.hamletsPillaged += 1;
        state.flashes.push({ key: curHex.key, kind: 'pillage', ttl: 1.0, maxTtl: 1.0 });
      }
      continue;
    }

    // 2. Check adjacent attackable targets
    const neighborHexes = hexNeighbors(curHex.q, curHex.r)
      .map((n) => state.hexes[hexKey(n.q, n.r)])
      .filter(Boolean);

    // On Ring 3: move along Ring 3 toward breaches, hamlets (skirmisher), or gatehouses (ram) before attacking intact Ring-2 hexes
    if (curHex.ring === 3) {
      const adjacentPerimeter = neighborHexes.filter((h) => h.ring === 2 && !h.breached);
      const adjacentBreach = neighborHexes.find((h) => h.ring === 2 && h.breached);

      const shouldSeekHamlet =
        arch.prefersHamlet &&
        unpillagedHamlets.some((h) => !h.pillaged && hexDistance(curHex, h) <= 3);

      const adjacentIntactGate = adjacentPerimeter.some((h) => h.kind === 'gatehouse');
      const shouldSeekGatehouse =
        enemy.type === 'ram' &&
        !adjacentIntactGate &&
        intactGatehouses.some((g) => !g.breached && hexDistance(curHex, g) <= 2);

      if (
        !adjacentBreach &&
        !shouldFunnelBreach &&
        !shouldSeekHamlet &&
        !shouldSeekGatehouse &&
        adjacentPerimeter.length > 0
      ) {
        // Rams prefer gatehouses; scalers prefer curtain walls; tie-break by lowest HP
        adjacentPerimeter.sort((a, b) => {
          if (enemy.type === 'ram' && a.kind !== b.kind) {
            return a.kind === 'gatehouse' ? -1 : 1;
          }
          if (enemy.type === 'scaler' && a.kind !== b.kind) {
            return a.kind === 'wall' ? -1 : 1;
          }
          return a.hp - b.hp;
        });
        const target = adjacentPerimeter[0];
        enemy.targetHexKey = target.key;

        if (target.kind === 'wall') {
          enemy.scaling = true;
          target.scalingProgress = Math.min(100, target.scalingProgress + arch.scalingRate * dt);
          target.hp = Math.max(0, target.hp - arch.wallDamage * dt);
          if (target.scalingProgress >= 100 && target.hp > 0) {
            // Ladder assault surge
            target.hp = Math.max(0, target.hp - 18);
            target.scalingProgress = 30;
            state.flashes.push({ key: target.key, kind: 'scaling', ttl: 0.7, maxTtl: 0.7 });
          }
          if (target.hp <= 0) {
            handlePerimeterBreach(state, target);
            if (state.phase !== 'playing') return;
            breachedPerimeter.push(target);
          }
        } else if (target.kind === 'gatehouse') {
          const reduced = arch.gateDamage * (1 - target.armor) * dt;
          target.hp = Math.max(0, target.hp - reduced);
          if (target.hp <= 0) {
            handlePerimeterBreach(state, target);
            if (state.phase !== 'playing') return;
            breachedPerimeter.push(target);
          }
        }
        continue;
      }
    }

    // Inside Ring 2 (on a breached wall) or Ring 1 (Inner Ward): attack Barracks if intact & fortified, else Keep
    if (curHex.ring <= 2) {
      const barracks = state.hexes[hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r)];
      const adjBarracks = neighborHexes.find((h) => h.kind === 'barracks' && !h.breached);
      const adjKeep = neighborHexes.find((h) => h.kind === 'keep' && !h.breached);

      if (adjBarracks && adjBarracks.barracksTier >= 1) {
        const barArmor = BARRACKS_TIERS[adjBarracks.barracksTier].armor || 0;
        enemy.targetHexKey = adjBarracks.key;
        adjBarracks.hp = Math.max(0, adjBarracks.hp - arch.innerDamage * (1 - barArmor) * dt);
        if (adjBarracks.hp <= 0) {
          adjBarracks.breached = true;
          state.flashes.push({ key: adjBarracks.key, kind: 'breach', ttl: 1.5, maxTtl: 1.5 });
        }
        continue;
      }

      if (adjKeep && barracks && !barracks.breached && barracks.barracksTier >= 1) {
        // Fortified Barracks garrison intercepts inner-ring assaults across the ward
        const barArmor = BARRACKS_TIERS[barracks.barracksTier].armor || 0;
        enemy.targetHexKey = barracks.key;
        barracks.hp = Math.max(0, barracks.hp - arch.innerDamage * (1 - barArmor) * dt);
        state.flashes.push({
          key: barracks.key,
          fromKey: curHex.key,
          kind: 'intercept',
          ttl: 0.4,
          maxTtl: 0.4
        });
        if (barracks.hp <= 0) {
          barracks.breached = true;
          state.flashes.push({ key: barracks.key, kind: 'breach', ttl: 1.5, maxTtl: 1.5 });
        }
        continue;
      }

      if (adjKeep && (!barracks || barracks.breached || barracks.barracksTier === 0)) {
        enemy.targetHexKey = adjKeep.key;
        adjKeep.hp = Math.max(0, adjKeep.hp - arch.innerDamage * dt);
        if (adjKeep.hp <= 0) {
          adjKeep.breached = true;
          state.phase = 'lost';
          state.lossReason = 'The central Keep fell after the fallback bastion broke';
          return;
        }
        continue;
      }
    }

    // 3. Otherwise advance toward destination
    enemy.moveTickCounter += 1;
    if (enemy.moveTickCounter >= arch.speedTicks) {
      enemy.moveTickCounter = 0;
      const dest = findDestinationForEnemy(state, enemy);
      const nextHex = chooseStepToward(state, enemy, dest);
      if (nextHex) {
        enemy.hexKey = nextHex.key;
        enemy.q = nextHex.q;
        enemy.r = nextHex.r;
      }
    }
  }

  // Prune defeated enemies
  state.enemies = state.enemies.filter((e) => e.hp > 0);

  // Passive decay of uncontested scaling ladders (-6/s) and unpillaged hamlets (-10/s)
  const activeScaledWalls = new Set();
  const occupiedHexes = new Set();
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    occupiedHexes.add(e.hexKey);
    if (e.scaling && e.targetHexKey) {
      activeScaledWalls.add(e.targetHexKey);
    }
  }
  for (const hex of allHexes) {
    if (hex.kind === 'wall' && !hex.breached && hex.scalingProgress > 0 && !activeScaledWalls.has(hex.key)) {
      hex.scalingProgress = Math.max(0, Number((hex.scalingProgress - 6 * dt).toFixed(3)));
    }
    if (hex.kind === 'hamlet' && !hex.pillaged && hex.pillageProgress > 0 && !occupiedHexes.has(hex.key)) {
      hex.pillageProgress = Math.max(0, Number((hex.pillageProgress - 10 * dt).toFixed(3)));
    }
  }
}

export function tickOnce(state) {
  if (state.phase !== 'playing') return state;

  const dt = TICK_DT;
  state.tickCount += 1;
  state.elapsed = Number((state.elapsed + dt).toFixed(3));

  // Decay ephemeral UI particles
  state.projectiles = state.projectiles
    .map((p) => ({ ...p, ttl: p.ttl - dt }))
    .filter((p) => p.ttl > 0);
  state.flashes = state.flashes
    .map((f) => ({ ...f, ttl: f.ttl - dt }))
    .filter((f) => f.ttl > 0);

  // Supply pulse
  state.incomeTimer -= dt;
  if (state.incomeTimer <= 0) {
    state.incomeTimer += INCOME_INTERVAL;
    const gain = getIncomePerPulse(state);
    state.supply += gain;
    state.stats.supplyEarned += gain;
  }

  // Wave spawn (faster under pillage pressure)
  const pressure = getPressureMultiplier(state);
  state.waveTimer -= dt * Math.min(1.4, pressure);
  if (state.waveTimer <= 0) {
    spawnWave(state);
    const baseCd = state.elapsed < 60 ? 10.0 : state.elapsed < 120 ? 8.5 : 7.0;
    state.waveTimer = baseCd;
  }

  // Defensive towers & Barracks fire
  fireDefenseEngines(state, dt);

  // Enemy actions (pillage, scale, batter, march)
  updateEnemies(state, dt);
  if (state.phase !== 'playing') return state;

  // Victory check at 180s
  if (state.elapsed >= state.duration) {
    state.elapsed = state.duration;
    state.phase = 'won';
  }

  return state;
}

export function stepSimulation(state, seconds) {
  const steps = Math.max(0, Math.round(seconds / TICK_DT));
  for (let i = 0; i < steps; i++) {
    if (state.phase !== 'playing') break;
    tickOnce(state);
  }
  return state;
}

export function stepVisualEffects(vfx, dt) {
  if (!vfx || dt <= 0) return false;
  let active = false;

  for (let i = vfx.projectiles.length - 1; i >= 0; i--) {
    const p = vfx.projectiles[i];
    p.ttl -= dt;
    const t = 1 - Math.max(0, p.ttl) / p.maxTtl;
    if (p.kind === 'stone' && !p.impactTriggered && t >= 0.85) {
      p.impactTriggered = true;
      vfx.flashes.push({
        key: p.toKey,
        kind: 'impact',
        ttl: 0.45,
        maxTtl: 0.45
      });
    }
    if (p.ttl <= 0) {
      vfx.projectiles.splice(i, 1);
    }
    active = true;
  }

  for (let i = vfx.flashes.length - 1; i >= 0; i--) {
    const f = vfx.flashes[i];
    f.ttl -= dt;
    if (f.ttl <= 0) {
      vfx.flashes.splice(i, 1);
    }
    active = true;
  }

  return active;
}

export function getStateDigest(state) {
  const hexSummary = Object.values(state.hexes)
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((h) => `${h.key}:${Math.round(h.hp)}:${h.breached ? 1 : 0}:${h.pillaged ? 1 : 0}:${h.weapon || '-'}${h.weaponLevel}:${h.gateMaterial || '-'}:${h.barracksTier ?? '-'}`)
    .join('|');
  return `${state.elapsed}|${state.phase}|${state.supply}|${state.enemies.length}|${state.fallbackActive}|${hexSummary}`;
}
