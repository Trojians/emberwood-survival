// The screenshot scenes behind ?shot=cover|gather|night|dawn. Each one plays the real
// rules forward from a fresh world — the autopilot walks, chops, picks and builds with
// the same step() the player uses — then frames the moment. The same seed always
// grows the same forest, so re-shooting a scene gives the same frame.
import { STEP } from './config.js';
import { SCREEN_PLAY } from './render.js';

const MAX_STEPS = 60 * 300; // never simulate longer than five game-minutes per scene

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** Walk the player toward (tx, ty) until within `within` px, the step budget ends,
 * or the player stops making progress (blocked by water or trees: no pathfinding). */
function walkTo(world, tx, ty, within, budget) {
  const state = world.state;
  let steps = 0;
  let best = dist(state.player.x, state.player.y, tx, ty);
  let sinceProgress = 0;
  while (dist(state.player.x, state.player.y, tx, ty) > within && steps < budget) {
    const dx = tx - state.player.x;
    const dy = ty - state.player.y;
    const len = Math.hypot(dx, dy) || 1;
    world.step(STEP, { mx: dx / len, my: dy / len });
    steps += 1;
    const d = dist(state.player.x, state.player.y, tx, ty);
    if (d < best - 1) { best = d; sinceProgress = 0; }
    else if (++sinceProgress > 90) break; // stuck behind something: give up
  }
  return steps;
}

function nearestOf(state, list) {
  let best = null;
  let bestD = Infinity;
  for (const o of list) {
    const d = dist(state.player.x, state.player.y, o.x, o.y);
    if (d < bestD) { bestD = d; best = o; }
  }
  return best;
}

/** Chop/mine/pick the nearest object of a kind until it is gone. Returns steps used. */
function harvestOne(world, list, budget) {
  const state = world.state;
  let steps = 0;
  let target = nearestOf(state, list);
  if (!target) return 0;
  steps += walkTo(world, target.x, target.y, 62, budget);
  while (list.includes(target) && steps < budget) {
    world.step(STEP, { swing: { x: target.x, y: target.y } });
    steps += 1;
    // The axe has a cooldown; idle steps between swings.
    for (let i = 0; i < 22 && list.includes(target) && steps < budget; i += 1) {
      world.step(STEP, {});
      steps += 1;
    }
  }
  return steps;
}

/** Gather until the inventory holds the requested amounts — but never into the
 * evening: the autopilot stops before dusk, when the wolves come out. */
function gather(world, want) {
  const state = world.state;
  let steps = 0;
  while (state.inv.wood < want.wood && steps < MAX_STEPS && state.dayTime < 118) {
    const before = state.trees.length;
    steps += harvestOne(world, state.trees, MAX_STEPS - steps);
    if (state.trees.length === before) break; // no reachable tree left
  }
  while (state.inv.stone < want.stone && steps < MAX_STEPS && state.dayTime < 118) {
    const before = state.rocks.length;
    steps += harvestOne(world, state.rocks, MAX_STEPS - steps);
    if (state.rocks.length === before) break;
  }
  while (state.inv.berry < want.berry && steps < MAX_STEPS && state.dayTime < 118) {
    const before = state.bushes.length;
    steps += harvestOne(world, state.bushes, MAX_STEPS - steps);
    if (state.bushes.length === before) break;
  }
  return steps;
}

/** Place a building on the first clear spot around the player, trying offsets in order. */
function buildNear(world, kind, dx, dy) {
  const p = world.state.player;
  const offsets = [[dx, dy], [90, 0], [-90, 0], [0, 90], [0, -90], [90, 90], [-90, -90]];
  for (const [ox, oy] of offsets) {
    if (world.placeBuilding(kind, p.x + ox, p.y + oy)) return true;
  }
  return false;
}

/** Raise the base every scene shares: campfire, shelter and two walls. */
function buildBase(world) {
  buildNear(world, 'campfire', 70, 10);
  buildNear(world, 'shelter', -110, 60);
  buildNear(world, 'wall', 120, -70);
  buildNear(world, 'wall', -60, -110);
}

function topUpInventory(world) {
  const inv = world.state.inv;
  inv.wood = Math.max(inv.wood, 14);
  inv.stone = Math.max(inv.stone, 8);
  inv.fiber = Math.max(inv.fiber, 6);
  inv.berry = Math.max(inv.berry, 8);
  inv.meat = Math.max(inv.meat, 4);
  inv.torch = Math.max(inv.torch, 2);
}

/** Frame the staged moment: the player is alive, fed and unhurt, and only the wolves
 * this scene places are on screen. The simulation did the work; this is the camera. */
function frameScene(world) {
  const state = world.state;
  state.over = false;
  state.sleeping = false;
  state.autoTarget = null;
  state.player.hp = 100;
  state.player.hunger = 100;
  state.wolves = [];
  state.message = null;
}

function putWolf(world, dx, dy) {
  const p = world.state.player;
  world.state.wolves.push({ x: p.x + dx, y: p.y + dy, hp: 30, biteTimer: 0, howled: true, angle: Math.atan2(-dy, -dx), speed: 92 });
}

/**
 * Set `world` to the named scene and return the screen to draw over it.
 * cover: midday, player chopping beside a lit campfire, shelter and walls up, full pack,
 *   a wolf at the edge of the frame. gather: morning, player picking berries in the trees.
 * night: deep night, campfire glow, wolves circling, moon and stars.
 * dawn: morning of day 2, "You survived Night 1!" banner over the finished base.
 */
export function stageShot(name, world) {
  world.reset(1);
  const state = world.state;
  if (name === 'gather') {
    gather(world, { wood: 3, stone: 0, berry: 0 });
    const bush = nearestOf(state, state.bushes);
    if (bush) {
      walkTo(world, bush.x, bush.y, 62, MAX_STEPS);
      world.swingAt(bush.x, bush.y);
      for (let i = 0; i < 6; i += 1) world.step(STEP, {});
    }
    state.dayTime = 32; // morning light
    frameScene(world);
    return { screen: SCREEN_PLAY };
  }

  // cover, night and dawn all start from a real morning of gathering and building.
  gather(world, { wood: 24, stone: 9, berry: 6 });
  buildBase(world);
  topUpInventory(world);

  if (name === 'night') {
    state.dayTime = 164; // deep night
    const fire = state.buildings.find((b) => b.kind === 'campfire');
    if (fire) {
      world.state.player.x = fire.x - 40;
      world.state.player.y = fire.y + 70;
    }
    frameScene(world);
    putWolf(world, -250, -120);
    putWolf(world, 280, -60);
    putWolf(world, 240, 180);
    putWolf(world, -300, 140);
    return { screen: SCREEN_PLAY };
  }

  if (name === 'dawn') {
    state.day = 2;
    state.dayTime = 6; // first light
    state.objectives.wood = true;
    state.objectives.campfire = true;
    state.objectives.night = true;
    world.showBanner('You survived Night 1!', 'Day 2 — the forest is yours again', 30);
    const fire = state.buildings.find((b) => b.kind === 'campfire');
    if (fire) {
      world.state.player.x = fire.x - 30;
      world.state.player.y = fire.y + 80;
    }
    frameScene(world);
    world.showBanner('You survived Night 1!', 'Day 2 — the forest is yours again', 30);
    return { screen: SCREEN_PLAY };
  }

  // cover: midday, everything on screen at once.
  state.dayTime = 78; // midday sun
  const tree = nearestOf(state, state.trees);
  if (tree) {
    // Stand beside the tree for the frame (the chopping itself already happened
    // for real during gather); walking there could stall behind a pond.
    world.state.player.x = tree.x - 52;
    world.state.player.y = tree.y + 26;
    world.swingAt(tree.x, tree.y); // axe mid-swing for the frame
  }
  frameScene(world);
  putWolf(world, 520, -190);
  return { screen: SCREEN_PLAY };
}
