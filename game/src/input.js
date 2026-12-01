// Keyboard and mouse input. Each frame main.js asks for a command object:
// { mx, my, swing, place, eat, sleep, buildKind, selectSlot } — the world consumes it,
// so input never touches game state directly.
import { BUILDINGS, HOTBAR } from './config.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_BUILD = 4;
export const ACTION_EAT = 8;

export function createInput(canvas, onAction) {
  const keys = new Set();
  let mouseX = 0;
  let mouseY = 0;
  let mouseDown = false;
  let clickQueue = [];
  let actions = 0;
  let selectedSlot = 0;
  let buildKind = null; // kind being ghost-previewed, or null

  function keyOf(e) {
    return e.key.length === 1 ? e.key.toLowerCase() : e.key;
  }

  window.addEventListener('keydown', (e) => {
    const k = keyOf(e);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    if (e.repeat) return;
    keys.add(k);
    if (k === 'Enter' || k === ' ') actions |= ACTION_CONFIRM;
    if (k === 'p' || k === 'Escape') actions |= ACTION_PAUSE;
    if (k === 'b') actions |= ACTION_BUILD;
    if (k === 'e') actions |= ACTION_EAT;
    if (k >= '1' && k <= '8') {
      selectedSlot = Number(k) - 1;
      const slot = HOTBAR[selectedSlot];
      // Placeable slots arm the build ghost; the rest just select.
      buildKind = slot.key === 'campfire' || slot.key === 'torch' ? slot.key : null;
    }
    if (k === 'm') onAction?.('mute');
  });

  window.addEventListener('keyup', (e) => keys.delete(keyOf(e)));
  window.addEventListener('blur', () => keys.clear());

  function updateMouse(e) {
    const rect = canvas.getBoundingClientRect();
    mouseX = e.clientX - rect.left;
    mouseY = e.clientY - rect.top;
  }
  canvas.addEventListener('mousemove', updateMouse);
  canvas.addEventListener('mousedown', (e) => {
    updateMouse(e);
    mouseDown = true;
    clickQueue.push({ x: mouseX, y: mouseY });
  });
  window.addEventListener('mouseup', () => { mouseDown = false; });

  // The build menu (B) cycles through the buildable kinds in order.
  const BUILD_ORDER = ['campfire', 'wall', 'shelter', 'workbench', 'torch'];
  function cycleBuild() {
    const idx = buildKind ? BUILD_ORDER.indexOf(buildKind) : -1;
    buildKind = BUILD_ORDER[(idx + 1) % BUILD_ORDER.length];
    return buildKind;
  }

  function direction() {
    let mx = 0;
    let my = 0;
    if (keys.has('a') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('d') || keys.has('ArrowRight')) mx += 1;
    if (keys.has('w') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('s') || keys.has('ArrowDown')) my += 1;
    if (mx !== 0 && my !== 0) { mx *= Math.SQRT1_2; my *= Math.SQRT1_2; }
    return { mx, my };
  }

  return {
    takeActions() {
      const a = actions;
      actions = 0;
      return a;
    },
    takeClicks() {
      const c = clickQueue;
      clickQueue = [];
      return c;
    },
    direction,
    mouse() { return { x: mouseX, y: mouseY, down: mouseDown }; },
    get selectedSlot() { return selectedSlot; },
    set selectedSlot(v) { selectedSlot = v; },
    get buildKind() { return buildKind; },
    set buildKind(v) { buildKind = v; },
    cycleBuild,
    canAfford(kind, inv) {
      const r = BUILDINGS[kind];
      return r && inv.wood >= r.wood && inv.stone >= r.stone && inv.fiber >= r.fiber;
    },
  };
}
