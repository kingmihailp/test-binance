'use strict';

const MAP_W = 1200;
const MAP_H = 800;
const TILE = 40;

// Helper to build a wall rect
function wall(x, y, w, h) {
  return { x, y, w, h };
}

// ─── MAP DEFINITIONS ────────────────────────────────────────────────────────
const MAPS = [
  // ── 1. Open Arena ──────────────────────────────────────────────────────────
  {
    id: 'arena',
    name: 'Open Arena',
    background: '#1a1a2e',
    wallColor: '#4a4e69',
    width: MAP_W,
    height: MAP_H,
    spawnPoints: [
      { x: 80,  y: 80  },
      { x: MAP_W - 80, y: 80  },
      { x: 80,  y: MAP_H - 80 },
      { x: MAP_W - 80, y: MAP_H - 80 },
      { x: MAP_W / 2, y: 80  },
      { x: MAP_W / 2, y: MAP_H - 80 },
    ],
    walls: [
      // Border walls
      wall(0,       0,        MAP_W, TILE),
      wall(0,       MAP_H - TILE, MAP_W, TILE),
      wall(0,       0,        TILE,  MAP_H),
      wall(MAP_W - TILE, 0,   TILE,  MAP_H),
      // Center pillars
      wall(MAP_W/2 - 60, MAP_H/2 - 60, 120, 120),
      // Corner covers
      wall(200, 200, 80, 80),
      wall(MAP_W - 280, 200, 80, 80),
      wall(200, MAP_H - 280, 80, 80),
      wall(MAP_W - 280, MAP_H - 280, 80, 80),
      // Mid side covers
      wall(MAP_W/2 - 20, 100,  40, 80),
      wall(MAP_W/2 - 20, MAP_H - 180, 40, 80),
      wall(100, MAP_H/2 - 20, 80, 40),
      wall(MAP_W - 180, MAP_H/2 - 20, 80, 40),
    ],
  },

  // ── 2. Maze ─────────────────────────────────────────────────────────────────
  {
    id: 'maze',
    name: 'The Maze',
    background: '#0d1117',
    wallColor: '#30363d',
    width: MAP_W,
    height: MAP_H,
    spawnPoints: [
      { x: 80,  y: 80  },
      { x: MAP_W - 80, y: MAP_H - 80 },
      { x: 80,  y: MAP_H - 80 },
      { x: MAP_W - 80, y: 80  },
    ],
    walls: [
      // Border
      wall(0,  0,  MAP_W, TILE),
      wall(0,  MAP_H - TILE, MAP_W, TILE),
      wall(0,  0,  TILE,  MAP_H),
      wall(MAP_W - TILE, 0, TILE, MAP_H),
      // Horizontal corridors
      wall(TILE,      160, 320, TILE),
      wall(440,       160, 320, TILE),
      wall(TILE,      320, 200, TILE),
      wall(340,       320, 520, TILE),
      wall(TILE,      480, 440, TILE),
      wall(600,       480, 560, TILE),
      wall(TILE,      640, 320, TILE),
      wall(440,       640, 320, TILE),
      // Vertical dividers
      wall(280, TILE,  TILE, 200),
      wall(280, 360,   TILE, 160),
      wall(560, 200,   TILE, 200),
      wall(560, 520,   TILE, 160),
      wall(840, TILE,  TILE, 320),
      wall(840, 440,   TILE, 240),
      wall(440, 360,   TILE, 160),
    ],
  },

  // ── 3. Bridge ───────────────────────────────────────────────────────────────
  // Layout: top shore | water channel | middle corridor | water channel | bottom shore
  // Three bridge passages (160px wide each) cross each water channel
  {
    id: 'bridge',
    name: 'Bridge Battle',
    background: '#0a192f',
    wallColor: '#172a45',
    width: MAP_W,
    height: MAP_H,
    spawnPoints: [
      // Top shore (y: 40–200)
      { x: 300,         y: 120 },
      { x: MAP_W / 2,   y: 120 },
      { x: MAP_W - 300, y: 120 },
      // Bottom shore (y: 600–760)
      { x: 300,         y: MAP_H - 120 },
      { x: MAP_W - 300, y: MAP_H - 120 },
      // Middle corridor (y: 280–520)
      { x: 200,         y: MAP_H / 2 },
      { x: MAP_W - 200, y: MAP_H / 2 },
    ],
    walls: [
      // Border
      wall(0,            0,       MAP_W, TILE),
      wall(0,  MAP_H - TILE,      MAP_W, TILE),
      wall(0,            0,       TILE,  MAP_H),
      wall(MAP_W - TILE, 0,       TILE,  MAP_H),
      // Top water channel (y: 200–280) with 3 bridge gaps (each 160px wide)
      // Left segment:   x 40–100
      wall(TILE,  200,  60, 80),
      // Bridge gap:     x 100–260  (left bridge)
      // Center-L seg:   x 260–520
      wall(260,   200, 260, 80),
      // Bridge gap:     x 520–680  (center bridge)
      // Center-R seg:   x 680–940
      wall(680,   200, 260, 80),
      // Bridge gap:     x 940–1100 (right bridge)
      // Right segment:  x 1100–1160
      wall(1100,  200,  60, 80),
      // Bottom water channel (y: 520–600), same structure
      wall(TILE,  520,  60, 80),
      wall(260,   520, 260, 80),
      wall(680,   520, 260, 80),
      wall(1100,  520,  60, 80),
      // Cover inside bridge passages (gives players something to hide behind)
      wall(155,   295,  30, 90),   // left bridge
      wall(585,   295,  30, 90),   // center bridge
      wall(1015,  295,  30, 90),   // right bridge
      // Cover in middle corridor
      wall(440, MAP_H/2 - 40, 80, 80),
      wall(680, MAP_H/2 - 40, 80, 80),
    ],
  },

  // ── 4. Dungeon ──────────────────────────────────────────────────────────────
  {
    id: 'dungeon',
    name: 'Dungeon',
    background: '#120a00',
    wallColor: '#3d2b1f',
    width: MAP_W,
    height: MAP_H,
    spawnPoints: [
      { x: 120, y: 120 },
      { x: MAP_W - 120, y: MAP_H - 120 },
      { x: MAP_W - 120, y: 120 },
      { x: 120, y: MAP_H - 120 },
      { x: MAP_W/2, y: MAP_H/2 },
    ],
    walls: [
      // Border
      wall(0,  0,  MAP_W, TILE),
      wall(0,  MAP_H - TILE, MAP_W, TILE),
      wall(0,  0,  TILE,  MAP_H),
      wall(MAP_W - TILE, 0, TILE, MAP_H),
      // Rooms and corridors
      // Left room walls
      wall(TILE, TILE, 240, TILE),
      wall(TILE, TILE, TILE, 200),
      wall(TILE, 300, TILE, 200),
      wall(TILE, 300, 240, TILE),
      wall(TILE, 500, 240, TILE),
      // Right room walls
      wall(MAP_W - TILE - 240, TILE, 240, TILE),
      wall(MAP_W - 2*TILE, TILE, TILE, 200),
      wall(MAP_W - 2*TILE, 300, TILE, 200),
      wall(MAP_W - TILE - 240, 300, 240, TILE),
      wall(MAP_W - TILE - 240, 500, 240, TILE),
      // Middle horizontal walls
      wall(340, 200, 520, TILE),
      wall(340, 600, 520, TILE),
      // Center T-walls
      wall(MAP_W/2 - 100, 300, TILE, 200),
      wall(MAP_W/2 + 60, 300, TILE, 200),
      // Top/bottom mid walls
      wall(300, TILE, TILE, 160),
      wall(MAP_W - 340, TILE, TILE, 160),
      wall(300, MAP_H - TILE - 160, TILE, 160),
      wall(MAP_W - 340, MAP_H - TILE - 160, TILE, 160),
    ],
  },
];

function getRandomMap(excludeId) {
  const available = excludeId
    ? MAPS.filter(m => m.id !== excludeId)
    : MAPS;
  return available[Math.floor(Math.random() * available.length)];
}

module.exports = { MAPS, getRandomMap };
