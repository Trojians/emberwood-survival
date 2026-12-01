// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s
// steps (several in a slow frame, none in a fast one), and the renderer paints what is
// there. The game moves between four screens: title, play, paused and game over.
//
// ?seed=N fixes the world. ?shot=cover|gather|night|dawn (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a screenshot.
//
// window.__emberwood is the play-test hook: { state, world, screen, start, step, reset }.
import { BEST_KEY, BUILDINGS, HOTBAR, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_DAWN, EVENT_HIT, EVENT_OVER } from './world.js';
import { ACTION_BUILD, ACTION_CONFIRM, ACTION_EAT, ACTION_PAUSE, createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);
const audio = createAudio();

function resize() {
  renderer.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off: the best score then lasts this visit only.
  }
}

function runShot(name) {
  world.reset(seed);
  const scene = stageShot(name, world);
  const opts = { buildKind: null, selectedSlot: 0, mouse: { x: 0, y: 0 }, showBuildMenu: false };
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, opts);
    painted += 1;
    if (painted === 2) window.__shotReady = true;
    // Keep painting: a viewport resize (e.g. a screenshot tool's metrics override)
    // clears the canvas, and the scene must repaint itself at the new size.
    requestAnimationFrame(paint);
  }
  requestAnimationFrame(paint);
  window.__emberwood = { world, state: world.state, screen: scene.screen, step: (dt, cmd) => world.step(dt, cmd), reset: (s) => world.reset(s) };
}

function runGame() {
  const input = createInput(canvas, (action) => {
    if (action === 'mute') audio.toggleMute();
  });
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let showBuildMenu = false;

  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    world.reset(seed);
    accumulator = 0;
    screen = SCREEN_PLAY;
    showBuildMenu = false;
    input.buildKind = null;
    announce('Playing. Gather wood, build a campfire before dark.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    const s = world.score();
    if (s > best) {
      best = s;
      saveBest(best);
    }
    announce(`Game over. Score ${s}. Best ${best}.`);
  }

  // Button rectangles on the title and game-over screens, in screen pixels.
  function titleButton() {
    return { x: canvas.width / 2 - 130, y: canvas.height / 2 + 64, w: 260, h: 56 };
  }
  function overButton() {
    return { x: canvas.width / 2 - 130, y: canvas.height / 2 + 44, w: 260, h: 56 };
  }
  function inRect(px, py, r) {
    return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
  }

  function hotbarSlotAt(px, py) {
    const slotW = 62;
    const totalW = slotW * HOTBAR.length + 8 * (HOTBAR.length - 1);
    const sx = (canvas.width - totalW) / 2;
    const sy = canvas.height - 66;
    if (py < sy - 14 || py > sy + 54) return -1;
    const i = Math.floor((px - sx) / (slotW + 8));
    if (i < 0 || i >= HOTBAR.length) return -1;
    if (px < sx + i * (slotW + 8) || px > sx + i * (slotW + 8) + slotW) return -1;
    return i;
  }

  function buildMenuRowAt(px, py) {
    const kinds = ['campfire', 'wall', 'shelter', 'workbench', 'torch'];
    const w = 300;
    const h = 40 + kinds.length * 46;
    const x = canvas.width - w - 16;
    const y = 80;
    if (px < x || px > x + w || py < y + 40 || py > y + h) return null;
    const i = Math.floor((py - y - 40) / 46);
    return kinds[i] ?? null;
  }

  function handleClicks() {
    for (const click of input.takeClicks()) {
      audio.unlock();
      if (screen === SCREEN_TITLE) {
        if (inRect(click.x, click.y, titleButton())) {
          audio.click();
          startGame();
        }
        continue;
      }
      if (screen === SCREEN_OVER) {
        if (inRect(click.x, click.y, overButton())) {
          audio.click();
          startGame();
        }
        continue;
      }
      if (screen !== SCREEN_PLAY) continue;
      // Build menu rows arm a building kind.
      if (showBuildMenu) {
        const kind = buildMenuRowAt(click.x, click.y);
        if (kind) {
          input.buildKind = kind;
          showBuildMenu = false;
          audio.click();
          continue;
        }
      }
      // Hotbar slots select.
      const slot = hotbarSlotAt(click.x, click.y);
      if (slot >= 0) {
        input.selectedSlot = slot;
        const key = HOTBAR[slot].key;
        input.buildKind = key === 'campfire' || key === 'torch' ? key : null;
        audio.click();
        continue;
      }
      // Everything else is a world click: build, sleep, or swing the axe.
      const cam = renderer.camera(world.state);
      const wx = click.x + cam.x;
      const wy = click.y + cam.y;
      if (input.buildKind) {
        pendingPlace = { kind: input.buildKind, x: wx, y: wy };
        continue;
      }
      const shelter = world.state.buildings.find((b) => b.kind === 'shelter' && Math.hypot(b.x - wx, b.y - wy) < 50);
      if (shelter && world.isNight()) {
        pendingSleep = true;
        continue;
      }
      // Walk to the click and swing on arrival; chase a wolf while it lives.
      const wolf = world.state.wolves.find((w) => Math.hypot(w.x - wx, w.y - wy) < 40);
      world.state.autoTarget = { x: wx, y: wy, chase: wolf || null };
      pendingSwing = { x: wx, y: wy };
    }
  }

  let pendingSwing = null;
  let pendingPlace = null;
  let pendingSleep = false;

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) {
      startGame();
      return;
    }
    if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
      return;
    }
    if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
      return;
    }
    if (actions & ACTION_BUILD && screen === SCREEN_PLAY) {
      if (showBuildMenu) {
        showBuildMenu = false;
        input.buildKind = null;
      } else if (input.buildKind) {
        input.buildKind = null;
      } else {
        showBuildMenu = true;
      }
      audio.click();
    }
    if (actions & ACTION_EAT && screen === SCREEN_PLAY) pendingEat = true;
  }

  let pendingEat = false;

  function step() {
    if (screen === SCREEN_TITLE) {
      // The forest lives behind the title: leaves drift, the day creeps on.
      world.step(STEP, { mx: 0, my: 0 });
      return;
    }
    const dir = input.direction();
    const cmd = { mx: dir.mx, my: dir.my };
    if (pendingSwing) { cmd.swing = pendingSwing; pendingSwing = null; audio.chop(); }
    if (pendingPlace) { cmd.place = pendingPlace; pendingPlace = null; }
    if (pendingSleep) { cmd.sleep = true; pendingSleep = false; }
    if (pendingEat) { cmd.eat = true; pendingEat = false; }
    const events = world.step(STEP, cmd);
    if (events & EVENT_HIT) audio.hurt();
    if (events & EVENT_DAWN) audio.dawn();
    if (events & EVENT_OVER) endGame();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    handleClicks();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    const mouse = input.mouse();
    renderer.draw(world.state, screen, {
      buildKind: input.buildKind,
      selectedSlot: input.selectedSlot,
      mouse,
      showBuildMenu,
      canAfford: input.buildKind ? input.canAfford(input.buildKind, world.state.inv) : false,
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  world.reset(seed);
  window.__emberwood = {
    world,
    state: world.state,
    get screen() { return screen; },
    start: startGame,
    step: (dt, cmd) => world.step(dt, cmd),
    reset: (s) => world.reset(s),
  };
  announce('Emberwood. Press Enter or click Start to survive the night.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
