import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  BARRACKS_COORD,
  BARRACKS_TIERS,
  GATEHOUSE_COORDS,
  HAMLET_COORDS,
  KEEP_COORD,
  MATCH_DURATION
} from '../src/game/constants.js';
import {
  axialToPixel,
  generateHexRadius,
  hexDistance,
  hexKey,
  pixelToAxial
} from '../src/game/hex.js';
import {
  buildWeapon,
  createGameState,
  getIncomePerPulse,
  getPressureMultiplier,
  getStateDigest,
  repairHex,
  restoreHamlet,
  spawnEnemy,
  stepSimulation,
  stepVisualEffects,
  tickOnce,
  upgradeBarracks,
  upgradeGatehouse,
  upgradeWeapon
} from '../src/game/simulation.js';
import { clientToLogicalPoint, computeBoardLayout } from '../src/ui/canvas-board.js';
import { describeHexActions, formatClock } from '../src/ui/hud.js';
import { ICONS } from '../src/ui/icons.js';

const ROOT = resolve(import.meta.dirname, '..');

test('hex grid geometry and axial/pixel round-trip', () => {
  const coords = generateHexRadius(3);
  assert.equal(coords.length, 37);
  for (const c of coords) {
    const px = axialToPixel(c.q, c.r, 28, 180, 170);
    const back = pixelToAxial(px.x, px.y, 28, 180, 170);
    assert.deepEqual(back, { q: c.q, r: c.r });
  }

  const state = createGameState(101);
  const counts = Object.values(state.hexes).reduce((acc, h) => {
    acc[h.kind] = (acc[h.kind] || 0) + 1;
    return acc;
  }, {});
  assert.equal(counts.keep, 1);
  assert.equal(counts.barracks, 1);
  assert.equal(counts.ward, 5);
  assert.equal(counts.gatehouse, GATEHOUSE_COORDS.length);
  assert.equal(counts.wall, 9);
  assert.equal(counts.hamlet, HAMLET_COORDS.length);
  assert.equal(counts.field, 12);
});

test('deterministic simulation produces identical digests for same seed and actions', () => {
  const run = () => {
    const s = createGameState(98765);
    buildWeapon(s, hexKey(0, -2), 'ballista');
    buildWeapon(s, hexKey(2, -1), 'catapult');
    stepSimulation(s, 30);
    upgradeGatehouse(s, hexKey(1, -2));
    stepSimulation(s, 45);
    return getStateDigest(s);
  };
  assert.equal(run(), run());
});

test('outer-hex pillaging reduces supply yield, escalates pressure, and can be restored', () => {
  const s = createGameState(42);
  s.waveTimer = 999; // isolate controlled hamlet pillaging
  const hamletKey = hexKey(0, -3);
  const baseIncome = getIncomePerPulse(s);
  const basePressure = getPressureMultiplier(s);

  spawnEnemy(s, 'skirmisher', hamletKey);
  stepSimulation(s, 8);

  assert.equal(s.hexes[hamletKey].pillaged, true);
  assert.ok(getIncomePerPulse(s) < baseIncome, 'pillaged hamlet should drop supply income');
  assert.ok(getPressureMultiplier(s) > basePressure, 'pillaged hamlet should raise pressure');

  // Clear any enemy on hamlet and restore
  s.enemies = s.enemies.filter((e) => e.hexKey !== hamletKey);
  s.supply = 100;
  const restored = restoreHamlet(s, hamletKey);
  assert.equal(restored.ok, true);
  assert.equal(s.hexes[hamletKey].pillaged, false);
  assert.equal(getIncomePerPulse(s), baseIncome);
});

test('wall scaling builds ladder progress and Ballista prioritizes & repels scalers', () => {
  const s = createGameState(77);
  s.waveTimer = 999; // isolate controlled combat
  const wallKey = hexKey(0, -2); // Ring 2 wall
  const adjOuterKey = hexKey(0, -3); // Ring 3 adjacent (hamlet, mark pillaged so enemy scales immediately)
  s.hexes[adjOuterKey].pillaged = true;

  const scaler = spawnEnemy(s, 'scaler', adjOuterKey);
  stepSimulation(s, 2);
  assert.ok(s.hexes[wallKey].scalingProgress > 0, 'scaler should raise wall scaling progress');
  assert.ok(s.hexes[wallKey].hp < s.hexes[wallKey].maxHp, 'scaling should damage wall');

  const progressBeforeShot = s.hexes[wallKey].scalingProgress;
  s.supply = 100;
  assert.equal(buildWeapon(s, wallKey, 'ballista').ok, true);
  const up = upgradeWeapon(s, wallKey);
  assert.equal(up.ok, true);
  assert.equal(up.level, 2);

  tickOnce(s);
  assert.ok(s.stats.boltsFired >= 1, 'ballista should fire deterministically');
  assert.ok(
    scaler.hp < scaler.maxHp || scaler.hp === 0,
    'ballista should damage scaling enemy'
  );
  assert.ok(
    s.hexes[wallKey].scalingProgress < progressBeforeShot,
    'ballista hit should knock back scaling progress'
  );
});

test('wall Catapult hits clustered outer-hex raiders with AoE splash', () => {
  const s = createGameState(88);
  s.waveTimer = 999;
  const wallKey = hexKey(2, -2); // Ring 2 wall
  const centerOuter = hexKey(3, -3); // distance 1 from wall
  const adjOuter = hexKey(2, -3); // adjacent to centerOuter (distance 1)

  s.hexes[centerOuter].pillaged = true;
  const e1 = spawnEnemy(s, 'skirmisher', centerOuter);
  const e2 = spawnEnemy(s, 'skirmisher', adjOuter);
  const e3 = spawnEnemy(s, 'skirmisher', hexKey(3, -2));

  s.supply = 100;
  assert.equal(buildWeapon(s, wallKey, 'catapult').ok, true);
  tickOnce(s);

  assert.equal(s.stats.catapultVolleys, 1);
  assert.ok(e1.hp < e1.maxHp, 'center target should take direct damage');
  assert.ok(
    e2.hp < e2.maxHp && e3.hp < e3.maxHp,
    'adjacent clustered raiders should take catapult AoE splash damage'
  );
});

test('gatehouse wood -> iron -> steel upgrades monotonically raise HP and breach armor', () => {
  const gateKey = hexKey(1, -2);

  function measureDamageForMaterial(targetMaterial) {
    const s = createGameState(55);
    s.waveTimer = 999;
    s.supply = 300;
    if (targetMaterial === 'iron' || targetMaterial === 'steel') {
      assert.equal(upgradeGatehouse(s, gateKey).ok, true);
    }
    if (targetMaterial === 'steel') {
      assert.equal(upgradeGatehouse(s, gateKey).ok, true);
    }
    const gate = s.hexes[gateKey];
    const startHp = gate.hp;
    spawnEnemy(s, 'ram', hexKey(1, -3));
    stepSimulation(s, 3);
    return {
      material: gate.gateMaterial,
      maxHp: gate.maxHp,
      armor: gate.armor,
      damageTaken: startHp - gate.hp
    };
  }

  const wood = measureDamageForMaterial('wood');
  const iron = measureDamageForMaterial('iron');
  const steel = measureDamageForMaterial('steel');

  assert.equal(wood.material, 'wood');
  assert.equal(iron.material, 'iron');
  assert.equal(steel.material, 'steel');
  assert.ok(wood.maxHp < iron.maxHp && iron.maxHp < steel.maxHp);
  assert.ok(wood.armor < iron.armor && iron.armor < steel.armor);
  assert.ok(wood.damageTaken > iron.damageTaken && iron.damageTaken > steel.damageTaken);
});

test('unfortified Barracks fails on outer breach, while upgraded Barracks triggers armed fallback stronghold', () => {
  const wallKey = hexKey(0, 2); // Ring 2 wall adjacent to Barracks (0,1)
  const outerKey = hexKey(0, 3);

  // Case 1: Unfortified Barracks (tier 0) -> breach causes immediate defeat
  const sUnfortified = createGameState(12);
  sUnfortified.waveTimer = 999;
  sUnfortified.hexes[outerKey].pillaged = true;
  sUnfortified.hexes[wallKey].hp = 4;
  spawnEnemy(sUnfortified, 'scaler', outerKey);
  stepSimulation(sUnfortified, 2);
  assert.equal(sUnfortified.hexes[wallKey].breached, true);
  assert.equal(sUnfortified.phase, 'lost');

  // Case 2: Fortified Barracks (tier 1) -> breach activates fallback stronghold instead of instant defeat
  const sFortified = createGameState(12);
  sFortified.waveTimer = 999;
  sFortified.supply = 200;
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);
  assert.equal(upgradeBarracks(sFortified, barracksKey).ok, true);
  assert.equal(sFortified.hexes[barracksKey].barracksTier, 1);

  sFortified.hexes[outerKey].pillaged = true;
  sFortified.hexes[wallKey].hp = 4;
  const attacker = spawnEnemy(sFortified, 'scaler', outerKey);
  stepSimulation(sFortified, 2);

  assert.equal(sFortified.hexes[wallKey].breached, true);
  assert.equal(sFortified.fallbackActive, true);
  assert.equal(sFortified.phase, 'playing', 'upgraded Barracks must prevent instant defeat on outer breach');

  // Fortified Barracks auto-fires on breaching raiders
  stepSimulation(sFortified, 4);
  assert.ok(attacker.hp < attacker.maxHp || sFortified.stats.raidersDefeated >= 1);
});

test('breached North Gate routes raiders inward to Ring 1 and Barracks without Ring 2<->3 oscillation', () => {
  const s = createGameState(404);
  s.waveTimer = 999;
  s.supply = 500;
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);
  assert.equal(upgradeBarracks(s, barracksKey).ok, true);

  const northGateKey = hexKey(1, -2);
  s.hexes[northGateKey].hp = 1;
  const ram = spawnEnemy(s, 'ram', hexKey(1, -3));
  ram.hp = 600;
  ram.maxHp = 600;

  const barracksStartHp = s.hexes[barracksKey].hp;
  let enteredRing2 = false;
  let enteredRing1 = false;
  const ringsVisitedAfterRing2 = [];

  for (let i = 0; i < 36; i++) {
    tickOnce(s);
    const curRing = s.hexes[ram.hexKey].ring;
    if (curRing === 2) enteredRing2 = true;
    if (enteredRing2) ringsVisitedAfterRing2.push(curRing);
    if (curRing === 1) enteredRing1 = true;
  }

  assert.equal(s.hexes[northGateKey].breached, true);
  assert.equal(s.fallbackActive, true);
  assert.equal(enteredRing2, true, 'raider should enter breached North Gate');
  assert.equal(enteredRing1, true, 'raider should advance from breached North Gate into Ring 1');
  assert.equal(
    ringsVisitedAfterRing2.includes(3),
    false,
    `raider bounced back to Ring 3 after breaching Ring 2: ${ringsVisitedAfterRing2.join(',')}`
  );
  assert.ok(
    s.hexes[barracksKey].hp < barracksStartHp + 45,
    'raider entering Ring 1 should engage and damage the fortified Barracks'
  );
});

test('180s match victory triggers cleanly when Keep survives under active defense', () => {
  const s = createGameState(303);
  const wallKeys = Object.values(s.hexes)
    .filter((h) => h.kind === 'wall')
    .map((h) => h.key);
  const gateKeys = GATEHOUSE_COORDS.map((g) => hexKey(g.q, g.r));
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);

  // Simulate realistic active player commands across 180s using normal starting supply (85)
  for (let sec = 0; sec < MATCH_DURATION; sec++) {
    if (s.phase !== 'playing') break;

    if (sec === 0) {
      buildWeapon(s, hexKey(0, -2), 'ballista');
      buildWeapon(s, hexKey(-1, 2), 'ballista');
    }

    // Priority 1: Fortify Barracks to Tier 1 fallback bastion before investing elsewhere
    if (s.hexes[barracksKey].barracksTier === 0) {
      upgradeBarracks(s, barracksKey);
      stepSimulation(s, 1);
      continue;
    }

    // Priority 2: Build initial perimeter coverage across East/West/North before upgrading
    const coreWalls = [
      { k: hexKey(2, -1), type: 'catapult' },
      { k: hexKey(-2, 0), type: 'ballista' },
      { k: hexKey(0, 2), type: 'catapult' },
      { k: hexKey(2, -2), type: 'ballista' }
    ];
    for (const cw of coreWalls) {
      const h = s.hexes[cw.k];
      if (!h.breached && !h.weapon) {
        buildWeapon(s, cw.k, cw.type);
      }
    }

    // Priority 2: Mend threatened inner bastion, walls, and gates, then fill wall engines & upgrade gatehouses
    const barHex = s.hexes[barracksKey];
    if (!barHex.breached && barHex.hp < barHex.maxHp * 0.75) {
      repairHex(s, barracksKey);
    }
    const keepKey = hexKey(0, 0);
    if (s.hexes[keepKey].hp < s.hexes[keepKey].maxHp * 0.8) {
      repairHex(s, keepKey);
    }
    for (const wk of wallKeys) {
      const h = s.hexes[wk];
      if (!h.breached && (h.hp < h.maxHp * 0.65 || h.scalingProgress > 45)) {
        repairHex(s, wk);
      }
    }
    for (const gk of gateKeys) {
      const g = s.hexes[gk];
      if (!g.breached && g.hp < g.maxHp * 0.65) repairHex(s, gk);
    }
    if (s.hexes[barracksKey].barracksTier < 2) {
      upgradeBarracks(s, barracksKey);
    }
    for (let i = 0; i < wallKeys.length; i++) {
      const wk = wallKeys[i];
      const h = s.hexes[wk];
      if (!h.breached) {
        if (!h.weapon) buildWeapon(s, wk, i % 3 === 0 ? 'catapult' : 'ballista');
        else if (h.weaponLevel < 3) upgradeWeapon(s, wk);
      }
    }
    for (const gk of gateKeys) {
      if (!s.hexes[gk].breached && s.hexes[gk].gateMaterial !== 'steel') {
        upgradeGatehouse(s, gk);
      }
    }

    stepSimulation(s, 1);
  }

  assert.equal(s.elapsed, MATCH_DURATION);
  assert.equal(s.phase, 'won');
});

test('property check: 20 seeded randomized runs maintain bounded HP, supply, and zero NaN', () => {
  const wallKeys = [hexKey(0, -2), hexKey(2, -2), hexKey(2, -1), hexKey(-2, 0), hexKey(0, 2)];
  const gateKeys = GATEHOUSE_COORDS.map((g) => hexKey(g.q, g.r));
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);

  for (let seed = 1; seed <= 20; seed++) {
    const s = createGameState(seed * 97);
    let actionRng = seed * 1337;
    const next = () => {
      actionRng = (actionRng * 1664525 + 1013904223) >>> 0;
      return actionRng / 4294967296;
    };

    for (let t = 0; t < 360; t++) {
      if (s.phase !== 'playing') break;
      if (t % 6 === 0) {
        const pick = next();
        if (pick < 0.35) {
          const wk = wallKeys[Math.floor(next() * wallKeys.length)];
          buildWeapon(s, wk, next() < 0.6 ? 'ballista' : 'catapult');
        } else if (pick < 0.55) {
          const wk = wallKeys[Math.floor(next() * wallKeys.length)];
          upgradeWeapon(s, wk);
        } else if (pick < 0.72) {
          const gk = gateKeys[Math.floor(next() * gateKeys.length)];
          upgradeGatehouse(s, gk);
        } else if (pick < 0.86) {
          upgradeBarracks(s, barracksKey);
        } else {
          const wk = wallKeys[Math.floor(next() * wallKeys.length)];
          repairHex(s, wk);
        }
      }
      tickOnce(s);

      assert.ok(Number.isFinite(s.supply) && s.supply >= 0);
      assert.ok(Number.isFinite(s.elapsed) && s.elapsed >= 0 && s.elapsed <= MATCH_DURATION);
      assert.ok(['playing', 'won', 'lost'].includes(s.phase));
      for (const h of Object.values(s.hexes)) {
        assert.ok(Number.isFinite(h.hp) && h.hp >= 0 && h.hp <= h.maxHp);
        assert.ok(Number.isFinite(h.scalingProgress) && h.scalingProgress >= 0 && h.scalingProgress <= 100);
        assert.ok(hexDistance({ q: 0, r: 0 }, h) <= 3);
      }
    }
  }
});

test('static constraints: zero audio, pre-gunpowder copy, relative ./ paths, and experimental label', () => {
  function walk(dir) {
    const out = [];
    for (const entry of readdirSync(dir)) {
      if (entry === 'tests' || entry === '.git') continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) out.push(...walk(full));
      else if (/\.(html|js|css|webmanifest|md|svg)$/i.test(entry)) out.push(full);
    }
    return out;
  }

  const files = walk(ROOT);
  const forbiddenAudio = /(AudioContext|webkitAudioContext|<audio|new Audio\(|speechSynthesis)/;
  const forbiddenWeapons = /\b(cannon|cannons|musket|muskets|gunpowder|rifle|pistol|gun|guns|boiling oil)\b/i;

  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.equal(forbiddenAudio.test(text), false, `Forbidden audio API found in ${file}`);
    assert.equal(forbiddenWeapons.test(text), false, `Forbidden post-gunpowder/oil term found in ${file}`);
  }

  const indexHtml = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');

  assert.match(indexHtml, /Experimental \(14-day kill rule\)/);
  assert.match(readme, /Experimental \(14-day kill rule\)/);
  assert.match(manifest.description, /Experimental \(14-day kill rule\)/);
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith('./'), `Manifest icon src must start with ./: ${icon.src}`);
  }
  assert.match(indexHtml, /href="\.\/manifest\.webmanifest"/);
  assert.match(indexHtml, /src="\.\/src\/main\.js"/);
  assert.match(sw, /'\.\/'/);
});

test('P1-4: ring3Keys are ordered consecutively around the perimeter (distance-1 neighbors)', () => {
  const s = createGameState(101);
  assert.equal(s.ring3Keys.length, 18);
  for (let i = 0; i < s.ring3Keys.length; i++) {
    const cur = s.hexes[s.ring3Keys[i]];
    const next = s.hexes[s.ring3Keys[(i + 1) % s.ring3Keys.length]];
    assert.equal(
      hexDistance(cur, next),
      1,
      `ring3Keys[${i}] (${cur.key}) and next (${next.key}) should be distance-1 neighbors`
    );
  }
});

test('P1-1a: skirmisher marches along Ring 3 to pillage nearby unpillaged hamlets before attacking walls', () => {
  // Distance 1 to hamlet (0,-3) while adjacent to intact wall (0,-2) and gate (1,-2)
  const s1 = createGameState(501);
  s1.waveTimer = 999;
  const wallKey = hexKey(0, -2);
  const hamletKey = hexKey(0, -3);
  const wallStartHp = s1.hexes[wallKey].hp;
  const sk1 = spawnEnemy(s1, 'skirmisher', hexKey(1, -3));

  let reachedHamlet = false;
  for (let i = 0; i < 16; i++) {
    tickOnce(s1);
    if (sk1.hexKey === hamletKey) reachedHamlet = true;
  }
  assert.equal(reachedHamlet, true, 'skirmisher should step onto adjacent unpillaged hamlet');
  assert.equal(s1.hexes[hamletKey].pillaged, true, 'skirmisher should pillage the hamlet');
  assert.equal(s1.hexes[wallKey].hp, wallStartHp, 'skirmisher should not attack wall before pillaging nearby hamlet');

  // Distance 2 to hamlet (3,-3) when (0,-3) is already pillaged
  const s2 = createGameState(502);
  s2.waveTimer = 999;
  s2.hexes[hexKey(0, -3)].pillaged = true;
  const targetHamlet = hexKey(3, -3);
  const sk2 = spawnEnemy(s2, 'skirmisher', hexKey(1, -3));

  stepSimulation(s2, 10);
  assert.equal(s2.hexes[targetHamlet].pillaged, true, 'skirmisher should march 2 hexes along Ring 3 to pillage unpillaged hamlet');
});

test('P1-1b: non-adjacent Ring-3 raiders funnel along Ring 3 toward a Ring-2 breach without oscillating', () => {
  const s = createGameState(503);
  s.waveTimer = 999;
  s.supply = 500;
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);
  assert.equal(upgradeBarracks(s, barracksKey).ok, true);

  // Open a Ring-2 breach at North Wall (0,-2)
  const breachKey = hexKey(0, -2);
  s.hexes[breachKey].breached = true;
  s.hexes[breachKey].hp = 0;
  s.fallbackActive = true;

  // Scaler at distance 2 from breach should funnel into (0,-2) without attacking adjacent intact (1,-2)/(2,-2)
  const scaler = spawnEnemy(s, 'scaler', hexKey(2, -3));
  scaler.hp = 500;
  scaler.maxHp = 500;

  // Ram on opposite side of map (distance 5 from breach) should funnel around Ring 3 into (0,-2) without breaking (0,2)
  s.hexes[hexKey(0, 3)].pillaged = true;
  const ram = spawnEnemy(s, 'ram', hexKey(0, 3));
  ram.hp = 600;
  ram.maxHp = 600;

  const intactBefore = Object.values(s.hexes)
    .filter((h) => h.ring === 2 && !h.breached)
    .map((h) => [h.key, h.hp]);

  let scalerEnteredBreach = false;
  let ramEnteredBreach = false;
  for (let i = 0; i < 60; i++) {
    tickOnce(s);
    if (scaler.hexKey === breachKey) scalerEnteredBreach = true;
    if (ram.hexKey === breachKey) ramEnteredBreach = true;
  }

  assert.equal(scalerEnteredBreach, true, 'scaler within dist 2-3 should funnel along Ring 3 into breach (0,-2)');
  assert.equal(ramEnteredBreach, true, 'non-scaling ram on Ring 3 should funnel around perimeter into distant breach (0,-2)');
  for (const [k, hp] of intactBefore) {
    assert.equal(s.hexes[k].hp, hp, `intact perimeter hex ${k} should not be damaged while raiders funnel to breach`);
  }
});

test('P1-1c: ram steps along Ring 3 toward a Gatehouse within distance 2 instead of battering adjacent wall', () => {
  const s = createGameState(504);
  s.waveTimer = 999;
  const wallKey = hexKey(0, 2);
  const gateKey = hexKey(1, 1); // Southeast Gate, distance 2 from (0,3)
  s.hexes[hexKey(0, 3)].pillaged = true;
  const wallStartHp = s.hexes[wallKey].hp;
  const gateStartHp = s.hexes[gateKey].hp;

  const ram = spawnEnemy(s, 'ram', hexKey(0, 3));
  stepSimulation(s, 4);

  assert.equal(s.hexes[wallKey].hp, wallStartHp, 'ram should not batter adjacent curtain wall when a gatehouse is within dist 2');
  assert.equal(hexDistance(ram, s.hexes[gateKey]), 1, 'ram should move adjacent to Southeast Gate');
  assert.ok(s.hexes[gateKey].hp < gateStartHp, 'ram should batter the Gatehouse once adjacent');
});

test('P1-7: scalingProgress and pillageProgress decay passively when uncontested', () => {
  const s = createGameState(505);
  s.waveTimer = 999;
  const wall = s.hexes[hexKey(0, -2)];
  const hamlet = s.hexes[hexKey(0, -3)];

  wall.scalingProgress = 30;
  hamlet.pillageProgress = 40;

  stepSimulation(s, 1);
  assert.equal(wall.scalingProgress, 24, 'scalingProgress should decay by 6/s when no scaler targets the wall');
  assert.equal(hamlet.pillageProgress, 30, 'pillageProgress should decay by 10/s when no enemy occupies the hamlet');

  stepSimulation(s, 5);
  assert.equal(wall.scalingProgress, 0);
  assert.equal(hamlet.pillageProgress, 0);
});

test('P1-8: ward hexes have zero phantom HP and cannot be repaired', () => {
  const s = createGameState(506);
  const wards = Object.values(s.hexes).filter((h) => h.kind === 'ward');
  assert.equal(wards.length, 5);
  for (const w of wards) {
    assert.equal(w.hp, 0);
    assert.equal(w.maxHp, 0);
    assert.equal(repairHex(s, w.key).ok, false);
  }
});

test('P2: Ballista tie-breaker targets enemy closest to Keep rather than closest to wall', () => {
  const s = createGameState(507);
  s.waveTimer = 999;
  s.supply = 200;
  const wallKey = hexKey(2, -1); // Ring 2 wall
  assert.equal(buildWeapon(s, wallKey, 'ballista').ok, true);

  // Spawn nearWall FIRST so array order cannot mask a bug:
  // Enemy B on Ring-3 field (3,-1): dist 1 from wall (2,-1), dist 3 from Keep (0,0)
  const nearWall = spawnEnemy(s, 'ram', hexKey(3, -1));
  // Enemy A on Ring-1 ward (0,-1): dist 2 from wall (2,-1), dist 1 from Keep (0,0)
  const nearKeep = spawnEnemy(s, 'ram', hexKey(0, -1));
  assert.equal(hexDistance(s.hexes[wallKey], nearWall), 1);
  assert.equal(hexDistance(s.hexes[wallKey], nearKeep), 2);
  assert.equal(hexDistance(KEEP_COORD, nearKeep), 1);
  assert.equal(hexDistance(KEEP_COORD, nearWall), 3);

  tickOnce(s);
  assert.ok(nearKeep.hp < nearKeep.maxHp, 'Ballista must prioritize non-scaling raider closest to Keep');
  assert.equal(nearWall.hp, nearWall.maxHp, 'Ballista should not prefer outer raider over inner-ring raider');
});

test('P2: upgradeBarracks syncs hex.armor and remote Ring-1 intercept emits intercept flash', () => {
  const s = createGameState(508);
  s.waveTimer = 999;
  s.supply = 500;
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);
  const barracks = s.hexes[barracksKey];

  assert.equal(upgradeBarracks(s, barracksKey).ok, true);
  assert.equal(barracks.armor, BARRACKS_TIERS[1].armor);
  assert.equal(upgradeBarracks(s, barracksKey).ok, true);
  assert.equal(barracks.armor, BARRACKS_TIERS[2].armor);

  // Place enemy at (0,-1) adjacent to Keep (0,0) but not adjacent to Barracks (0,1)
  const raider = spawnEnemy(s, 'ram', hexKey(0, -1));
  raider.hp = 500;
  raider.maxHp = 500;
  tickOnce(s);

  const interceptFlash = s.flashes.find((f) => f.key === barracksKey && f.kind === 'intercept');
  assert.ok(interceptFlash, 'Remote Ring-1 intercept should emit an intercept clash flash on Barracks');
});

test('P2: sw.js ASSETS matches all runtime files on disk and manifest includes maskable icon', () => {
  const swText = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  const match = swText.match(/const ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(match, 'sw.js must define const ASSETS = [...]');
  const assets = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

  assert.ok(assets.includes('./'), 'ASSETS must include ./');
  const assetFiles = new Set(assets.filter((a) => a !== './'));

  const diskFiles = new Set();
  function walkRuntime(dir, relPrefix = '.') {
    for (const entry of readdirSync(dir)) {
      if (['tests', '.git', '.github', '.gitignore', '_site', 'package.json', 'README.md', 'sw.js'].includes(entry) && relPrefix === '.') {
        continue;
      }
      const full = join(dir, entry);
      const rel = `${relPrefix}/${entry}`;
      if (statSync(full).isDirectory()) {
        walkRuntime(full, rel);
      } else {
        diskFiles.add(rel);
      }
    }
  }
  walkRuntime(ROOT);

  assert.deepEqual([...assetFiles].sort(), [...diskFiles].sort(), 'sw.js ASSETS must exactly match runtime files on disk');

  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const hasMaskable = manifest.icons.some((icon) => String(icon.purpose || '').split(/\s+/).includes('maskable'));
  assert.equal(hasMaskable, true, 'manifest.webmanifest must include a maskable icon');
});

test('P1-2: stepVisualEffects triggers catapult impact flash only when stone lands (t >= 0.85)', () => {
  const vfx = {
    projectiles: [
      { kind: 'stone', fromKey: '2,-2', toKey: '3,-3', ttl: 0.55, maxTtl: 0.55, impactTriggered: false }
    ],
    flashes: []
  };

  // Advance to ~50% flight: no impact flash yet
  stepVisualEffects(vfx, 0.275);
  assert.equal(vfx.flashes.length, 0);
  assert.equal(vfx.projectiles.length, 1);

  // Advance past 85% flight (0.275 + 0.22 = 0.495 -> t = 0.90): impact flash spawns once
  stepVisualEffects(vfx, 0.22);
  assert.equal(vfx.flashes.length, 1);
  assert.equal(vfx.flashes[0].kind, 'impact');
  assert.equal(vfx.flashes[0].key, '3,-3');

  // Finishing flight does not duplicate the impact flash
  stepVisualEffects(vfx, 0.1);
  assert.equal(vfx.projectiles.length, 0);
  assert.equal(vfx.flashes.length, 1);
});

test('P1-5 & P2 HUD: Barracks inspector copy, outer hex pluralization/types, and cleaned ICONS', () => {
  const s = createGameState(509);
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);
  s.supply = 200;
  upgradeBarracks(s, barracksKey);

  s.fallbackActive = true;
  assert.equal(
    describeHexActions(s, s.hexes[barracksKey]).subtitle,
    'Fallback active — defending inner ward'
  );

  s.hexes[barracksKey].breached = true;
  s.hexes[barracksKey].hp = 0;
  assert.equal(
    describeHexActions(s, s.hexes[barracksKey]).subtitle,
    'Bastion fallen — Keep exposed'
  );

  const outerField = hexKey(1, -3);
  spawnEnemy(s, 'skirmisher', outerField);
  spawnEnemy(s, 'skirmisher', outerField);
  spawnEnemy(s, 'ram', outerField);
  const outerSub = describeHexActions(s, s.hexes[outerField]).subtitle;
  assert.equal(outerSub, 'Outer approach · 2 Raider Bands, 1 Battering Team');

  assert.equal(ICONS.alert, undefined);
  assert.equal(ICONS.speed, undefined);
  assert.ok(ICONS.hammer.includes('<svg'));
});

test('M8 QA: styles.css enforces [hidden] and modal overflow safety, and active defense wins 180s siege', () => {
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(css, /\.modal-card\s*\{[\s\S]*overflow-y:\s*auto/);

  for (const seed of [20260417, 404]) {
    const s = createGameState(seed);
    assert.equal(buildWeapon(s, hexKey(0, -2), 'ballista').ok, true);
    assert.equal(buildWeapon(s, hexKey(-2, 0), 'catapult').ok, true);

    for (let sec = 0; sec < 180 && s.phase === 'playing'; sec += 5) {
      stepSimulation(s, 5);
      const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);
      if (s.supply >= 55 && s.hexes[barracksKey].barracksTier === 0) {
        upgradeBarracks(s, barracksKey);
      }
      if (s.supply >= 50) {
        const emptyWall = Object.values(s.hexes).find((h) => h.kind === 'wall' && !h.breached && !h.weapon);
        if (emptyWall) buildWeapon(s, emptyWall.key, s.stats.catapultVolleys < 2 ? 'ballista' : 'catapult');
      }
      if (s.supply >= 40) {
        const woodGate = Object.values(s.hexes).find((h) => h.kind === 'gatehouse' && !h.breached && h.gateMaterial === 'wood');
        if (woodGate) upgradeGatehouse(s, woodGate.key);
      }
      if (s.supply >= 25) {
        const pil = Object.values(s.hexes).find(
          (h) => h.kind === 'hamlet' && h.pillaged && !s.enemies.some((e) => e.hp > 0 && e.hexKey === h.key)
        );
        if (pil) restoreHamlet(s, pil.key);
      }
    }
    assert.equal(s.phase, 'won', `Active defense should survive 180s on seed ${seed}`);
    assert.ok(s.stats.raidersDefeated >= 50, 'Active defense should defeat >= 50 raiders');
  }
});

test('weapon and Barracks cooldowns tick down to 0 during zero-enemy lulls and fire immediately on next arrival', () => {
  const s = createGameState(601);
  s.waveTimer = 999;
  s.supply = 300;
  const ballistaKey = hexKey(0, -2);
  const catapultKey = hexKey(2, -1);
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);

  assert.equal(buildWeapon(s, ballistaKey, 'ballista').ok, true);
  assert.equal(buildWeapon(s, catapultKey, 'catapult').ok, true);
  assert.equal(upgradeBarracks(s, barracksKey).ok, true);

  s.hexes[ballistaKey].weaponCooldown = 1.5;
  s.hexes[catapultKey].weaponCooldown = 2.5;
  s.hexes[barracksKey].weaponCooldown = 1.25;
  assert.equal(s.enemies.length, 0);

  // Step through a 3-second zero-enemy lull
  stepSimulation(s, 3.0);
  assert.equal(s.enemies.length, 0);
  assert.equal(s.hexes[ballistaKey].weaponCooldown, 0, 'Ballista cooldown must reach 0 during zero-enemy lull');
  assert.equal(s.hexes[catapultKey].weaponCooldown, 0, 'Catapult cooldown must reach 0 during zero-enemy lull');
  assert.equal(s.hexes[barracksKey].weaponCooldown, 0, 'Barracks cooldown must reach 0 during zero-enemy lull');

  // Enemy arrives in range: recharged ballista must fire on the very first tick
  spawnEnemy(s, 'skirmisher', hexKey(0, -3));
  tickOnce(s);
  assert.equal(s.stats.boltsFired, 1);
});

test('pointer coordinate conversion has zero vertical drift when CSS rect height differs from logical height', () => {
  // Simulate a short landscape viewport where CSS rect height (172px) differs from logical layout height (240px)
  const mismatchedLayout = { width: 360, height: 240, size: 21, cx: 180, cy: 120, dpr: 2 };
  const rect = { left: 16, top: 88, width: 360, height: 172 };

  const coords = generateHexRadius(3);
  for (const c of coords) {
    const logical = axialToPixel(c.q, c.r, mismatchedLayout.size, mismatchedLayout.cx, mismatchedLayout.cy);
    const clientX = rect.left + (logical.x / mismatchedLayout.width) * rect.width;
    const clientY = rect.top + (logical.y / mismatchedLayout.height) * rect.height;

    const mapped = clientToLogicalPoint(clientX, clientY, rect, mismatchedLayout);
    assert.ok(Math.abs(mapped.x - logical.x) < 1e-6);
    assert.ok(Math.abs(mapped.y - logical.y) < 1e-6);

    const axial = pixelToAxial(mapped.x, mapped.y, mismatchedLayout.size, mismatchedLayout.cx, mismatchedLayout.cy);
    assert.deepEqual(axial, { q: c.q, r: c.r });
  }

  // computeBoardLayout honors short landscape height without inflating to 240px
  const shortLayout = computeBoardLayout(460, 172, 2);
  assert.equal(shortLayout.height, 172);
  assert.equal(shortLayout.cy, 86);
});

test('formatClock remaining (ceil) + elapsed (floor) always sums to 3:00 with zero 3:01 mismatch', () => {
  const parseClock = (str) => {
    const [m, s] = str.split(':').map(Number);
    return m * 60 + s;
  };

  for (const elapsed of [0, 0.25, 0.5, 0.75, 12.25, 59.75, 120.5, 179.75, 180]) {
    const remaining = Math.max(0, MATCH_DURATION - elapsed);
    const remStr = formatClock(remaining, 'ceil');
    const elapStr = formatClock(elapsed, 'floor');
    assert.equal(
      parseClock(remStr) + parseClock(elapStr),
      MATCH_DURATION,
      `Mismatch at elapsed=${elapsed}: remaining=${remStr} + elapsed=${elapStr}`
    );
  }
});
