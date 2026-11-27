// Pure Love Letter game logic (classic 16-card edition, 2–4 players). No networking here.
// Actions mutate `state` and return an error string on failure, or null on success.
// Log text refers to players as `@[pid]`; the client swaps in names.

const CARD_TYPES = [
  { value: 1, name: 'Guard', count: 5 },
  { value: 2, name: 'Priest', count: 2 },
  { value: 3, name: 'Baron', count: 2 },
  { value: 4, name: 'Handmaid', count: 2 },
  { value: 5, name: 'Prince', count: 2 },
  { value: 6, name: 'King', count: 1 },
  { value: 7, name: 'Countess', count: 1 },
  { value: 8, name: 'Princess', count: 1 },
];
const NAME = Object.fromEntries(CARD_TYPES.map((c) => [c.value, c.name]));
const TOKENS_TO_WIN = { 2: 7, 3: 5, 4: 4 };
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;

// Cards that make you choose a player. Prince may also target yourself.
const TARGETED = new Set([1, 2, 3, 5, 6]);

const P = (pid) => `@[${pid}]`;
const cardName = (c) => `${NAME[c.value]} (${c.value})`;

function createDeck() {
  const deck = [];
  for (const { value, name, count } of CARD_TYPES) {
    for (let i = 1; i <= count; i++) deck.push({ id: `${name.toLowerCase()}${i}`, value });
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

function createGame(playerIds, rng = Math.random) {
  const n = playerIds.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new Error('Love Letter needs 2–4 players');
  const state = {
    players: [...playerIds],
    tokens: Object.fromEntries(playerIds.map((p) => [p, 0])),
    tokensToWin: TOKENS_TO_WIN[n],
    round: 0,
    starter: Math.floor(rng() * n),
    history: [],
  };
  startRound(state, rng);
  return state;
}

function startRound(state, rng = Math.random) {
  state.round += 1;
  const deck = shuffle(createDeck(), rng);
  state.setAside = deck.pop(); // one card removed face down
  state.faceUp = state.players.length === 2 ? deck.splice(-3) : []; // 2 players: 3 more removed face up
  state.hands = {};
  state.discards = {};
  state.eliminated = {};
  state.protected = {};
  for (const pid of state.players) {
    state.hands[pid] = [deck.pop()];
    state.discards[pid] = [];
    state.eliminated[pid] = false;
    state.protected[pid] = false;
  }
  state.deck = deck;
  state.phase = 'playing';
  state.result = null;
  state.turnNo = 0;
  state.log = [{ text: `Round ${state.round} begins. ${P(state.players[state.starter])} goes first.` }];
  state.turn = state.starter;
  beginTurn(state);
}

// Start of a turn: Handmaid protection ends and the player draws.
function beginTurn(state) {
  const pid = state.players[state.turn];
  state.turnNo += 1;
  state.protected[pid] = false;
  state.hands[pid].push(state.deck.pop());
}

const alivePlayers = (state) => state.players.filter((p) => !state.eliminated[p]);
const currentPlayer = (state) => state.players[state.turn];

function log(state, text, secret) {
  state.log.push(secret ? { text, secret } : { text });
}

function mustPlayCountess(hand) {
  return hand.some((c) => c.value === 7) && hand.some((c) => c.value === 5 || c.value === 6);
}

// Players `pid` may choose with a card of `value`. Empty = the card has no effect.
function validTargets(state, pid, value) {
  if (!TARGETED.has(value)) return [];
  return state.players.filter(
    (p) => !state.eliminated[p] && !state.protected[p] && (p !== pid || value === 5),
  );
}

function eliminate(state, pid) {
  state.eliminated[pid] = true;
  const hand = state.hands[pid];
  state.hands[pid] = [];
  state.discards[pid].push(...hand);
  log(state, hand.length
    ? `${P(pid)} is out of the round, revealing the ${hand.map(cardName).join(', ')}.`
    : `${P(pid)} is out of the round.`);
}

function drawReplacement(state, pid) {
  if (state.deck.length) {
    state.hands[pid].push(state.deck.pop());
  } else {
    state.hands[pid].push(state.setAside);
    state.setAside = null;
    log(state, `The deck is empty, so ${P(pid)} takes the set-aside card.`);
  }
}

function resolve(state, pid, card, target, guess) {
  const who = P(pid);
  const name = NAME[card.value];
  if (TARGETED.has(card.value) && !target) {
    log(state, `${who} played the ${name}, but every other player is protected — no effect.`);
    return;
  }
  const tgt = target && P(target);
  switch (card.value) {
    case 1: {
      const hit = state.hands[target][0].value === guess;
      log(state, `${who} played the Guard on ${tgt} and guessed ${NAME[guess]} — ${hit ? 'correct!' : 'wrong.'}`);
      if (hit) eliminate(state, target);
      break;
    }
    case 2: {
      const seen = state.hands[target][0];
      log(state, `${who} played the Priest and looked at ${tgt}'s hand.`, {
        [pid]: `You played the Priest: ${tgt} is holding the ${cardName(seen)}.`,
        [target]: `${who} played the Priest and saw your ${cardName(state.hands[target][0])}.`,
      });
      break;
    }
    case 3: {
      const mine = state.hands[pid][0];
      const theirs = state.hands[target][0];
      const detail = `Baron: you have the ${cardName(mine)}, ${tgt} has the ${cardName(theirs)}.`;
      const detailT = `Baron: you have the ${cardName(theirs)}, ${who} has the ${cardName(mine)}.`;
      if (mine.value === theirs.value) {
        log(state, `${who} played the Baron against ${tgt}. It's a tie — nothing happens.`, { [pid]: detail, [target]: detailT });
      } else {
        const loser = mine.value < theirs.value ? pid : target;
        log(state, `${who} played the Baron against ${tgt}. ${P(loser)} has the lower card.`, { [pid]: detail, [target]: detailT });
        eliminate(state, loser);
      }
      break;
    }
    case 4:
      state.protected[pid] = true;
      log(state, `${who} played the Handmaid and is protected until their next turn.`);
      break;
    case 5: {
      const dropped = state.hands[target].pop();
      state.discards[target].push(dropped);
      const whom = target === pid ? 'themself' : tgt;
      log(state, `${who} played the Prince on ${whom}. ${tgt} discarded the ${cardName(dropped)}.`);
      if (dropped.value === 8) {
        state.eliminated[target] = true;
        log(state, `${tgt} discarded the Princess and is out of the round!`);
      } else {
        drawReplacement(state, target);
      }
      break;
    }
    case 6: {
      const mine = state.hands[pid];
      const theirs = state.hands[target];
      state.hands[pid] = theirs;
      state.hands[target] = mine;
      log(state, `${who} played the King and traded hands with ${tgt}.`, {
        [pid]: `You played the King: you gave ${tgt} the ${cardName(mine[0])} and got the ${cardName(theirs[0])}.`,
        [target]: `${who} played the King: you gave away the ${cardName(theirs[0])} and got the ${cardName(mine[0])}.`,
      });
      break;
    }
    case 7:
      log(state, `${who} played the Countess.`);
      break;
    case 8:
      log(state, `${who} discarded the Princess!`);
      eliminate(state, pid);
      break;
    default:
      break;
  }
}

function playCard(state, pid, cardId, { target = null, guess = null } = {}) {
  if (state.phase !== 'playing') return 'Not playing now';
  if (currentPlayer(state) !== pid) return 'Not your turn';
  const hand = state.hands[pid];
  const card = hand.find((c) => c.id === cardId);
  if (!card) return "You don't have that card";
  if (card.value !== 7 && mustPlayCountess(hand)) return 'You must play the Countess while holding the King or Prince';

  const targets = validTargets(state, pid, card.value);
  if (targets.length) {
    if (!targets.includes(target)) return 'Choose a valid player';
  } else {
    target = null;
  }
  if (card.value === 1 && target) {
    guess = Number(guess);
    if (!Number.isInteger(guess) || guess < 2 || guess > 8) return 'Name a card other than the Guard';
  }

  hand.splice(hand.indexOf(card), 1);
  state.discards[pid].push(card);
  resolve(state, pid, card, target, guess);
  endTurn(state);
  return null;
}

function endTurn(state) {
  if (alivePlayers(state).length <= 1 || state.deck.length === 0) {
    endRound(state);
    return;
  }
  const n = state.players.length;
  do state.turn = (state.turn + 1) % n; while (state.eliminated[state.players[state.turn]]);
  beginTurn(state);
}

const discardTotal = (state, pid) => state.discards[pid].reduce((a, c) => a + c.value, 0);

// Who wins the round. Last one standing, else highest hand; ties go to the highest discard total.
// If still tied, every tied player wins.
function roundWinners(state) {
  const alive = alivePlayers(state);
  if (alive.length === 1) return { winners: alive, reason: 'last' };
  const best = Math.max(...alive.map((p) => state.hands[p][0].value));
  let winners = alive.filter((p) => state.hands[p][0].value === best);
  if (winners.length === 1) return { winners, reason: 'highest' };
  const bestTotal = Math.max(...winners.map((p) => discardTotal(state, p)));
  winners = winners.filter((p) => discardTotal(state, p) === bestTotal);
  return { winners, reason: 'tiebreak' };
}

function endRound(state) {
  const { winners, reason } = roundWinners(state);
  const hands = Object.fromEntries(alivePlayers(state).map((p) => [p, state.hands[p][0]]));
  const discardTotals = Object.fromEntries(state.players.map((p) => [p, discardTotal(state, p)]));
  for (const w of winners) state.tokens[w] += 1;
  state.result = { winners, reason, hands, discardTotals, setAside: state.setAside };
  state.history.push({ round: state.round, winners: [...winners] });
  const names = winners.map(P).join(' and ');
  const why = reason === 'last' ? 'as the last player standing'
    : reason === 'highest' ? 'with the highest card' : 'on the discard tiebreak';
  log(state, `${names} win${winners.length > 1 ? '' : 's'} the round ${why} and earn${winners.length > 1 ? '' : 's'} a token of affection.`);
  state.starter = state.players.indexOf(winners[0]);
  state.phase = state.players.some((p) => state.tokens[p] >= state.tokensToWin) ? 'gameOver' : 'roundEnd';
}

function nextRound(state, rng = Math.random) {
  if (state.phase !== 'roundEnd') return 'Round not over';
  startRound(state, rng);
  return null;
}

// What `pid` is allowed to see.
function viewFor(state, pid) {
  const myTurn = state.phase === 'playing' && currentPlayer(state) === pid;
  const hand = state.hands[pid] || [];
  return {
    phase: state.phase,
    round: state.round,
    order: state.players,
    turn: state.turn,
    turnNo: state.turnNo,
    tokens: state.tokens,
    tokensToWin: state.tokensToWin,
    deckCount: state.deck.length,
    hasSetAside: !!state.setAside,
    faceUp: state.faceUp,
    discards: state.discards,
    eliminated: state.eliminated,
    protected: state.protected,
    handCounts: Object.fromEntries(state.players.map((p) => [p, state.hands[p].length])),
    hand,
    mustCountess: myTurn && mustPlayCountess(hand),
    targets: myTurn ? Object.fromEntries(hand.map((c) => [c.id, validTargets(state, pid, c.value)])) : {},
    log: state.log.map((e) => (e.secret && e.secret[pid] ? { text: e.secret[pid], private: true } : { text: e.text })),
    result: state.result,
    history: state.history,
  };
}

module.exports = {
  CARD_TYPES,
  NAME,
  TOKENS_TO_WIN,
  MIN_PLAYERS,
  MAX_PLAYERS,
  createDeck,
  createGame,
  startRound,
  mustPlayCountess,
  validTargets,
  playCard,
  roundWinners,
  nextRound,
  viewFor,
};
