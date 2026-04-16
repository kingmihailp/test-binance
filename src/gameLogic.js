'use strict';

const { getRandomWeapon } = require('./weapons');
const { getRandomMap }    = require('./maps');

const TICK_RATE      = 60;          // server ticks per second
const TICK_MS        = 1000 / TICK_RATE;
const PLAYER_SPEED   = 200;        // px / second
const PLAYER_RADIUS  = 18;
const BULLET_LIFETIME = 4000;      // ms
const MAP_CHANGE_KILLS = 10;       // total kills before map rotation

class GameRoom {
  constructor(io, roomId) {
    this.io      = io;
    this.roomId  = roomId;
    this.players = new Map();   // socketId -> player state
    this.bullets = new Map();   // bulletId -> bullet state
    this.map     = getRandomMap();
    this.nextBulletId = 0;
    this.totalKills   = 0;
    this.scores       = {};     // socketId -> kill count
    this.running      = false;
    this._interval    = null;
  }

  // ── Player management ─────────────────────────────────────────────────────

  addPlayer(socket, name) {
    const spawn = this._getSpawn();
    const weapon = getRandomWeapon();
    const player = {
      id:       socket.id,
      name:     name || 'Player',
      x:        spawn.x,
      y:        spawn.y,
      angle:    0,
      hp:       100,
      maxHp:    100,
      weapon,
      lastShot: 0,
      alive:    true,
      kills:    0,
      deaths:   0,
      vx:       0,
      vy:       0,
    };
    this.players.set(socket.id, player);
    this.scores[socket.id] = 0;

    if (!this.running && this.players.size >= 1) {
      this.start();
    }

    return player;
  }

  removePlayer(socketId) {
    this.players.delete(socketId);
    delete this.scores[socketId];
    if (this.players.size === 0) {
      this.stop();
    }
  }

  // ── Input handling ────────────────────────────────────────────────────────

  handleInput(socketId, input) {
    const p = this.players.get(socketId);
    if (!p || !p.alive) return;

    // Normalize movement vector
    let dx = 0, dy = 0;
    if (input.up)    dy -= 1;
    if (input.down)  dy += 1;
    if (input.left)  dx -= 1;
    if (input.right) dx += 1;

    const len = Math.hypot(dx, dy) || 1;
    p.vx = dx === 0 && dy === 0 ? 0 : (dx / len) * PLAYER_SPEED;
    p.vy = dx === 0 && dy === 0 ? 0 : (dy / len) * PLAYER_SPEED;

    p.angle = input.angle || 0;

    if (input.shoot) {
      this._tryShoot(p);
    }
  }

  // ── Game loop ─────────────────────────────────────────────────────────────

  start() {
    this.running = true;
    let last = Date.now();
    this._interval = setInterval(() => {
      const now = Date.now();
      const dt  = (now - last) / 1000;
      last = now;
      this._tick(dt, now);
    }, TICK_MS);
  }

  stop() {
    this.running = false;
    clearInterval(this._interval);
  }

  _tick(dt, now) {
    this._movePlayers(dt);
    this._moveBullets(dt, now);
    this._checkCollisions(now);
    this._broadcast();
  }

  // ── Movement ──────────────────────────────────────────────────────────────

  _movePlayers(dt) {
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      let nx = p.x + p.vx * dt;
      let ny = p.y + p.vy * dt;

      // Clamp to map bounds
      nx = Math.max(PLAYER_RADIUS, Math.min(this.map.width  - PLAYER_RADIUS, nx));
      ny = Math.max(PLAYER_RADIUS, Math.min(this.map.height - PLAYER_RADIUS, ny));

      // Wall collision
      if (!this._collidesWithWalls(nx, p.y, PLAYER_RADIUS)) p.x = nx;
      if (!this._collidesWithWalls(p.x, ny, PLAYER_RADIUS)) p.y = ny;
    }
  }

  _moveBullets(dt, now) {
    for (const [id, b] of this.bullets) {
      if (now - b.created > (b.lifetime || BULLET_LIFETIME)) {
        this.bullets.delete(id);
        continue;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Wall bounce / destroy
      const hitWall = this._collidesWithWalls(b.x, b.y, b.r);
      if (hitWall) {
        if (b.bounces > 0) {
          this._bounceOff(b, hitWall);
          b.bounces--;
        } else {
          if (b.explosive) this._explode(b, now);
          this.bullets.delete(id);
        }
        continue;
      }

      // Out of bounds
      if (b.x < 0 || b.x > this.map.width || b.y < 0 || b.y > this.map.height) {
        this.bullets.delete(id);
      }
    }
  }

  // ── Shooting ──────────────────────────────────────────────────────────────

  _tryShoot(player) {
    const now = Date.now();
    if (now - player.lastShot < player.weapon.fireRate) return;
    player.lastShot = now;

    const w = player.weapon;
    for (let i = 0; i < w.bulletsPerShot; i++) {
      const jitter = (Math.random() - 0.5) * w.spread;
      const angle  = player.angle + jitter;
      const id     = this.nextBulletId++;

      this.bullets.set(id, {
        id,
        owner:     player.id,
        x:         player.x + Math.cos(angle) * (PLAYER_RADIUS + 2),
        y:         player.y + Math.sin(angle) * (PLAYER_RADIUS + 2),
        vx:        Math.cos(angle) * w.bulletSpeed,
        vy:        Math.sin(angle) * w.bulletSpeed,
        damage:    w.damage,
        r:         w.bulletSize,
        color:     w.bulletColor,
        shape:     w.bulletShape || 'diamond',
        bounces:   w.bounces,
        explosive: w.explosive,
        explosionRadius: w.explosionRadius,
        piercing:  w.piercing,
        lifetime:  w.bulletLifetime || BULLET_LIFETIME,
        created:   now,
      });
    }
  }

  // ── Collision detection ───────────────────────────────────────────────────

  _checkCollisions(now) {
    for (const [bid, b] of this.bullets) {
      for (const p of this.players.values()) {
        if (!p.alive || p.id === b.owner) continue;
        const dist = Math.hypot(p.x - b.x, p.y - b.y);
        if (dist < PLAYER_RADIUS + b.r) {
          this._hitPlayer(p, b, now);
          if (!b.piercing) {
            if (b.explosive) this._explode(b, now);
            this.bullets.delete(bid);
            break;
          }
        }
      }
    }
  }

  _hitPlayer(player, bullet, now) {
    player.hp -= bullet.damage;
    if (player.hp <= 0) {
      player.hp = 0;
      this._killPlayer(player, bullet.owner, now);
    }
  }

  _killPlayer(player, killerId, now) {
    player.alive  = false;
    player.deaths += 1;

    const killer = this.players.get(killerId);
    if (killer) {
      killer.kills += 1;
      this.scores[killerId] = (this.scores[killerId] || 0) + 1;

      // Killer gets a new weapon on kill
      killer.weapon = getRandomWeapon(killer.weapon.id);
    }

    this.totalKills++;

    // Rotate map every MAP_CHANGE_KILLS kills
    if (this.totalKills % MAP_CHANGE_KILLS === 0) {
      this._changeMap();
    }

    this.io.to(this.roomId).emit('playerKilled', {
      killed:   player.id,
      killedName: player.name,
      killer:   killerId,
      killerName: killer ? killer.name : 'Unknown',
      weapon:   killer ? killer.weapon : null,
      scores:   this._getScoreboard(),
    });

    // Respawn after 3 seconds
    setTimeout(() => this._respawn(player), 3000);
  }

  _respawn(player) {
    if (!this.players.has(player.id)) return;
    const spawn = this._getSpawn();
    player.x     = spawn.x;
    player.y     = spawn.y;
    player.hp    = player.maxHp;
    player.alive = true;
    player.vx    = 0;
    player.vy    = 0;
    player.weapon = getRandomWeapon();

    this.io.to(this.roomId).emit('playerRespawned', {
      id: player.id,
      weapon: player.weapon,
    });
  }

  // ── Explosion ─────────────────────────────────────────────────────────────

  _explode(bullet, now) {
    this.io.to(this.roomId).emit('explosion', {
      x: bullet.x,
      y: bullet.y,
      r: bullet.explosionRadius,
    });
    for (const p of this.players.values()) {
      if (!p.alive || p.id === bullet.owner) continue;
      const dist = Math.hypot(p.x - bullet.x, p.y - bullet.y);
      if (dist < bullet.explosionRadius + PLAYER_RADIUS) {
        const falloff = 1 - dist / (bullet.explosionRadius + PLAYER_RADIUS);
        this._hitPlayer(p, { ...bullet, damage: Math.round(bullet.damage * falloff) }, now);
      }
    }
  }

  // ── Map handling ──────────────────────────────────────────────────────────

  _changeMap() {
    this.map = getRandomMap(this.map.id);
    this.bullets.clear();

    // Teleport all players to new spawns
    for (const p of this.players.values()) {
      const spawn = this._getSpawn();
      p.x = spawn.x;
      p.y = spawn.y;
      p.hp = p.maxHp;
      p.alive = true;
    }

    this.io.to(this.roomId).emit('mapChange', { map: this._serializeMap() });
  }

  // ── Wall helpers ──────────────────────────────────────────────────────────

  _collidesWithWalls(cx, cy, radius) {
    for (const wall of this.map.walls) {
      const nearX = Math.max(wall.x, Math.min(wall.x + wall.w, cx));
      const nearY = Math.max(wall.y, Math.min(wall.y + wall.h, cy));
      const dist  = Math.hypot(cx - nearX, cy - nearY);
      if (dist < radius) return wall;
    }
    return null;
  }

  _bounceOff(bullet, wall) {
    // Simple AABB bounce: reflect the velocity component perpendicular to the closest edge
    const cx = wall.x + wall.w / 2;
    const cy = wall.y + wall.h / 2;
    const dx = bullet.x - cx;
    const dy = bullet.y - cy;

    if (Math.abs(dx / wall.w) > Math.abs(dy / wall.h)) {
      bullet.vx = -bullet.vx;
      bullet.x += bullet.vx * 0.02;
    } else {
      bullet.vy = -bullet.vy;
      bullet.y += bullet.vy * 0.02;
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  _getSpawn() {
    const pts = this.map.spawnPoints;
    return pts[Math.floor(Math.random() * pts.length)];
  }

  _getScoreboard() {
    return Array.from(this.players.values()).map(p => ({
      id:     p.id,
      name:   p.name,
      kills:  p.kills,
      deaths: p.deaths,
    })).sort((a, b) => b.kills - a.kills);
  }

  _serializeMap() {
    return {
      id:         this.map.id,
      name:       this.map.name,
      background: this.map.background,
      wallColor:  this.map.wallColor,
      width:      this.map.width,
      height:     this.map.height,
      walls:      this.map.walls,
      spawnPoints: this.map.spawnPoints,
    };
  }

  // ── Broadcast ─────────────────────────────────────────────────────────────

  _broadcast() {
    const state = {
      players: Array.from(this.players.values()).map(p => ({
        id:     p.id,
        name:   p.name,
        x:      p.x,
        y:      p.y,
        angle:  p.angle,
        hp:     p.hp,
        maxHp:  p.maxHp,
        alive:  p.alive,
        kills:  p.kills,
        deaths: p.deaths,
        weapon: {
          name:        p.weapon.name,
          color:       p.weapon.color,
          bulletColor: p.weapon.bulletColor,
          description: p.weapon.description,
        },
      })),
      bullets: Array.from(this.bullets.values()).map(b => ({
        id:      b.id,
        x:       b.x,
        y:       b.y,
        r:       b.r,
        color:   b.color,
        shape:   b.shape,
        angle:   Math.atan2(b.vy, b.vx),
        created: b.created,
      })),
    };
    this.io.to(this.roomId).emit('gameState', state);
  }

  getInitData(socketId) {
    return {
      map:       this._serializeMap(),
      player:    this.players.get(socketId),
      scoreboard: this._getScoreboard(),
    };
  }
}

module.exports = { GameRoom, PLAYER_RADIUS };
