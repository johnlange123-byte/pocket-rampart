# Pocket Rampart

**Experimental (14-day kill rule)** — Delete or archive if unused 3× within 14 days.

Live PWA: https://johnlange123-byte.github.io/pocket-rampart/

A one-handed, 3-minute (`180s`) medieval torsion-and-stone hex-siege defense PWA designed for mobile portrait viewports (`390×844`) with zero audio, zero ads, and silent haptic + visual feedback.

## Core Mechanics

- **Three-Ring Hex Keep:**
  - **Ring 0:** Central Keep (must endure all `180s`).
  - **Ring 1:** Inner Ward & **Interior Barracks**.
  - **Ring 2:** Stone **Curtain Walls** and three **Gatehouses** (North, Southwest, Southeast).
  - **Ring 3:** Outer Approaches and six **Supply Crofts / Hamlets**.
- **Outer-Hex Pillaging Pressure:** Raiders spawn on the rim and pillage outer crofts, cutting supply income per pulse and escalating enemy wave pressure. Restore cleared crofts to recover supply flow.
- **Scaling Walls & Breaches:** Raiders deploy scaling ladders and hooks against Curtain Walls. Scaling climbs until repelled by Wall Ballistae or Masonry Mends, surging wall damage if left unchecked.
- **Wall Ballistae & Catapults:** Mount auto-firing torsion **Ballistae** (fast single-target anti-scaler bolts with ladder knockback) or **Catapults** (AoE stone volleys against clustered outer-hex raiders) on intact Curtain Walls and upgrade up to Tier 3.
- **Wood-to-Steel Gatehouses:** Upgrade Gatehouses monotonically from **Timber (`wood`)** -> **Iron (`iron`, 35% breach armor)** -> **Steel (`steel`, 55% breach armor)** with higher HP pools.
- **Interior Barracks Fallback Stronghold:** Upgrading the Interior Barracks turns it into an armed fallback bastion. If an outer Curtain Wall or Gatehouse breaches, unfortified runs end in defeat; with a fortified Barracks, surviving defenders rally to the inner ring and the Barracks defends the Keep instead of instant defeat.

## One-Handed Controls

- **Tap any hex** on the board to inspect its integrity, scaling/pillaging status, or mounted engine.
- **Bottom thumb-zone deck** surfaces context actions (`Ballista`, `Catapult`, `Upgrade`, `Mend`, `Iron/Steel Gate`, `Fortify Bastion`, `Restore Croft`) sized for `>= 44px` thumb taps.
- **Top bar** holds the `180s` countdown, Supply counter, Pause/Play, `1x / 2x` speed toggle, Haptics toggle, and About drawer.

## Development & Tests

Zero external npm dependencies:

```bash
npm test
```
