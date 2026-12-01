// Emberwood — Survive the Night. Tunables for the whole game, in one place.
export const TILE = 48;
export const WORLD_TILES = 64; // 64 x 64 tiles of forest, meadow, rock and pond.
export const WORLD_PX = WORLD_TILES * TILE;

export const STEP = 1 / 60; // fixed simulation step, seconds.
export const DAY_SECONDS = 180; // one full day/night cycle, seconds.
export const PLAYER_SPEED = 150;
export const PLAYER_RADIUS = 14;
export const AXE_RANGE = 84;
export const AXE_DAMAGE = 10;
export const AXE_COOLDOWN = 0.35;
export const WOLF_SPEED = 92;
export const WOLF_HP = 30;
export const WOLF_BITE = 8;
export const WOLF_BITE_COOLDOWN = 1.2;
export const CAMPFIRE_LIGHT = 240;
export const TORCH_LIGHT = 150;
export const PLAYER_LIGHT = 70;

// Day phases, in seconds since dawn (dayTime 0 = sunrise).
export const PHASES = [
  { until: 12, key: 'dawn', label: 'Dawn' },
  { until: 60, key: 'morning', label: 'Morning' },
  { until: 105, key: 'midday', label: 'Midday' },
  { until: 135, key: 'afternoon', label: 'Afternoon' },
  { until: 150, key: 'dusk', label: 'Dusk' },
  { until: DAY_SECONDS, key: 'night', label: 'Night' },
];

// Building recipes: what each one costs and what it does.
export const BUILDINGS = {
  campfire: { name: 'Campfire', wood: 5, stone: 3, fiber: 0, light: CAMPFIRE_LIGHT, desc: 'Warm light that keeps wolves away' },
  wall: { name: 'Wooden Wall', wood: 4, stone: 0, fiber: 0, light: 0, desc: 'Blocks wolves' },
  shelter: { name: 'Shelter', wood: 10, stone: 0, fiber: 4, light: 0, desc: 'Click at night to sleep till dawn' },
  workbench: { name: 'Workbench', wood: 6, stone: 4, fiber: 0, light: 0, desc: 'Unlocks torch crafting' },
  torch: { name: 'Torch', wood: 2, stone: 0, fiber: 1, light: TORCH_LIGHT, desc: 'Portable light (needs a workbench)' },
};

// Hotbar slots, in order. `kind` is the inventory key or the build kind.
export const HOTBAR = [
  { key: 'axe', label: 'Axe', icon: '🪓' },
  { key: 'wood', label: 'Wood', icon: '🪵' },
  { key: 'stone', label: 'Stone', icon: '🪨' },
  { key: 'fiber', label: 'Fiber', icon: '🌿' },
  { key: 'berry', label: 'Berry', icon: '🫐' },
  { key: 'meat', label: 'Meat', icon: '🍖' },
  { key: 'torch', label: 'Torch', icon: '🔥' },
  { key: 'campfire', label: 'Campfire', icon: '⛺' },
];

export const OBJECTIVES = [
  { id: 'wood', label: 'Gather 10 wood' },
  { id: 'campfire', label: 'Build a campfire' },
  { id: 'night', label: 'Survive the first night' },
];

export const BEST_KEY = 'emberwood-best-score';
