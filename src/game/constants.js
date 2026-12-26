export const MATCH_DURATION = 180; // 3-minute siege
export const TICK_DT = 0.5; // Fixed deterministic half-second simulation tick
export const INCOME_INTERVAL = 2.0; // Supply income pulse every 2 seconds

export const GATEHOUSE_COORDS = Object.freeze([
  { q: 1, r: -2, label: 'North Gate' },
  { q: -2, r: 1, label: 'Southwest Gate' },
  { q: 1, r: 1, label: 'Southeast Gate' }
]);

export const HAMLET_COORDS = Object.freeze([
  { q: 0, r: -3, label: 'Northwood Hamlet' },
  { q: 3, r: -3, label: 'Eastmarch Field' },
  { q: 3, r: 0, label: 'Millbrook Croft' },
  { q: 0, r: 3, label: 'Southmeadow' },
  { q: -3, r: 3, label: 'Westvale Hamlet' },
  { q: -3, r: 0, label: 'Stoneford Field' }
]);

export const BARRACKS_COORD = Object.freeze({ q: 0, r: 1 });
export const KEEP_COORD = Object.freeze({ q: 0, r: 0 });

export const GATEHOUSE_TIERS = Object.freeze({
  wood: {
    material: 'wood',
    next: 'iron',
    upgradeCost: 40,
    maxHp: 140,
    armor: 0.0,
    label: 'Timber Gate'
  },
  iron: {
    material: 'iron',
    next: 'steel',
    upgradeCost: 65,
    maxHp: 230,
    armor: 0.35,
    label: 'Iron-Bound Gate'
  },
  steel: {
    material: 'steel',
    next: null,
    upgradeCost: 0,
    maxHp: 360,
    armor: 0.55,
    label: 'Steel Portcullis'
  }
});

export const BARRACKS_TIERS = Object.freeze([
  {
    tier: 0,
    label: 'Timber Quarters',
    maxHp: 100,
    armor: 0,
    upgradeCost: 55,
    range: 0,
    damage: 0,
    targets: 0,
    cooldown: 999,
    fallbackCapable: false
  },
  {
    tier: 1,
    label: 'Fortified Bastion',
    maxHp: 260,
    armor: 0.25,
    upgradeCost: 75,
    range: 2,
    damage: 24,
    targets: 1,
    cooldown: 1.35,
    fallbackCapable: true
  },
  {
    tier: 2,
    label: 'Citadel Bastion',
    maxHp: 400,
    armor: 0.45,
    upgradeCost: 0,
    range: 2,
    damage: 34,
    targets: 2,
    cooldown: 1.0,
    fallbackCapable: true
  }
]);

export const WEAPON_SPECS = Object.freeze({
  ballista: {
    id: 'ballista',
    label: 'Wall Ballista',
    buildCost: 35,
    levels: [
      null,
      { level: 1, upgradeCost: 45, range: 2, cooldown: 1.5, damage: 22, scalerBonus: 14, scalingKnockback: 30 },
      { level: 2, upgradeCost: 60, range: 2, cooldown: 1.25, damage: 34, scalerBonus: 20, scalingKnockback: 45 },
      { level: 3, upgradeCost: 0, range: 3, cooldown: 1.0, damage: 48, scalerBonus: 26, scalingKnockback: 60 }
    ]
  },
  catapult: {
    id: 'catapult',
    label: 'Wall Catapult',
    buildCost: 50,
    levels: [
      null,
      { level: 1, upgradeCost: 60, range: 3, cooldown: 3.5, damage: 28, splashDamage: 18, splashRadius: 1 },
      { level: 2, upgradeCost: 75, range: 3, cooldown: 3.0, damage: 40, splashDamage: 26, splashRadius: 1 },
      { level: 3, upgradeCost: 0, range: 3, cooldown: 2.5, damage: 56, splashDamage: 36, splashRadius: 1 }
    ]
  }
});

export const REPAIR_COST = 20;
export const REPAIR_HP = 55;
export const REPAIR_SCALING_CLEAR = 45;
export const RESTORE_HAMLET_COST = 25;

export const ENEMY_ARCHETYPES = Object.freeze({
  skirmisher: {
    type: 'skirmisher',
    label: 'Raider Band',
    baseHp: 40,
    speedTicks: 3, // moves every 1.5s
    pillageRate: 24, // % per second
    scalingRate: 8, // % per second
    wallDamage: 2.5,
    gateDamage: 6,
    innerDamage: 8,
    prefersHamlet: true,
    bounty: 4
  },
  scaler: {
    type: 'scaler',
    label: 'Ladder Crew',
    baseHp: 58,
    speedTicks: 3,
    pillageRate: 12,
    scalingRate: 14,
    wallDamage: 4,
    gateDamage: 8,
    innerDamage: 10,
    prefersHamlet: false,
    bounty: 5
  },
  ram: {
    type: 'ram',
    label: 'Battering Team',
    baseHp: 96,
    speedTicks: 4, // moves every 2.0s
    pillageRate: 8,
    scalingRate: 5,
    wallDamage: 9,
    gateDamage: 14,
    innerDamage: 13,
    prefersHamlet: false,
    bounty: 7
  }
});
