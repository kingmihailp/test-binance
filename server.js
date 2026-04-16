'use strict';

const express = require('express');
const http    = require('http');
const { Server } = require('socket.io');
const path    = require('path');
const { GameRoom } = require('./src/gameLogic');

const PORT = process.env.PORT || 3000;

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

app.use(express.static(path.join(__dirname, 'public')));

// Single game room shared by all players (can be extended to multiple rooms)
const mainRoom = new GameRoom(io, 'main');

io.on('connection', (socket) => {
  console.log(`[+] Player connected: ${socket.id}`);
  socket.join('main');

  // ── Join game ──────────────────────────────────────────────────────────────
  socket.on('joinGame', ({ name }) => {
    const player = mainRoom.addPlayer(socket, name);
    socket.emit('joined', mainRoom.getInitData(socket.id));
    io.to('main').emit('chat', {
      system: true,
      text: `${player.name} joined the game`,
    });
  });

  // ── Input ──────────────────────────────────────────────────────────────────
  socket.on('input', (input) => {
    mainRoom.handleInput(socket.id, input);
  });

  // ── Chat ───────────────────────────────────────────────────────────────────
  socket.on('chat', ({ text }) => {
    const player = mainRoom.players.get(socket.id);
    if (!player || !text || text.length > 200) return;
    const sanitized = text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    io.to('main').emit('chat', {
      system: false,
      name:   player.name,
      text:   sanitized,
    });
  });

  // ── Disconnect ─────────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    const player = mainRoom.players.get(socket.id);
    if (player) {
      io.to('main').emit('chat', {
        system: true,
        text: `${player.name} left the game`,
      });
    }
    mainRoom.removePlayer(socket.id);
    console.log(`[-] Player disconnected: ${socket.id}`);
  });
});

server.listen(PORT, () => {
  console.log(`Game server running at http://localhost:${PORT}`);
});
