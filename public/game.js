'use strict';

// ─── Connection ───────────────────────────────────────────────────────────────
const socket = io();

// ─── DOM refs ─────────────────────────────────────────────────────────────────
const lobby       = document.getElementById('lobby');
const hud         = document.getElementById('hud');
const canvas      = document.getElementById('gameCanvas');
const ctx         = canvas.getContext('2d');
const nameInput   = document.getElementById('nameInput');
const joinBtn     = document.getElementById('joinBtn');
const mapLabel    = document.getElementById('mapLabel');
const scoreList   = document.getElementById('scoreList');
const weaponColor = document.getElementById('weaponColor');
const weaponName  = document.getElementById('weaponName');
const weaponDesc  = document.getElementById('weaponDesc');
const hpFill      = document.getElementById('hpFill');
const hpText      = document.getElementById('hpText');
const killfeed    = document.getElementById('killfeed');
const deadOverlay = document.getElementById('deadOverlay');
const deadMsg     = document.getElementById('deadMsg');
const respawnTimer = document.getElementById('respawnTimer');
const chatBox     = document.getElementById('chatBox');
const chatLog     = document.getElementById('chatLog');
const chatInput   = document.getElementById('chatInput');
const chatSend    = document.getElementById('chatSend');

// ─── Game state ───────────────────────────────────────────────────────────────
let myId      = null;
let gameMap   = null;
let gameState = { players: [], bullets: [] };
let explosions = [];

// Camera
const cam = { x: 0, y: 0 };

// Input
const keys = { up: false, down: false, left: false, right: false };
let mouseAngle = 0;
let shooting   = false;
let chatOpen   = false;

// ─── Resize canvas ────────────────────────────────────────────────────────────
function resizeCanvas() {
  const wrap = document.getElementById('canvasWrap');
  canvas.width  = wrap.clientWidth;
  canvas.height = wrap.clientHeight;
}
window.addEventListener('resize', resizeCanvas);

// ─── JOIN GAME ────────────────────────────────────────────────────────────────
joinBtn.addEventListener('click', joinGame);
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinGame(); });

function joinGame() {
  const name = nameInput.value.trim() || 'Player';
  myId = null;
  socket.emit('joinGame', { name });
}

// ─── Socket events ────────────────────────────────────────────────────────────

socket.on('joined', (data) => {
  myId    = socket.id;
  gameMap = data.map;

  lobby.classList.add('hidden');
  hud.classList.remove('hidden');

  resizeCanvas();
  updateMapLabel();
  requestAnimationFrame(gameLoop);
});

socket.on('gameState', (state) => {
  gameState = state;

  const me = state.players.find(p => p.id === myId);
  if (!me) return;

  // HUD – weapon
  weaponColor.style.background = me.weapon.color;
  weaponName.textContent  = me.weapon.name;
  weaponDesc.textContent  = me.weapon.description;

  // HUD – HP
  const pct = (me.hp / me.maxHp) * 100;
  hpFill.style.width = pct + '%';
  hpFill.style.background = pct > 50 ? '#2d9e2d' : pct > 25 ? '#e6a817' : '#e63946';
  hpText.textContent = `${me.hp} / ${me.maxHp}`;

  // HUD – scoreboard (top bar)
  scoreList.innerHTML = state.players
    .slice()
    .sort((a, b) => b.kills - a.kills)
    .slice(0, 6)
    .map(p => {
      const cls = p.id === myId ? 'score-entry me' : 'score-entry';
      return `<span class="${cls}">${p.name}: ${p.kills}K/${p.deaths}D</span>`;
    }).join('');

  // Dead overlay
  if (!me.alive) {
    if (deadOverlay.classList.contains('hidden')) {
      showDeadOverlay('You were eliminated!');
    }
  } else {
    deadOverlay.classList.add('hidden');
  }
});

socket.on('mapChange', ({ map }) => {
  gameMap = map;
  updateMapLabel();
  addKillfeedEntry('', '', `Map changed to: ${map.name}`, true);
});

socket.on('playerKilled', ({ killed, killedName, killer, killerName, weapon, scores }) => {
  if (killed === myId) {
    showDeadOverlay(`Killed by ${killerName} (${weapon ? weapon.name : '?'})`);
  }
  const weapStr = weapon ? ` [${weapon.name}]` : '';
  addKillfeedEntry(killerName, killedName, weapStr, false);
});

socket.on('playerRespawned', ({ id }) => {
  if (id === myId) {
    deadOverlay.classList.add('hidden');
  }
});

socket.on('explosion', ({ x, y, r }) => {
  explosions.push({ x, y, r, t: Date.now() });
});

socket.on('chat', ({ system, name, text }) => {
  appendChat(system, name, text);
});

// ─── Input handling ───────────────────────────────────────────────────────────

document.addEventListener('keydown', (e) => {
  if (chatOpen) {
    if (e.key === 'Escape') closeChat();
    return;
  }

  // Use e.code (physical key position) so movement works on any keyboard layout
  switch (e.code) {
    case 'KeyW': case 'ArrowUp':    keys.up    = true; e.preventDefault(); break;
    case 'KeyS': case 'ArrowDown':  keys.down  = true; e.preventDefault(); break;
    case 'KeyA': case 'ArrowLeft':  keys.left  = true; e.preventDefault(); break;
    case 'KeyD': case 'ArrowRight': keys.right = true; e.preventDefault(); break;
    case 'KeyT':
      e.preventDefault();
      openChat();
      break;
  }
});

document.addEventListener('keyup', (e) => {
  if (chatOpen) return;
  switch (e.code) {
    case 'KeyW': case 'ArrowUp':    keys.up    = false; break;
    case 'KeyS': case 'ArrowDown':  keys.down  = false; break;
    case 'KeyA': case 'ArrowLeft':  keys.left  = false; break;
    case 'KeyD': case 'ArrowRight': keys.right = false; break;
  }
});

canvas.addEventListener('mousemove', (e) => {
  if (!myId || !gameState) return;
  const me = gameState.players.find(p => p.id === myId);
  if (!me) return;

  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;

  // world coords of player on canvas
  const px = me.x - cam.x;
  const py = me.y - cam.y;

  mouseAngle = Math.atan2(my - py, mx - px);
});

canvas.addEventListener('mousedown', (e) => {
  if (e.button === 0) shooting = true;
});
canvas.addEventListener('mouseup', (e) => {
  if (e.button === 0) shooting = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ─── Input tick ───────────────────────────────────────────────────────────────
setInterval(() => {
  if (!myId || chatOpen) return;
  socket.emit('input', {
    up:    keys.up,
    down:  keys.down,
    left:  keys.left,
    right: keys.right,
    angle: mouseAngle,
    shoot: shooting,
  });
}, 1000 / 60);

// ─── Camera ───────────────────────────────────────────────────────────────────
function updateCamera() {
  if (!myId || !gameState || !gameMap) return;
  const me = gameState.players.find(p => p.id === myId);
  if (!me) return;

  const targetX = me.x - canvas.width  / 2;
  const targetY = me.y - canvas.height / 2;

  const maxCamX = gameMap.width  - canvas.width;
  const maxCamY = gameMap.height - canvas.height;

  // If the map is narrower/shorter than the canvas → center it (cam becomes negative,
  // which shifts the world-space origin to the right/down via ctx.translate(-cam, -cam)).
  // If the map is larger → clamp camera so it doesn't scroll past the edges.
  cam.x = maxCamX <= 0 ? maxCamX / 2 : Math.max(0, Math.min(maxCamX, targetX));
  cam.y = maxCamY <= 0 ? maxCamY / 2 : Math.max(0, Math.min(maxCamY, targetY));
}

// ─── Game loop ────────────────────────────────────────────────────────────────
function gameLoop() {
  updateCamera();
  draw();
  requestAnimationFrame(gameLoop);
}

// ─── Drawing ──────────────────────────────────────────────────────────────────
function draw() {
  if (!gameMap) {
    ctx.fillStyle = '#0d0d0d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return;
  }

  ctx.save();
  ctx.translate(-cam.x, -cam.y);

  // Fill entire viewport with a dark void colour first (visible when map is smaller than screen)
  ctx.fillStyle = '#0d0d0d';
  ctx.fillRect(cam.x, cam.y, canvas.width, canvas.height);

  // Map background (only over the map area)
  ctx.fillStyle = gameMap.background;
  ctx.fillRect(0, 0, gameMap.width, gameMap.height);

  // Map tile grid (subtle, clamped to map area)
  drawGrid();

  // Map border outline
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, gameMap.width, gameMap.height);

  // Walls
  drawWalls();

  // Explosions
  drawExplosions();

  // Bullets
  drawBullets();

  // Players
  drawPlayers();

  ctx.restore();
}

function drawGrid() {
  if (!gameMap) return;
  const TILE = 40;
  // Clamp grid to map bounds so it doesn't bleed into the void outside the map
  const x0 = Math.max(0,            Math.floor(cam.x / TILE) * TILE);
  const y0 = Math.max(0,            Math.floor(cam.y / TILE) * TILE);
  const x1 = Math.min(gameMap.width,  cam.x + canvas.width);
  const y1 = Math.min(gameMap.height, cam.y + canvas.height);

  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 1;

  for (let x = x0; x <= x1; x += TILE) {
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y1);
    ctx.stroke();
  }
  for (let y = y0; y <= y1; y += TILE) {
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
  }
}

function drawWalls() {
  if (!gameMap) return;
  ctx.fillStyle = gameMap.wallColor;
  for (const w of gameMap.walls) {
    // Only draw if on screen
    if (w.x + w.w < cam.x || w.x > cam.x + canvas.width) continue;
    if (w.y + w.h < cam.y || w.y > cam.y + canvas.height) continue;

    ctx.fillRect(w.x, w.y, w.w, w.h);

    // Edge highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1);
  }
}

function drawPlayers() {
  for (const p of gameState.players) {
    if (!p.alive) continue;

    const isMe = p.id === myId;
    const r    = 18;

    ctx.save();
    ctx.translate(p.x, p.y);

    // Shadow
    ctx.beginPath();
    ctx.ellipse(0, 6, r, r * 0.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fill();

    // Body circle
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    const gradient = ctx.createRadialGradient(-4, -4, 2, 0, 0, r);
    gradient.addColorStop(0, isMe ? '#6ef' : '#f96');
    gradient.addColorStop(1, isMe ? '#26a' : '#a30');
    ctx.fillStyle = gradient;
    ctx.fill();

    // Border
    ctx.strokeStyle = isMe ? '#7ff' : '#ffa060';
    ctx.lineWidth = isMe ? 3 : 2;
    ctx.stroke();

    // Weapon indicator (colored ring)
    ctx.beginPath();
    ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
    ctx.strokeStyle = p.weapon.color;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.5;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Gun barrel (direction indicator)
    ctx.rotate(p.angle);
    ctx.fillStyle = p.weapon.color;
    ctx.fillRect(r - 2, -4, 18, 8);

    ctx.restore();

    // Name tag
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.font = `bold 12px 'Segoe UI', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(-30, -r - 22, 60, 14);
    ctx.fillStyle = isMe ? '#7ff' : '#ffa060';
    ctx.fillText(p.name, 0, -r - 10);
    ctx.restore();

    // HP bar above name
    ctx.save();
    ctx.translate(p.x - 26, p.y - r - 8);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, 52, 5);
    const hpPct = p.hp / p.maxHp;
    ctx.fillStyle = hpPct > 0.5 ? '#3d3' : hpPct > 0.25 ? '#fa0' : '#e33';
    ctx.fillRect(0, 0, 52 * hpPct, 5);
    ctx.restore();
  }
}

// ─── Bullet shape renderer ────────────────────────────────────────────────────

function drawBullets() {
  const now = Date.now();
  for (const b of gameState.bullets) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.shadowColor = b.color;
    ctx.shadowBlur  = b.r * 3;
    _drawBulletShape(b, now);
    ctx.shadowBlur = 0;
    ctx.restore();
  }
}

function _drawBulletShape(b, now) {
  const age  = now - (b.created || now);
  const spin = (age * 0.006) % (Math.PI * 2);
  const r    = b.r;
  const c    = b.color;
  const a    = b.angle || 0;

  switch (b.shape) {

    // ── diamond ──────────────────────────────────────────────────────────────
    case 'diamond':
    case 'smalldiamond': {
      ctx.rotate(Math.PI / 4);
      const s = r * 1.5;
      ctx.fillStyle = c;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      // bright centre
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(-s * 0.15, -s * 0.15, s * 0.3, s * 0.3);
      break;
    }

    // ── pellet (shotgun square) ───────────────────────────────────────────────
    case 'pellet': {
      ctx.rotate(spin);
      const p = r * 1.3;
      ctx.fillStyle = c;
      ctx.fillRect(-p / 2, -p / 2, p, p);
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(-p / 2, -p / 2, p, p);
      break;
    }

    // ── elongated (machine gun) ───────────────────────────────────────────────
    case 'elongated': {
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 3.5, r * 0.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.ellipse(r * 0.5, 0, r * 1.2, r * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    // ── needle (sniper — very long thin) ─────────────────────────────────────
    case 'needle': {
      ctx.rotate(a);
      const grad = ctx.createLinearGradient(-r * 7, 0, r * 7, 0);
      grad.addColorStop(0,   c + '00');
      grad.addColorStop(0.4, c);
      grad.addColorStop(0.6, '#ffffff');
      grad.addColorStop(1,   c + '00');
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 7, r * 0.35, 0, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      break;
    }

    // ── rocket (triangle pointing forward) ────────────────────────────────────
    case 'rocket': {
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(r * 2.2,  0);
      ctx.lineTo(-r,        r * 0.9);
      ctx.lineTo(-r * 0.5,  0);
      ctx.lineTo(-r,       -r * 0.9);
      ctx.closePath();
      ctx.fillStyle = c;
      ctx.fill();
      // flame tail
      ctx.beginPath();
      ctx.moveTo(-r * 0.5,  0);
      ctx.lineTo(-r * 2.2,  r * 0.5);
      ctx.lineTo(-r * 1.5,  0);
      ctx.lineTo(-r * 2.2, -r * 0.5);
      ctx.closePath();
      ctx.fillStyle = '#FFD700';
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(age * 0.03);
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }

    // ── ring (bouncer) ────────────────────────────────────────────────────────
    case 'ring': {
      const pulse = 1 + 0.18 * Math.sin(age * 0.012);
      ctx.beginPath();
      ctx.arc(0, 0, r * pulse, 0, Math.PI * 2);
      ctx.strokeStyle = c;
      ctx.lineWidth = r * 0.55;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * pulse * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = c + '44';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      break;
    }

    // ── star4 (tri-shot) ─────────────────────────────────────────────────────
    case 'star4': {
      ctx.rotate(spin);
      _star(ctx, 0, 0, r * 1.6, r * 0.55, 4, c);
      break;
    }

    // ── laserbeam (laser gun) ─────────────────────────────────────────────────
    case 'laserbeam': {
      ctx.rotate(a);
      const lg = ctx.createLinearGradient(-r * 8, 0, r * 8, 0);
      lg.addColorStop(0,    c + '00');
      lg.addColorStop(0.35, c);
      lg.addColorStop(0.5,  '#ffffff');
      lg.addColorStop(0.65, c);
      lg.addColorStop(1,    c + '00');
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 8, r * 0.28, 0, 0, Math.PI * 2);
      ctx.fillStyle = lg;
      ctx.fill();
      // core dot
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      break;
    }

    // ── blob (grenade launcher) ───────────────────────────────────────────────
    case 'blob': {
      ctx.rotate(spin * 0.4);
      const pts = 7;
      ctx.beginPath();
      for (let i = 0; i <= pts; i++) {
        const ang = (i / pts) * Math.PI * 2;
        const wobble = r * (0.8 + 0.35 * Math.sin(age * 0.007 + i * 2.1));
        const x = Math.cos(ang) * wobble;
        const y = Math.sin(ang) * wobble;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = c;
      ctx.fill();
      // highlight
      ctx.beginPath();
      ctx.arc(-r * 0.25, -r * 0.25, r * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fill();
      break;
    }

    // ── plasma (plasma cannon) ────────────────────────────────────────────────
    case 'plasma': {
      const pulse = 1 + 0.15 * Math.sin(age * 0.014);
      // outer halo
      ctx.beginPath();
      ctx.arc(0, 0, r * pulse * 2, 0, Math.PI * 2);
      ctx.strokeStyle = c + '30';
      ctx.lineWidth = 3;
      ctx.stroke();
      // mid ring
      ctx.beginPath();
      ctx.arc(0, 0, r * pulse * 1.4, 0, Math.PI * 2);
      ctx.strokeStyle = c + '70';
      ctx.lineWidth = 2;
      ctx.stroke();
      // core radial gradient
      const pg = ctx.createRadialGradient(0, 0, 0, 0, 0, r * pulse);
      pg.addColorStop(0,   '#ffffff');
      pg.addColorStop(0.3, c);
      pg.addColorStop(1,   c + '00');
      ctx.beginPath();
      ctx.arc(0, 0, r * pulse, 0, Math.PI * 2);
      ctx.fillStyle = pg;
      ctx.fill();
      break;
    }

    // ── bolt (crossbow) ───────────────────────────────────────────────────────
    case 'bolt': {
      ctx.rotate(a);
      const bLen = r * 5.5;
      // shaft
      ctx.fillStyle = '#7B3F00';
      ctx.fillRect(-bLen, -r * 0.18, bLen * 2, r * 0.36);
      // metal tip
      ctx.beginPath();
      ctx.moveTo(bLen,         0);
      ctx.lineTo(bLen - r * 1.4, -r * 0.65);
      ctx.lineTo(bLen - r * 1.4,  r * 0.65);
      ctx.closePath();
      ctx.fillStyle = '#C0C0C0';
      ctx.fill();
      // fletching left
      ctx.beginPath();
      ctx.moveTo(-bLen,          0);
      ctx.lineTo(-bLen + r * 1.6, -r * 0.9);
      ctx.lineTo(-bLen + r,       0);
      ctx.closePath();
      ctx.fillStyle = '#8B0000';
      ctx.fill();
      // fletching right
      ctx.beginPath();
      ctx.moveTo(-bLen,          0);
      ctx.lineTo(-bLen + r * 1.6,  r * 0.9);
      ctx.lineTo(-bLen + r,        0);
      ctx.closePath();
      ctx.fillStyle = '#8B0000';
      ctx.fill();
      break;
    }

    // ── flame (flamethrower) ──────────────────────────────────────────────────
    case 'flame': {
      const flicker = 0.7 + 0.3 * Math.sin(age * 0.08 + Math.random() * 0.5);
      const fg = ctx.createRadialGradient(0, 0, 0, 0, 0, r * flicker * 1.8);
      fg.addColorStop(0,   '#FFFFFF');
      fg.addColorStop(0.2, '#FFFF00');
      fg.addColorStop(0.5, c);
      fg.addColorStop(1,   c + '00');
      ctx.beginPath();
      ctx.arc(0, 0, r * flicker * 1.8, 0, Math.PI * 2);
      ctx.fillStyle = fg;
      ctx.fill();
      break;
    }

    // ── snowflake (ice blaster) ───────────────────────────────────────────────
    case 'snowflake': {
      ctx.rotate(spin * 0.5);
      ctx.strokeStyle = c;
      ctx.lineWidth = 1.8;
      const arms = 6;
      for (let i = 0; i < arms; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / (arms / 2));
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, r * 1.9);
        ctx.stroke();
        // branches
        for (const br of [0.55, 1.0]) {
          ctx.beginPath();
          ctx.moveTo(0, r * br);
          ctx.lineTo( r * 0.45, r * (br + 0.45));
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, r * br);
          ctx.lineTo(-r * 0.45, r * (br + 0.45));
          ctx.stroke();
        }
        ctx.restore();
      }
      // centre dot
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      break;
    }

    // ── lightning (thunder rifle) ─────────────────────────────────────────────
    case 'lightning': {
      ctx.rotate(a);
      const lLen = r * 5;
      const amp  = r * 1.0;
      // outer glow stroke
      ctx.beginPath();
      ctx.moveTo(-lLen,      amp * 0.6);
      ctx.lineTo(-lLen / 3, -amp);
      ctx.lineTo( lLen / 3,  amp);
      ctx.lineTo( lLen,     -amp * 0.6);
      ctx.strokeStyle = c + '55';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.stroke();
      // bright bolt
      ctx.strokeStyle = c;
      ctx.lineWidth = 3;
      ctx.stroke();
      // white core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      break;
    }

    // ── bubble (toxic launcher) ───────────────────────────────────────────────
    case 'bubble': {
      const bp = 1 + 0.12 * Math.sin(age * 0.016);
      // outer translucent shell
      ctx.beginPath();
      ctx.arc(0, 0, r * bp, 0, Math.PI * 2);
      ctx.strokeStyle = c;
      ctx.lineWidth = r * 0.5;
      ctx.globalAlpha = 0.8;
      ctx.stroke();
      ctx.globalAlpha = 1;
      // inner shimmer
      ctx.beginPath();
      ctx.arc(-r * 0.3 * bp, -r * 0.3 * bp, r * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fill();
      // toxic droplet inside
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.3 * bp, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
      break;
    }

    // ── railslug (railgun) ────────────────────────────────────────────────────
    case 'railslug': {
      ctx.rotate(a);
      const rLen = r * 11;
      const rg = ctx.createLinearGradient(-rLen, 0, rLen, 0);
      rg.addColorStop(0,    c + '00');
      rg.addColorStop(0.2,  c + '88');
      rg.addColorStop(0.45, '#ffffff');
      rg.addColorStop(0.55, '#ffffff');
      rg.addColorStop(0.8,  c + '88');
      rg.addColorStop(1,    c + '00');
      ctx.beginPath();
      ctx.ellipse(0, 0, rLen, r * 0.22, 0, 0, Math.PI * 2);
      ctx.fillStyle = rg;
      ctx.fill();
      // perpendicular energy arcs
      ctx.strokeStyle = c + 'aa';
      ctx.lineWidth = 1;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.arc(i * r * 2.5, 0, r * 0.7, 0, Math.PI);
        ctx.stroke();
      }
      break;
    }

    // ── drill (drill blaster) ─────────────────────────────────────────────────
    case 'drill': {
      ctx.rotate(spin * 3);
      // outer diamond
      ctx.rotate(Math.PI / 4);
      const ds = r * 1.5;
      ctx.fillStyle = c;
      ctx.fillRect(-ds / 2, -ds / 2, ds, ds);
      ctx.rotate(-Math.PI / 4);
      // cross grooves
      ctx.strokeStyle = '#5C3A1E';
      ctx.lineWidth = r * 0.3;
      ctx.beginPath();
      ctx.moveTo(-r * 1.2, 0); ctx.lineTo(r * 1.2, 0);
      ctx.moveTo(0, -r * 1.2); ctx.lineTo(0, r * 1.2);
      ctx.stroke();
      // tip highlight
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fill();
      break;
    }

    // ── star5 (star cannon) ───────────────────────────────────────────────────
    case 'star5': {
      ctx.rotate(spin * 0.8);
      _star(ctx, 0, 0, r * 1.7, r * 0.6, 5, c);
      // inner glow
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fill();
      break;
    }

    // ── vortex (vortex blaster) ───────────────────────────────────────────────
    case 'vortex': {
      const vs = spin * 2.5;
      // three orbiting dots
      for (let i = 0; i < 3; i++) {
        const ang = vs + (i * Math.PI * 2) / 3;
        const ox = Math.cos(ang) * r * 0.9;
        const oy = Math.sin(ang) * r * 0.9;
        ctx.beginPath();
        ctx.arc(ox, oy, r * 0.35, 0, Math.PI * 2);
        ctx.fillStyle = c;
        ctx.shadowColor = c;
        ctx.shadowBlur  = r * 4;
        ctx.fill();
      }
      // outer ring
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.3, 0, Math.PI * 2);
      ctx.strokeStyle = c + '60';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // centre
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      break;
    }

    // ── fallback circle ───────────────────────────────────────────────────────
    default: {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
      break;
    }
  }
}

// Helper: draw N-pointed star centred at (cx,cy)
function _star(ctx, cx, cy, outerR, innerR, points, color) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const ang = (i * Math.PI) / points - Math.PI / 2;
    const rad = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(ang) * rad;
    const y = cy + Math.sin(ang) * rad;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawExplosions() {
  const now = Date.now();
  explosions = explosions.filter(ex => now - ex.t < 500);

  for (const ex of explosions) {
    const age = (now - ex.t) / 500;  // 0 → 1
    const scale = age;

    ctx.save();
    ctx.translate(ex.x, ex.y);
    ctx.globalAlpha = 1 - age;

    // Outer ring
    ctx.beginPath();
    ctx.arc(0, 0, ex.r * scale, 0, Math.PI * 2);
    ctx.strokeStyle = '#ff6b35';
    ctx.lineWidth   = 4;
    ctx.stroke();

    // Inner glow
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, ex.r * scale * 0.6);
    grad.addColorStop(0, 'rgba(255,200,50,0.5)');
    grad.addColorStop(1, 'rgba(255,100,20,0)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.restore();
  }
}

// ─── Kill feed ────────────────────────────────────────────────────────────────
function addKillfeedEntry(killer, killed, extra, system) {
  const el = document.createElement('div');
  el.className = 'kf-entry';

  if (system) {
    el.innerHTML = `<span style="color:#6c6c9a;font-style:italic;">${killer}${killed}${extra}</span>`;
  } else {
    el.innerHTML =
      `<span class="kf-killer">${escHtml(killer)}</span>` +
      ` <span style="color:#555">killed</span> ` +
      `<span class="kf-killed">${escHtml(killed)}</span>` +
      `<span class="kf-weapon">${escHtml(extra)}</span>`;
  }

  killfeed.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 500);
  }, 4000);

  // Keep max 6 entries
  while (killfeed.children.length > 6) killfeed.firstChild.remove();
}

// ─── Dead overlay ─────────────────────────────────────────────────────────────
let respawnInterval = null;

function showDeadOverlay(msg) {
  deadMsg.textContent = msg;
  deadOverlay.classList.remove('hidden');
  let t = 3;
  respawnTimer.textContent = t;
  clearInterval(respawnInterval);
  respawnInterval = setInterval(() => {
    t--;
    respawnTimer.textContent = Math.max(0, t);
    if (t <= 0) clearInterval(respawnInterval);
  }, 1000);
}

// ─── Chat ─────────────────────────────────────────────────────────────────────
function openChat() {
  chatOpen = true;
  chatBox.classList.remove('hidden');
  chatInput.focus();
}

function closeChat() {
  chatOpen = false;
  chatBox.classList.add('hidden');
  chatInput.blur();
  canvas.focus();
}

chatSend.addEventListener('click', sendChat);
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendChat();
  if (e.key === 'Escape') closeChat();
  e.stopPropagation();
});

function sendChat() {
  const text = chatInput.value.trim();
  if (text) {
    socket.emit('chat', { text });
    chatInput.value = '';
  }
  closeChat();
}

function appendChat(system, name, text) {
  const el = document.createElement('div');
  el.className = system ? 'chat-msg system' : 'chat-msg';
  if (system) {
    el.textContent = text;
  } else {
    el.innerHTML = `<span class="chat-name">${escHtml(name)}</span>: ${escHtml(text)}`;
  }
  chatLog.appendChild(el);
  chatLog.scrollTop = chatLog.scrollHeight;

  // Show chat briefly on new message
  if (!chatOpen) {
    chatBox.classList.remove('hidden');
    clearTimeout(chatBox._hideTimer);
    chatBox._hideTimer = setTimeout(() => {
      if (!chatOpen) chatBox.classList.add('hidden');
    }, 4000);
  }
}

// ─── Map label ────────────────────────────────────────────────────────────────
function updateMapLabel() {
  if (!gameMap) return;
  mapLabel.textContent = `Map: ${gameMap.name}`;
}

// ─── Utils ────────────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
