import test from 'node:test';
import assert from 'node:assert/strict';

import { BARRACKS_COORD, KEEP_COORD } from '../src/game/constants.js';
import { hexKey } from '../src/game/hex.js';
import {
  createGameState,
  spawnEnemy,
  tickOnce,
  upgradeBarracks
} from '../src/game/simulation.js';

test('outer wall breach after fortified Barracks falls does not falsely lose while Keep stands', () => {
  const s = createGameState(3003);
  s.waveTimer = 999;
  s.supply = 500;

  // Fortify Barracks to Tier 1 so fallback defense is enabled
  const barracksKey = hexKey(BARRACKS_COORD.q, BARRACKS_COORD.r);
  assert.equal(upgradeBarracks(s, barracksKey).ok, true);

  // Trigger first outer wall breach -> activates fallback
  const firstWall = hexKey(0, 2);
  s.hexes[firstWall].hp = 1;
  s.hexes[hexKey(0, 3)].pillaged = true;
  spawnEnemy(s, 'scaler', hexKey(0, 3));
  tickOnce(s);
  assert.equal(s.hexes[firstWall].breached, true);
  assert.equal(s.fallbackActive, true);
  assert.equal(s.phase, 'playing');

  // Barracks falls during fallback combat while Central Keep still stands at full HP
  s.hexes[barracksKey].hp = 0;
  s.hexes[barracksKey].breached = true;
  const keepKey = hexKey(KEEP_COORD.q, KEEP_COORD.r);
  assert.equal(s.hexes[keepKey].hp, s.hexes[keepKey].maxHp);

  // Second outer wall breaches while Keep is intact: must not insta-lose with "before Barracks was fortified"
  const secondWall = hexKey(0, -2);
  s.hexes[secondWall].hp = 1;
  s.hexes[hexKey(0, -3)].pillaged = true;
  spawnEnemy(s, 'scaler', hexKey(0, -3));
  tickOnce(s);

  assert.equal(s.hexes[secondWall].breached, true);
  assert.equal(s.phase, 'playing', `Unexpected loss while Keep at ${s.hexes[keepKey].hp}/${s.hexes[keepKey].maxHp}: ${s.lossReason}`);
});
