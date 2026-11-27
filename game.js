// Pure Wizard game logic. No networking here — server.js wraps this.
// Actions mutate `state` and return an error string on failure, or null on success.

const SUITS = ['hearts', 'diamonds', 'clubs', 'spades'];

function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) {
      deck.push({ id: `${suit[0]}${rank}`, type: 'normal', suit, rank });
    }
  }
  for (let i = 1; i <= 4; i++) {
    deck.push({ id: `W${i}`, type: 'wizard' });
    deck.push({ id: `J${i}`, type: 'jester' });
  }
  return deck;
}

function shuffle(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function totalRounds(numPlayers) {
  return 60 / numPlayers;
}

const BIDDING_MODES = ['open', 'blind', 'doubleBlind'];
const DEFAULT_SETTINGS = { trumpBreaking: true, screwTheDealer: true, bidding: 'open' };

// Validate settings. Screw-the-dealer only makes sense with open (sequential) bidding.
function normalizeSettings(settings = {}) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const out = {
    trumpBreaking: !!s.trumpBreaking,
    screwTheDealer: !!s.screwTheDealer,
    bidding: BIDDING_MODES.includes(s.bidding) ? s.bidding : 'open',
  };
  if (out.bidding !== 'open') out.screwTheDealer = false;
  return out;
}

function createGame(playerIds, settings = {}, rng = Math.random) {
  const n = playerIds.length;
  if (n < 3 || n > 6) throw new Error('Wizard needs 3–6 players');
  const state = {
    players: [...playerIds],
    settings: normalizeSettings(settings),
    totalRounds: totalRounds(n),
    round: 0,
    scores: Object.fromEntries(playerIds.map((p) => [p, 0])),
    history: [],
  };
  startRound(state, rng);
  return state;
}

function startRound(state, rng = Math.random) {
  const n = state.players.length;
  state.round += 1;
  state.dealer = (state.round - 1) % n;
  const deck = shuffle(createDeck(), rng);
  state.hands = {};
  for (const pid of state.players) state.hands[pid] = deck.splice(0, state.round);

  state.trumpCard = deck.length ? deck.shift() : null;
  state.trumpSuit = state.trumpCard && state.trumpCard.type === 'normal' ? state.trumpCard.suit : null;
  state.trumpBroken = false;

  state.bids = {};
  state.tricksWon = Object.fromEntries(state.players.map((p) => [p, 0]));
  state.trick = [];
  state.lastTrick = null;
  state.leader = (state.dealer + 1) % n;

  if (state.trumpCard && state.trumpCard.type === 'wizard') {
    state.phase = 'chooseTrump';
    state.turn = state.dealer;
  } else {
    state.phase = 'bidding';
    state.turn = state.leader;
  }
}

function currentPlayer(state) {
  return state.players[state.turn];
}

function chooseTrump(state, pid, suit) {
  if (state.phase !== 'chooseTrump') return 'Not choosing trump now';
  if (pid !== state.players[state.dealer]) return 'Only the dealer chooses trump';
  if (!SUITS.includes(suit)) return 'Invalid suit';
  state.trumpSuit = suit;
  state.phase = 'bidding';
  state.turn = state.leader;
  return null;
}

// The bid the dealer may not make under "screw the dealer", or null.
function forbiddenBid(state, pid) {
  if (!state.settings.screwTheDealer) return null;
  if (pid !== state.players[state.dealer]) return null;
  const others = Object.values(state.bids).reduce((a, b) => a + b, 0);
  const f = state.round - others;
  return f >= 0 ? f : null;
}

const isBlind = (state) => state.settings.bidding !== 'open';

function placeBid(state, pid, bid) {
  if (state.phase !== 'bidding') return 'Not bidding now';
  if (!state.players.includes(pid)) return 'You are not in this game';
  if (isBlind(state)) {
    // Blind bidding: everyone bids at once, in any order; bids are final.
    if (pid in state.bids) return 'You already bid';
  } else if (currentPlayer(state) !== pid) {
    return 'Not your turn';
  }
  if (!Number.isInteger(bid) || bid < 0 || bid > state.round) return 'Invalid bid';
  if (forbiddenBid(state, pid) === bid) return `Dealer can't bid ${bid} (bids can't total ${state.round})`;
  state.bids[pid] = bid;
  if (Object.keys(state.bids).length === state.players.length) {
    state.phase = 'playing';
    state.turn = state.leader;
  } else if (!isBlind(state)) {
    state.turn = (state.turn + 1) % state.players.length;
  }
  return null;
}

// Whether `pid` still needs to bid right now.
function needsToBid(state, pid) {
  if (state.phase !== 'bidding') return false;
  return isBlind(state) ? !(pid in state.bids) : currentPlayer(state) === pid;
}

// The bids `pid` is allowed to see. Blind: hidden until everyone has bid.
// Double-blind: hidden until the round is over (they appear in history).
function visibleBids(state, pid) {
  const mode = state.settings.bidding;
  const hidden =
    (mode === 'blind' && state.phase === 'bidding') ||
    (mode === 'doubleBlind' && (state.phase === 'bidding' || state.phase === 'playing'));
  if (!hidden) return state.bids;
  return pid in state.bids ? { [pid]: state.bids[pid] } : {};
}

// Suit that must be followed, or null if none (nothing led yet, only jesters, or a wizard came first).
function ledSuit(trick) {
  for (const { card } of trick) {
    if (card.type === 'wizard') return null;
    if (card.type === 'normal') return card.suit;
  }
  return null;
}

// True while the trick has no "real" lead yet: empty, or only Jesters so far.
// The first regular card after that is treated as the lead for trump breaking.
function noLeadYet(trick) {
  return trick.every((p) => p.card.type === 'jester');
}

function legalCards(hand, trick, { trumpSuit = null, trumpBroken = false, trumpBreaking = false } = {}) {
  const isTrump = (c) => c.type === 'normal' && c.suit === trumpSuit;
  if (noLeadYet(trick)) {
    if (trumpBreaking && trumpSuit && !trumpBroken) {
      const hasNonTrumpNormal = hand.some((c) => c.type === 'normal' && !isTrump(c));
      if (hasNonTrumpNormal) return hand.filter((c) => !isTrump(c));
    }
    return hand;
  }
  const led = ledSuit(trick);
  if (led && hand.some((c) => c.type === 'normal' && c.suit === led)) {
    return hand.filter((c) => c.type !== 'normal' || c.suit === led);
  }
  return hand;
}

function legalCardsFor(state, pid) {
  return legalCards(state.hands[pid], state.trick, {
    trumpSuit: state.trumpSuit,
    trumpBroken: state.trumpBroken,
    trumpBreaking: state.settings.trumpBreaking,
  });
}

// Returns the pid that wins the trick.
function trickWinner(trick, trumpSuit) {
  const wizard = trick.find((p) => p.card.type === 'wizard');
  if (wizard) return wizard.pid;
  if (trick.every((p) => p.card.type === 'jester')) return trick[0].pid;
  const led = ledSuit(trick);
  let best = null;
  let bestScore = -1;
  for (const p of trick) {
    const c = p.card;
    if (c.type !== 'normal') continue;
    const score = c.suit === trumpSuit ? 100 + c.rank : c.suit === led ? c.rank : 0;
    if (score > bestScore) {
      best = p.pid;
      bestScore = score;
    }
  }
  return best;
}

function scoreFor(bid, tricks) {
  return bid === tricks ? 20 + 10 * tricks : -10 * Math.abs(bid - tricks);
}

function scoreRound(state) {
  const deltas = {};
  for (const pid of state.players) {
    deltas[pid] = scoreFor(state.bids[pid], state.tricksWon[pid]);
    state.scores[pid] += deltas[pid];
  }
  state.history.push({
    round: state.round,
    bids: { ...state.bids },
    tricks: { ...state.tricksWon },
    deltas,
  });
}

function playCard(state, pid, cardId) {
  if (state.phase !== 'playing') return 'Not playing now';
  if (currentPlayer(state) !== pid) return 'Not your turn';
  const hand = state.hands[pid];
  const card = hand.find((c) => c.id === cardId);
  if (!card) return "You don't have that card";
  if (!legalCardsFor(state, pid).includes(card)) {
    return noLeadYet(state.trick) ? "Trump hasn't been broken yet" : 'You must follow suit';
  }

  hand.splice(hand.indexOf(card), 1);
  state.trick.push({ pid, card });
  // Trump can only be legally played when it breaks trump (discard, forced lead) or is already broken.
  if (state.trumpSuit && card.type === 'normal' && card.suit === state.trumpSuit) state.trumpBroken = true;

  const n = state.players.length;
  if (state.trick.length < n) {
    state.turn = (state.turn + 1) % n;
    return null;
  }

  const winner = trickWinner(state.trick, state.trumpSuit);
  state.tricksWon[winner] += 1;
  state.lastTrick = { plays: state.trick, winner };
  state.trick = [];
  state.leader = state.turn = state.players.indexOf(winner);

  if (state.players.every((p) => state.hands[p].length === 0)) {
    scoreRound(state);
    state.phase = state.round === state.totalRounds ? 'gameOver' : 'roundEnd';
  }
  return null;
}

function nextRound(state, rng = Math.random) {
  if (state.phase !== 'roundEnd') return 'Round not over';
  startRound(state, rng);
  return null;
}

module.exports = {
  SUITS,
  BIDDING_MODES,
  DEFAULT_SETTINGS,
  normalizeSettings,
  needsToBid,
  visibleBids,
  noLeadYet,
  createDeck,
  shuffle,
  totalRounds,
  createGame,
  startRound,
  chooseTrump,
  forbiddenBid,
  placeBid,
  ledSuit,
  legalCards,
  legalCardsFor,
  trickWinner,
  scoreFor,
  scoreRound,
  playCard,
  nextRound,
};
