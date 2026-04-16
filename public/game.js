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

  // Clamp to map
  cam.x = Math.max(0, Math.min(gameMap.width  - canvas.width,  targetX));
  cam.y = Math.max(0, Math.min(gameMap.height - canvas.height, targetY));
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

  // Background
  ctx.fillStyle = gameMap.background;
  ctx.fillRect(cam.x, cam.y, canvas.width, canvas.height);

  // Map tile grid (subtle)
  drawGrid();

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
  const TILE = 40;
  ctx.strokeStyle = 'rgba(255,255,255,0.03)';
  ctx.lineWidth = 1;

  const startX = cam.x - (cam.x % TILE);
  const startY = cam.y - (cam.y % TILE);

  for (let x = startX; x < cam.x + canvas.width; x += TILE) {
    ctx.beginPath();
    ctx.moveTo(x, cam.y);
    ctx.lineTo(x, cam.y + canvas.height);
    ctx.stroke();
  }
  for (let y = startY; y < cam.y + canvas.height; y += TILE) {
    ctx.beginPath();
    ctx.moveTo(cam.x, y);
    ctx.lineTo(cam.x + canvas.width, y);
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

function drawBullets() {
  for (const b of gameState.bullets) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = b.color;
    ctx.shadowColor = b.color;
    ctx.shadowBlur  = b.r * 3;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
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
