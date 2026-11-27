const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const game = require('./game');
const loveLetter = require('./loveletter');

const GAMES = {
  wizard: { min: 3, max: 6 },
  loveletter: { min: loveLetter.MIN_PLAYERS, max: loveLetter.MAX_PLAYERS },
};

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
const io = new Server(server);

const ROOM_TTL_MS = 10 * 60 * 1000;
const rooms = new Map(); // code -> { code, gameType, players:[{id,name,socketId,connected}], hostId, settings, state, cleanupTimer }

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

const cleanName = (name) => String(name || '').trim().slice(0, 20) || 'Player';
const cleanId = (id) => String(id || '').slice(0, 64);

const sortKey = (c) => {
  if (c.type === 'wizard') return 0;
  if (c.type === 'jester') return 1000;
  return 100 * (game.SUITS.indexOf(c.suit) + 1) + (20 - c.rank);
};

function viewFor(room, pid) {
  const s = room.state;
  const view = {
    code: room.code,
    gameType: room.gameType,
    you: pid,
    hostId: room.hostId,
    settings: room.settings,
    players: room.players.map(({ id, name, connected }) => ({ id, name, connected })),
    game: null,
  };
  if (!s) return view;
  if (room.gameType === 'loveletter') {
    view.game = loveLetter.viewFor(s, pid);
    return view;
  }
  const hand = (s.hands[pid] || []).slice().sort((a, b) => sortKey(a) - sortKey(b));
  const yourTurn = s.players[s.turn] === pid;
  const needBid = game.needsToBid(s, pid);
  view.game = {
    phase: s.phase,
    round: s.round,
    totalRounds: s.totalRounds,
    order: s.players,
    dealer: s.dealer,
    turn: s.turn,
    trumpCard: s.trumpCard,
    trumpSuit: s.trumpSuit,
    trumpBroken: s.trumpBroken,
    settings: s.settings, // the rules this game is actually using
    bids: game.visibleBids(s, pid),
    hasBid: Object.keys(s.bids),
    needBid,
    tricksWon: s.tricksWon,
    scores: s.scores,
    trick: s.trick,
    lastTrick: s.lastTrick,
    history: s.history,
    handCounts: Object.fromEntries(s.players.map((p) => [p, s.hands[p].length])),
    hand,
    legal: yourTurn && s.phase === 'playing' ? game.legalCardsFor(s, pid).map((c) => c.id) : [],
    forbiddenBid: needBid ? game.forbiddenBid(s, pid) : null,
  };
  return view;
}

function broadcast(room) {
  for (const p of room.players) {
    if (p.connected) io.to(p.socketId).emit('state', viewFor(room, p.id));
  }
}

function scheduleCleanup(room) {
  clearTimeout(room.cleanupTimer);
  if (room.players.some((p) => p.connected)) return;
  room.cleanupTimer = setTimeout(() => rooms.delete(room.code), ROOM_TTL_MS);
}

function ensureHost(room) {
  const host = room.players.find((p) => p.id === room.hostId);
  if (host && host.connected) return;
  const next = room.players.find((p) => p.connected);
  if (next) room.hostId = next.id;
}

io.on('connection', (socket) => {
  let room = null;
  let pid = null;

  const fail = (msg) => socket.emit('errorMsg', msg);

  function enter(r, name, playerId) {
    const existing = r.players.find((p) => p.id === playerId);
    if (existing) {
      existing.socketId = socket.id;
      existing.connected = true;
      if (!r.state) existing.name = name; // names are fixed once a game starts
    } else {
      if (r.state) return fail('That game has already started');
      const max = GAMES[r.gameType].max;
      if (r.players.length >= max) return fail(`Room is full (${max} players max)`);
      r.players.push({ id: playerId, name, socketId: socket.id, connected: true });
    }
    room = r;
    pid = playerId;
    clearTimeout(r.cleanupTimer);
    ensureHost(r);
    broadcast(r);
  }

  function leave() {
    if (!room) return;
    const r = room;
    const me = r.players.find((p) => p.id === pid);
    if (me && me.socketId === socket.id) {
      if (r.state) me.connected = false;
      else r.players.splice(r.players.indexOf(me), 1); // in the lobby, just drop the seat
    }
    room = null;
    pid = null;
    ensureHost(r);
    scheduleCleanup(r);
    broadcast(r);
  }

  socket.on('createRoom', ({ name, playerId, gameType } = {}) => {
    if (!playerId) return fail('Missing player id');
    leave();
    const r = {
      code: newCode(),
      gameType: gameType in GAMES ? gameType : 'wizard',
      players: [],
      hostId: cleanId(playerId),
      settings: game.normalizeSettings(),
      state: null,
      cleanupTimer: null,
    };
    rooms.set(r.code, r);
    enter(r, cleanName(name), cleanId(playerId));
  });

  socket.on('joinRoom', ({ code, name, playerId } = {}) => {
    if (!playerId) return fail('Missing player id');
    const r = rooms.get(String(code || '').toUpperCase().trim());
    if (!r) return socket.emit('noRoom', 'Room not found');
    if (room !== r) leave();
    enter(r, cleanName(name), cleanId(playerId));
  });

  socket.on('leaveRoom', leave);
  socket.on('disconnect', leave);

  // Helper: run a game action for the current player and broadcast on success.
  const act = (type, fn) => (...args) => {
    if (!room || !room.state || room.gameType !== type) return fail('No game in progress');
    const err = fn(...args);
    if (err) return fail(err);
    broadcast(room);
  };

  socket.on('updateSettings', (settings = {}) => {
    if (!room || room.hostId !== pid) return fail('Only the host can change settings');
    if (room.state) return fail('Game already started');
    if (room.gameType !== 'wizard') return fail('This game has no settings');
    room.settings = game.normalizeSettings(settings);
    broadcast(room);
  });

  socket.on('startGame', () => {
    if (!room || room.hostId !== pid) return fail('Only the host can start');
    if (room.state) return fail('Game already started');
    const { min, max } = GAMES[room.gameType];
    if (room.players.length < min || room.players.length > max) return fail(`Need ${min}–${max} players`);
    const ids = room.players.map((p) => p.id);
    room.state = room.gameType === 'loveletter' ? loveLetter.createGame(ids) : game.createGame(ids, room.settings);
    broadcast(room);
  });

  socket.on('chooseTrump', act('wizard', ({ suit } = {}) => game.chooseTrump(room.state, pid, suit)));
  socket.on('bid', act('wizard', ({ n } = {}) => game.placeBid(room.state, pid, Number(n))));
  socket.on('playCard', act('wizard', ({ cardId } = {}) => game.playCard(room.state, pid, cardId)));
  socket.on('nextRound', act('wizard', () => game.nextRound(room.state)));

  socket.on('llPlay', act('loveletter', ({ cardId, target, guess } = {}) =>
    loveLetter.playCard(room.state, pid, String(cardId), { target: target == null ? null : String(target), guess })));
  socket.on('llNextRound', act('loveletter', () => loveLetter.nextRound(room.state)));

  socket.on('backToLobby', () => {
    if (!room || room.hostId !== pid) return fail('Only the host can do that');
    if (!room.state || room.state.phase !== 'gameOver') return fail('Game is not over');
    room.state = null;
    room.players = room.players.filter((p) => p.connected);
    broadcast(room);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Card game server listening on http://localhost:${PORT}`));
