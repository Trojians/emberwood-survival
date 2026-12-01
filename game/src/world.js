// The world: seeded terrain generation, and the whole survival simulation —
// movement, gathering, crafting, building, wolves, hunger, day and night.
import {
  AXE_COOLDOWN, AXE_DAMAGE, AXE_RANGE, BUILDINGS, CAMPFIRE_LIGHT, DAY_SECONDS,
  PHASES, PLAYER_RADIUS, PLAYER_SPEED, TILE, WOLF_BITE, WOLF_BITE_COOLDOWN,
  WOLF_HP, WOLF_SPEED, WORLD_PX, WORLD_TILES,
} from './config.js';
import { createRandom, tileHash } from './random.js';

export const EVENT_NONE = 0;
export const EVENT_HIT = 1;
export const EVENT_OVER = 2;
export const EVENT_DAWN = 4;
export const EVENT_WOLF_DIE = 8;

export const KIND_TREE = 'tree';
export const KIND_ROCK = 'rock';
export const KIND_BUSH = 'bush';

const TREE_HP = 3;
const ROCK_HP = 3;
const BUSH_HP = 2;

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// --- terrain generation -----------------------------------------------------

function generateTerrain(rng) {
  const tiles = new Uint8Array(WORLD_TILES * WORLD_TILES); // 0 grass, 1 pond, 2 clearing
  // Two or three ponds, each a soft blob.
  const pondCount = rng.int(2, 3);
  for (let p = 0; p < pondCount; p += 1) {
    const cx = rng.range(8, WORLD_TILES - 8);
    const cy = rng.range(8, WORLD_TILES - 8);
    const rx = rng.range(3, 6);
    const ry = rng.range(2.5, 5);
    for (let y = 0; y < WORLD_TILES; y += 1) {
      for (let x = 0; x < WORLD_TILES; x += 1) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        if (dx * dx + dy * dy < 1) tiles[y * WORLD_TILES + x] = 1;
      }
    }
  }
  // A sunny clearing near the middle, where the player wakes up.
  const ccx = WORLD_TILES / 2;
  const ccy = WORLD_TILES / 2;
  for (let y = 0; y < WORLD_TILES; y += 1) {
    for (let x = 0; x < WORLD_TILES; x += 1) {
      const dx = (x - ccx) / 5;
      const dy = (y - ccy) / 4;
      if (dx * dx + dy * dy < 1 && tiles[y * WORLD_TILES + x] === 0) tiles[y * WORLD_TILES + x] = 2;
    }
  }
  return tiles;
}

function scatterObjects(rng, tiles) {
  const trees = [];
  const rocks = [];
  const bushes = [];
  const isPond = (tx, ty) => tiles[ty * WORLD_TILES + tx] === 1;
  const farFromCentre = (x, y) => dist(x, y, WORLD_PX / 2, WORLD_PX / 2) > 130;
  // Forest groves: pick cluster centres, then pack trees around them.
  for (let g = 0; g < 14; g += 1) {
    const cx = rng.range(3, WORLD_TILES - 3) * TILE;
    const cy = rng.range(3, WORLD_TILES - 3) * TILE;
    const count = rng.int(7, 15);
    for (let i = 0; i < count; i += 1) {
      const x = cx + rng.range(-150, 150);
      const y = cy + rng.range(-150, 150);
      const tx = Math.floor(x / TILE);
      const ty = Math.floor(y / TILE);
      if (tx < 1 || ty < 1 || tx >= WORLD_TILES - 1 || ty >= WORLD_TILES - 1) continue;
      if (isPond(tx, ty) || !farFromCentre(x, y)) continue;
      trees.push({ kind: KIND_TREE, x, y, hp: TREE_HP, maxHp: TREE_HP, sway: rng.range(0, Math.PI * 2), size: rng.range(0.85, 1.25) });
    }
  }
  for (let i = 0; i < 46; i += 1) {
    const x = rng.range(2, WORLD_TILES - 2) * TILE;
    const y = rng.range(2, WORLD_TILES - 2) * TILE;
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (isPond(tx, ty) || !farFromCentre(x, y)) continue;
    rocks.push({ kind: KIND_ROCK, x, y, hp: ROCK_HP, maxHp: ROCK_HP, size: rng.range(0.8, 1.3), rot: rng.range(0, Math.PI) });
  }
  for (let i = 0; i < 34; i += 1) {
    const x = rng.range(2, WORLD_TILES - 2) * TILE;
    const y = rng.range(2, WORLD_TILES - 2) * TILE;
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (isPond(tx, ty) || !farFromCentre(x, y)) continue;
    bushes.push({ kind: KIND_BUSH, x, y, hp: BUSH_HP, maxHp: BUSH_HP, berries: rng.int(3, 5) });
  }
  return { trees, rocks, bushes };
}

// --- world ------------------------------------------------------------------

export function createWorld(seedRng) {
  // All gameplay randomness comes from this seeded RNG (reseeded on reset), so a
  // seed always plays the same game and stages the same screenshots.
  let rng = seedRng;
  const state = {
    seed: 0,
    tiles: null,
    trees: [],
    rocks: [],
    bushes: [],
    buildings: [], // { kind, x, y, hp }
    wolves: [], // { x, y, hp, biteTimer, howled, angle }
    particles: [], // { x, y, vx, vy, life, maxLife, color, size }
    player: null,
    inv: null,
    day: 1,
    dayTime: 8, // seconds since dawn; the game opens in the morning
    time: 0,
    kills: 0,
    gathered: { wood: 0, stone: 0, fiber: 0, berry: 0, meat: 0 },
    built: 0,
    objectives: { wood: false, campfire: false, night: false },
    banner: null, // { text, sub, until }
    sleeping: false,
    over: false,
    autoTarget: null, // { x, y, chase } — a mouse click the player is walking to
    swingTimer: 0,
    swingAngle: 0,
    axeCooldown: 0,
    wolfSpawnTimer: 0,
    howlTimer: 0,
    message: null, // { text, until }
    stats: { treesChopped: 0, rocksMined: 0, bushesPicked: 0 },
  };

  function freshInventory() {
    return { wood: 0, stone: 0, fiber: 0, berry: 0, meat: 0, torch: 0, campfire: 0 };
  }

  function reset(seed) {
    const s = seed ?? 1;
    const r = createRandom(s);
    rng = r;
    state.seed = s;
    state.tiles = generateTerrain(r);
    const objs = scatterObjects(r, state.tiles);
    state.trees = objs.trees;
    state.rocks = objs.rocks;
    state.bushes = objs.bushes;
    state.buildings = [];
    state.wolves = [];
    state.particles = [];
    state.player = {
      x: WORLD_PX / 2, y: WORLD_PX / 2 + 40, hp: 100, hunger: 100,
      facing: -Math.PI / 2, moving: false, walkPhase: 0,
    };
    state.inv = freshInventory();
    state.day = 1;
    state.dayTime = 8;
    state.time = 0;
    state.kills = 0;
    state.gathered = { wood: 0, stone: 0, fiber: 0, berry: 0, meat: 0 };
    state.built = 0;
    state.objectives = { wood: false, campfire: false, night: false };
    state.banner = null;
    state.sleeping = false;
    state.over = false;
    state.autoTarget = null;
    state.swingTimer = 0;
    state.swingAngle = 0;
    state.axeCooldown = 0;
    state.wolfSpawnTimer = 0;
    state.howlTimer = 0;
    state.message = null;
    state.stats = { treesChopped: 0, rocksMined: 0, bushesPicked: 0 };
    // A few leaves already in the air so the first frame feels alive.
    for (let i = 0; i < 24; i += 1) spawnLeaf(true);
  }

  function tileAt(px, py) {
    const tx = Math.floor(px / TILE);
    const ty = Math.floor(py / TILE);
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return 1;
    return state.tiles[ty * WORLD_TILES + tx];
  }

  function isPondAt(px, py) {
    return tileAt(px, py) === 1;
  }

  function phase() {
    for (const p of PHASES) if (state.dayTime < p.until) return p;
    return PHASES[PHASES.length - 1];
  }

  function isNight() {
    return phase().key === 'night' || phase().key === 'dusk';
  }

  function daylight() {
    // 1 = full noon sun, 0 = deep night. Smooth over dusk and dawn.
    const t = state.dayTime;
    if (t < 135) return 1;
    if (t < 150) return 1 - (t - 135) / 15;
    if (t < 168) return 0;
    return (t - 168) / 12; // first light before the next dawn
  }

  function spawnLeaf(anywhere) {
    const p = state.player;
    const x = anywhere ? p.x + (rng.next() * 1400 - 700) : p.x + (rng.next() * 900 - 450);
    const y = anywhere ? p.y + (rng.next() * 1000 - 500) : p.y - 420;
    state.particles.push({
      kind: 'leaf', x, y, vx: -14 - rng.next() * 18, vy: 22 + rng.next() * 18,
      life: 6 + rng.next() * 4, maxLife: 10, color: rng.next() < 0.5 ? '#e8a13c' : '#c97b2d', size: 3 + rng.next() * 3,
    });
  }

  function spawnSparks(x, y, color, n) {
    for (let i = 0; i < (n || 8); i += 1) {
      const a = rng.next() * Math.PI * 2;
      const sp = 40 + rng.next() * 90;
      state.particles.push({
        kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
        life: 0.35 + rng.next() * 0.3, maxLife: 0.65, color: color || '#ffd76a', size: 2 + rng.next() * 2,
      });
    }
  }

  function spawnEmber(x, y) {
    state.particles.push({
      kind: 'ember', x: x + (rng.next() * 24 - 12), y, vx: (rng.next() - 0.5) * 8,
      vy: -26 - rng.next() * 30, life: 0.9 + rng.next() * 0.8, maxLife: 1.7,
      color: rng.next() < 0.5 ? '#ffb347' : '#ff7b2f', size: 2 + rng.next() * 2,
    });
  }

  function showMessage(text, seconds) {
    state.message = { text, until: state.time + (seconds || 2.5) };
  }

  function showBanner(text, sub, seconds) {
    state.banner = { text, sub: sub || '', until: state.time + (seconds || 4) };
  }

  function nearestLight(x, y) {
    let best = Infinity;
    for (const b of state.buildings) {
      if (b.kind === 'campfire' || b.kind === 'torch') {
        best = Math.min(best, dist(x, y, b.x, b.y) - (BUILDINGS[b.kind].light || 0));
      }
    }
    return best; // negative = inside a light radius
  }

  // The light a point is standing in (the campfire or torch whose glow covers it).
  function lightAt(x, y) {
    let best = null;
    let bestD = Infinity;
    for (const b of state.buildings) {
      if (b.kind !== 'campfire' && b.kind !== 'torch') continue;
      const d = dist(x, y, b.x, b.y) - (BUILDINGS[b.kind].light || 0);
      if (d < 0 && d < bestD) { bestD = d; best = { x: b.x, y: b.y, r: BUILDINGS[b.kind].light }; }
    }
    return best;
  }

  function blockedAt(x, y) {
    if (x < 24 || y < 24 || x > WORLD_PX - 24 || y > WORLD_PX - 24) return true;
    if (isPondAt(x, y)) return true;
    for (const t of state.trees) if (dist(x, y, t.x, t.y) < 26 * t.size) return true;
    for (const r of state.rocks) if (dist(x, y, r.x, r.y) < 24 * r.size) return true;
    for (const b of state.buildings) {
      if (b.kind === 'wall' && dist(x, y, b.x, b.y) < 26) return true;
      if ((b.kind === 'shelter' || b.kind === 'workbench' || b.kind === 'campfire') && dist(x, y, b.x, b.y) < 30) return true;
    }
    return false;
  }

  function nearestTarget(x, y, maxDist) {
    let best = null;
    let bestD = maxDist;
    const consider = (obj, kind) => {
      const d = dist(x, y, obj.x, obj.y);
      if (d < bestD) { bestD = d; best = { obj, kind }; }
    };
    for (const t of state.trees) consider(t, KIND_TREE);
    for (const r of state.rocks) consider(r, KIND_ROCK);
    for (const b of state.bushes) consider(b, KIND_BUSH);
    for (const w of state.wolves) consider(w, 'wolf');
    return best;
  }

  function swingAt(wx, wy) {
    if (state.axeCooldown > 0 || state.over || state.sleeping) return false;
    const p = state.player;
    state.swingAngle = Math.atan2(wy - p.y, wx - p.x);
    p.facing = state.swingAngle;
    state.swingTimer = 0.28;
    state.axeCooldown = AXE_COOLDOWN;
    const target = nearestTarget(p.x + Math.cos(state.swingAngle) * 40, p.y + Math.sin(state.swingAngle) * 40, AXE_RANGE);
    if (!target) return true;
    const { obj, kind } = target;
    if (kind === 'wolf') {
      obj.hp -= AXE_DAMAGE;
      obj.x += Math.cos(state.swingAngle) * 26;
      obj.y += Math.sin(state.swingAngle) * 26;
      spawnSparks(obj.x, obj.y, '#ff5a4e', 10);
      if (obj.hp <= 0) {
        state.wolves.splice(state.wolves.indexOf(obj), 1);
        state.kills += 1;
        state.inv.meat += 2;
        state.gathered.meat += 2;
        spawnSparks(obj.x, obj.y, '#ff8a7a', 16);
        showMessage('Wolf down! +2 meat');
      }
      return true;
    }
    obj.hp -= 1;
    spawnSparks(obj.x, obj.y, '#ffe08a', 7);
    if (obj.hp > 0) return true;
    if (kind === KIND_TREE) {
      state.trees.splice(state.trees.indexOf(obj), 1);
      state.inv.wood += 3;
      state.gathered.wood += 3;
      if (rng.next() < 0.5) { state.inv.fiber += 1; state.gathered.fiber += 1; }
      state.stats.treesChopped += 1;
      showMessage('+3 wood' + (state.inv.fiber ? '' : ''));
      if (state.gathered.wood >= 10 && !state.objectives.wood) {
        state.objectives.wood = true;
        showMessage('Objective done: gather 10 wood — now build a campfire (B)', 4);
      }
    } else if (kind === KIND_ROCK) {
      state.rocks.splice(state.rocks.indexOf(obj), 1);
      state.inv.stone += 3;
      state.gathered.stone += 3;
      state.stats.rocksMined += 1;
      showMessage('+3 stone');
    } else if (kind === KIND_BUSH) {
      state.bushes.splice(state.bushes.indexOf(obj), 1);
      const n = obj.berries;
      state.inv.berry += n;
      state.gathered.berry += n;
      state.stats.bushesPicked += 1;
      showMessage(`+${n} berries — press E to eat`);
    }
    return true;
  }

  function canAfford(kind) {
    const r = BUILDINGS[kind];
    return state.inv.wood >= r.wood && state.inv.stone >= r.stone && state.inv.fiber >= r.fiber;
  }

  function hasWorkbench() {
    return state.buildings.some((b) => b.kind === 'workbench');
  }

  function placeBuilding(kind, wx, wy) {
    if (state.over || state.sleeping) return false;
    if (kind === 'torch' && !hasWorkbench()) {
      showMessage('Build a workbench first to make torches');
      return false;
    }
    if (!canAfford(kind)) {
      showMessage(`Not enough resources for a ${BUILDINGS[kind].name}`);
      return false;
    }
    if (isPondAt(wx, wy)) {
      showMessage("Can't build on water");
      return false;
    }
    for (const t of state.trees) if (dist(wx, wy, t.x, t.y) < 44) { showMessage('Too close to a tree'); return false; }
    for (const b of state.buildings) if (dist(wx, wy, b.x, b.y) < 56) { showMessage('Too close to another building'); return false; }
    const r = BUILDINGS[kind];
    state.inv.wood -= r.wood;
    state.inv.stone -= r.stone;
    state.inv.fiber -= r.fiber;
    state.buildings.push({ kind, x: wx, y: wy, hp: 40, flicker: rng.next() * 10 });
    state.built += 1;
    if (kind === 'campfire') {
      state.inv.campfire += 1;
      if (!state.objectives.campfire) {
        state.objectives.campfire = true;
        showMessage('Objective done: campfire built — its light keeps wolves away', 4);
      }
    }
    if (kind === 'torch') state.inv.torch += 1;
    return true;
  }

  function eatFood() {
    if (state.over || state.sleeping) return false;
    const p = state.player;
    if (state.inv.berry > 0) {
      state.inv.berry -= 1;
      p.hunger = clamp(p.hunger + 25, 0, 100);
      p.hp = clamp(p.hp + 5, 0, 100);
      showMessage('Ate a berry (+25 food)');
      return true;
    }
    if (state.inv.meat > 0) {
      state.inv.meat -= 1;
      p.hunger = clamp(p.hunger + 45, 0, 100);
      p.hp = clamp(p.hp + 10, 0, 100);
      showMessage('Ate cooked meat (+45 food)');
      return true;
    }
    showMessage('Nothing to eat — pick berries first');
    return false;
  }

  function trySleep() {
    if (state.over || state.sleeping) return false;
    const p = state.player;
    const shelter = state.buildings.find((b) => b.kind === 'shelter' && dist(p.x, p.y, b.x, b.y) < 90);
    if (!shelter) {
      showMessage('No shelter nearby — build one (B) to sleep');
      return false;
    }
    if (!isNight()) {
      showMessage('You can only sleep at night');
      return false;
    }
    state.sleeping = true;
    showMessage('Sleeping till dawn…');
    return true;
  }

  function spawnWolf() {
    const p = state.player;
    const a = rng.next() * Math.PI * 2;
    const d = 520 + rng.next() * 220;
    const x = clamp(p.x + Math.cos(a) * d, 40, WORLD_PX - 40);
    const y = clamp(p.y + Math.sin(a) * d, 40, WORLD_PX - 40);
    state.wolves.push({ x, y, hp: WOLF_HP, biteTimer: 0, howled: false, angle: a, speed: WOLF_SPEED * (0.9 + rng.next() * 0.25) });
  }

  function score() {
    return state.day * 100 + state.built * 25 + state.kills * 15;
  }

  function step(dt, cmd) {
    if (state.over) return EVENT_NONE;
    let events = EVENT_NONE;
    state.time += dt;
    state.dayTime += dt;
    if (state.sleeping) state.dayTime += dt * 14; // the night rushes by in a dream
    if (state.dayTime >= DAY_SECONDS) {
      state.dayTime -= DAY_SECONDS;
      state.day += 1;
      events |= EVENT_DAWN;
      state.wolves = [];
      if (state.day === 2 && !state.objectives.night) {
        state.objectives.night = true;
        showBanner('You survived Night 1!', 'Day 2 — the forest is yours again', 5);
      } else {
        showBanner(`Day ${state.day}`, '', 3);
      }
      if (state.sleeping) {
        state.sleeping = false;
        state.player.hp = clamp(state.player.hp + 30, 0, 100);
      }
    }
    const p = state.player;
    const wasNight = isNight();

    // Mouse-driven play: a click sets an auto-target; the player walks there and
    // swings the axe on arrival. A wolf target is chased while it lives; any WASD
    // input cancels the walk.
    if (state.autoTarget && !state.sleeping) {
      const at = state.autoTarget;
      if (at.chase) {
        if (!state.wolves.includes(at.chase)) state.autoTarget = null;
        else { at.x = at.chase.x; at.y = at.chase.y; }
      }
      if (state.autoTarget) {
        if (cmd && (cmd.mx || cmd.my)) {
          state.autoTarget = null;
        } else {
          const d = dist(p.x, p.y, at.x, at.y);
          if (d > 64) {
            const a = Math.atan2(at.y - p.y, at.x - p.x);
            cmd = { ...(cmd || {}), mx: Math.cos(a), my: Math.sin(a) };
          } else {
            swingAt(at.x, at.y);
            // The click's own target is gone (and nothing else is near that spot):
            // stop swinging at thin air.
            if (!nearestTarget(at.x, at.y, AXE_RANGE + 40)) state.autoTarget = null;
          }
        }
      }
    }

    // --- player movement ---
    if (cmd && !state.sleeping) {
      const mx = cmd.mx || 0;
      const my = cmd.my || 0;
      if (mx !== 0 || my !== 0) {
        const nx = p.x + mx * PLAYER_SPEED * dt;
        const ny = p.y + my * PLAYER_SPEED * dt;
        if (!blockedAt(nx, p.y)) p.x = nx;
        if (!blockedAt(p.x, ny)) p.y = ny;
        p.facing = Math.atan2(my, mx);
        p.moving = true;
        p.walkPhase += dt * 11;
      } else {
        p.moving = false;
      }
      if (cmd.swing) swingAt(cmd.swing.x, cmd.swing.y);
      if (cmd.place) placeBuilding(cmd.place.kind, cmd.place.x, cmd.place.y);
      if (cmd.eat) eatFood();
      if (cmd.sleep) trySleep();
    } else {
      p.moving = false;
    }

    // --- hunger, health, timers ---
    const drain = (wasNight ? 0.85 : 0.42) * dt;
    p.hunger = clamp(p.hunger - drain, 0, 100);
    if (p.hunger <= 0) p.hp -= 2 * dt;
    else if (p.hunger > 70 && p.hp < 100) p.hp = clamp(p.hp + 1.5 * dt, 0, 100);
    state.axeCooldown = Math.max(0, state.axeCooldown - dt);
    state.swingTimer = Math.max(0, state.swingTimer - dt);
    if (p.hp <= 0) {
      p.hp = 0;
      state.over = true;
      return events | EVENT_OVER;
    }

    // --- wolves: spawn at dusk and night, hunt, bite, fear the fire ---
    if (isNight() || phase().key === 'dusk') {
      state.wolfSpawnTimer -= dt;
      const cap = Math.min(2 + state.day, 7);
      if (state.wolfSpawnTimer <= 0 && state.wolves.length < cap) {
        spawnWolf();
        state.wolfSpawnTimer = 6 + rng.next() * 5;
      }
    }
    state.howlTimer -= dt;
    for (const w of state.wolves) {
      w.biteTimer = Math.max(0, w.biteTimer - dt);
      const d = dist(w.x, w.y, p.x, p.y);
      const lightEdge = nearestLight(w.x, w.y);
      if (!w.howled && d < 420) {
        w.howled = true;
        if (state.howlTimer <= 0) {
          state.howlTimer = 5;
          showMessage('A wolf howls in the dark…', 3);
        }
      }
      if (lightEdge < 0 && d > 130) {
        // Inside a campfire's glow the wolf will not come closer: it prowls the
        // edge of that light, orbiting the fire itself — so a player who steps
        // out from the fire can still reach it with an axe.
        const light = lightAt(w.x, w.y);
        if (light) {
          const a = Math.atan2(w.y - light.y, w.x - light.x) + dt * 0.5;
          const r = light.r + 20;
          const tx = light.x + Math.cos(a) * r;
          const ty = light.y + Math.sin(a) * r;
          w.x += (tx - w.x) * dt * 0.8;
          w.y += (ty - w.y) * dt * 0.8;
          w.angle = Math.atan2(p.y - w.y, p.x - w.x);
          continue;
        }
      }
      if (d > 42) {
        const a = Math.atan2(p.y - w.y, p.x - w.x);
        w.angle = a;
        const nx = w.x + Math.cos(a) * w.speed * dt;
        const ny = w.y + Math.sin(a) * w.speed * dt;
        if (!isPondAt(nx, ny)) { w.x = nx; w.y = ny; }
      } else if (w.biteTimer <= 0) {
        w.biteTimer = WOLF_BITE_COOLDOWN;
        p.hp = clamp(p.hp - WOLF_BITE, 0, 100);
        spawnSparks(p.x, p.y, '#ff5a4e', 8);
        events |= EVENT_HIT;
        if (p.hp <= 0) {
          p.hp = 0;
          state.over = true;
          return events | EVENT_OVER;
        }
      }
    }

    // --- ambient particles: leaves by day, embers by the fire ---
    if (rng.next() < dt * 2.2) spawnLeaf(false);
    for (const b of state.buildings) {
      if (b.kind === 'campfire' && rng.next() < dt * 14) spawnEmber(b.x, b.y - 8);
    }
    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const pt = state.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) { state.particles.splice(i, 1); continue; }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.kind === 'leaf') pt.vx += Math.sin(state.time * 2 + pt.y * 0.05) * 6 * dt;
      if (pt.kind === 'spark') pt.vy += 160 * dt;
    }
    return events;
  }

  return {
    state,
    reset,
    step,
    phase,
    isNight,
    daylight,
    tileAt,
    tileHash,
    swingAt,
    placeBuilding,
    eatFood,
    trySleep,
    spawnWolf,
    canAfford,
    hasWorkbench,
    score,
    showMessage,
    showBanner,
  };
}
