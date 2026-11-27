/* global io */
const socket = io();
const app = document.getElementById('app');

const SUITS = ['hearts', 'diamonds', 'clubs', 'spades'];
const SUIT_SYMBOL = { hearts: '♥', diamonds: '♦', clubs: '♣', spades: '♠' };
const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

// ---------- storage (best effort) ----------
const makeStore = (getStorage) => ({
  get(k) { try { return getStorage().getItem(k); } catch { return null; } },
  set(k, v) { try { getStorage().setItem(k, v); } catch { /* ignore */ } },
});
const store = makeStore(() => localStorage);
// Player id is per tab (survives refresh, lets several tabs be different players).
const tabStore = makeStore(() => sessionStorage);
let playerId = tabStore.get('wizardPlayerId');
if (!playerId) {
  playerId = (crypto.randomUUID && crypto.randomUUID()) || String(Math.random()).slice(2) + Date.now();
  tabStore.set('wizardPlayerId', playerId);
}

let view = null; // latest state from server

// ---------- tiny DOM helper ----------
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'className') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 3000);
}

const hashCode = () => location.hash.replace('#', '').toUpperCase().trim();
const nameOf = (id) => (view.players.find((p) => p.id === id) || {}).name || '?';

// ---------- socket ----------
socket.on('connect', () => {
  const code = hashCode();
  const name = store.get('wizardName');
  if (code && name) socket.emit('joinRoom', { code, name, playerId });
  else render();
});
socket.on('state', (v) => {
  view = v;
  if (hashCode() !== v.code) history.replaceState(null, '', '#' + v.code);
  render();
});
socket.on('noRoom', (msg) => {
  view = null;
  history.replaceState(null, '', location.pathname);
  toast(msg);
  render();
});
socket.on('errorMsg', toast);
socket.on('disconnect', () => toast('Disconnected — reconnecting…'));

// ---------- cards ----------
function cardEl(card, opts = {}) {
  const cls = ['card'];
  let face;
  if (card.type === 'wizard') { cls.push('wizard'); face = [h('span', { className: 'big' }, '🧙'), h('span', { className: 'label' }, 'Wizard')]; }
  else if (card.type === 'jester') { cls.push('jester'); face = [h('span', { className: 'big' }, '🤡'), h('span', { className: 'label' }, 'Jester')]; }
  else {
    cls.push(card.suit === 'hearts' || card.suit === 'diamonds' ? 'red' : 'black');
    face = [h('span', { className: 'rank' }, RANK_LABEL[card.rank] || card.rank), h('span', { className: 'suit' }, SUIT_SYMBOL[card.suit])];
  }
  if (opts.small) cls.push('small');
  if (opts.playable) cls.push('playable');
  if (opts.dim) cls.push('dim');
  if (opts.highlight) cls.push('winner');
  return h(opts.onclick ? 'button' : 'div', { className: cls.join(' '), onclick: opts.onclick }, face);
}

function suitText(suit) {
  return h('span', { className: suit === 'hearts' || suit === 'diamonds' ? 'red-text' : '' }, `${SUIT_SYMBOL[suit]} ${suit}`);
}

// ---------- screens ----------
function render() {
  const love = !!view && view.gameType === 'loveletter';
  document.body.classList.toggle('love', love);
  document.title = !view ? 'Card Games Online' : love ? 'Love Letter Online' : 'Wizard Online';
  let screen;
  if (!view) screen = renderHome();
  else if (love) screen = view.game ? renderLoveGame() : renderLoveLobby(); // see loveletter.js
  else screen = view.game ? renderGame() : renderLobby();
  app.replaceChildren(screen);
}

function renderHome() {
  const nameInput = h('input', { placeholder: 'Your name', maxLength: 20, value: store.get('wizardName') || '' });
  const codeInput = h('input', { placeholder: 'Room code', maxLength: 4, value: hashCode(), className: 'code-input' });
  const getName = () => {
    const name = nameInput.value.trim();
    if (!name) { toast('Enter your name first'); nameInput.focus(); return null; }
    store.set('wizardName', name);
    return name;
  };
  const create = (gameType) => () => { const name = getName(); if (name) socket.emit('createRoom', { name, playerId, gameType }); };
  const pick = (cls, icon, title, desc, players, label, gameType) => h('div', { className: `game-pick ${cls}` },
    h('div', { className: 'pick-icon' }, icon),
    h('div', { className: 'pick-title' }, title),
    h('div', { className: 'pick-desc' }, desc),
    h('div', { className: 'pick-players' }, players),
    h('button', { className: 'primary', onclick: create(gameType) }, label),
  );
  return h('div', { className: 'panel home' },
    h('h1', {}, '🃏 Card Games'),
    h('p', { className: 'muted' }, 'Enter your name, then create a room and share the code with friends.'),
    nameInput,
    h('div', { className: 'game-picks' },
      pick('pick-wizard', '🧙', 'Wizard', 'The trick-taking game of bids and wizards.', '3–6 players', 'Create Wizard room', 'wizard'),
      pick('pick-love', '💌', 'Love Letter', 'Deliver your letter to the Princess — bluff, deduce, survive.', '2–4 players', 'Create Love Letter room', 'loveletter'),
    ),
    h('div', { className: 'or' }, 'or join a friend'),
    h('div', { className: 'row' },
      codeInput,
      h('button', { onclick: () => {
        const name = getName();
        const code = codeInput.value.trim().toUpperCase();
        if (!name) return;
        if (code.length !== 4) return toast('Room codes are 4 letters');
        socket.emit('joinRoom', { code, name, playerId });
      } }, 'Join'),
    ),
  );
}

function leaveButton() {
  return h('button', { className: 'link', onclick: () => {
    socket.emit('leaveRoom');
    view = null;
    history.replaceState(null, '', location.pathname);
    render();
  } }, 'Leave');
}

function renderLobby() {
  const isHost = view.hostId === view.you;
  const link = `${location.origin}${location.pathname}#${view.code}`;
  const blind = view.settings.bidding !== 'open';
  const option = (input, label, desc) => h('label', { className: `setting${input.disabled && isHost ? ' unavailable' : ''}` },
    input,
    h('span', {}, h('strong', {}, label), h('br'), h('small', { className: 'muted' }, desc)),
  );
  const setting = (key, label, desc, unavailable = false) => option(
    h('input', { type: 'checkbox', checked: view.settings[key], disabled: !isHost || unavailable, onchange: (e) => {
      socket.emit('updateSettings', { ...view.settings, [key]: e.target.checked });
    } }),
    label, desc,
  );
  const biddingOption = (mode, label, desc) => option(
    h('input', { type: 'radio', name: 'bidding', checked: view.settings.bidding === mode, disabled: !isHost, onchange: () => {
      // Server also forces screw-the-dealer off for blind modes.
      socket.emit('updateSettings', { ...view.settings, bidding: mode, screwTheDealer: mode === 'open' && view.settings.screwTheDealer });
    } }),
    label, desc,
  );
  const n = view.players.length;
  return h('div', { className: 'panel lobby' },
    h('div', { className: 'topbar' }, h('span', {}, 'Room'), leaveButton()),
    h('div', { className: 'room-code' }, view.code),
    h('button', { className: 'link', onclick: () => navigator.clipboard?.writeText(link).then(() => toast('Invite link copied')) }, 'Copy invite link'),
    h('h3', {}, `Players (${n}/6)`),
    h('ul', { className: 'players' }, view.players.map((p) =>
      h('li', {}, p.name, p.id === view.hostId ? ' 👑' : '', p.id === view.you ? h('span', { className: 'muted' }, ' (you)') : ''))),
    h('h3', {}, 'House rules'),
    setting('trumpBreaking', 'Trump must be broken', 'No leading trump (including the first regular card after Jesters) until someone has played trump on a non-trump trick, unless you only hold trump.'),
    setting('screwTheDealer', 'Screw the dealer',
      blind ? 'Not available with blind bidding.' : "The dealer's bid can't make total bids equal the number of cards dealt.", blind),
    h('h3', {}, 'Bidding'),
    biddingOption('open', 'Open', 'Bid in turn order, starting left of the dealer. Everyone sees each bid.'),
    biddingOption('blind', 'Blind', 'Everyone bids at the same time without seeing others. Bids are revealed once all are in.'),
    biddingOption('doubleBlind', 'Double-blind', 'Everyone bids secretly, and bids stay hidden until the round ends.'),
    isHost
      ? h('button', { className: 'primary', disabled: n < 3, onclick: () => socket.emit('startGame') }, n < 3 ? `Need ${3 - n} more player${3 - n > 1 ? 's' : ''}` : 'Start game')
      : h('p', { className: 'muted' }, 'Waiting for the host to start…'),
  );
}

function renderGame() {
  const g = view.game;
  const me = view.you;
  const turnPid = g.order[g.turn];
  const myTurn = turnPid === me;
  const blind = g.settings.bidding !== 'open';
  const hasBid = new Set(g.hasBid);
  // What to show in a seat's "Bid" slot: the bid, ✓ (bid but hidden), or – (not yet).
  const bidLabel = (pid) => (pid in g.bids ? g.bids[pid] : hasBid.has(pid) ? (g.phase === 'bidding' ? '✓' : '?') : '–');

  // Top bar
  const trumpInfo = g.trumpSuit
    ? h('span', {}, 'Trump: ', suitText(g.trumpSuit))
    : h('span', {}, g.phase === 'chooseTrump' ? 'Trump: choosing…' : 'No trump');
  const top = h('div', { className: 'topbar' },
    h('span', {}, `Room ${view.code} · Round ${g.round}/${g.totalRounds}`),
    leaveButton(),
  );

  // Scoreboard
  const board = h('div', { className: 'scoreboard' }, g.order.map((pid, i) => {
    const p = view.players.find((x) => x.id === pid) || {};
    const active = g.phase === 'bidding' && blind
      ? !hasBid.has(pid)
      : i === g.turn && ['chooseTrump', 'bidding', 'playing'].includes(g.phase);
    return h('div', { className: `seat${active ? ' active' : ''}${pid === me ? ' me' : ''}${p.connected === false ? ' offline' : ''}` },
      h('div', { className: 'seat-name' }, i === g.dealer ? '🎴 ' : '', p.name || '?', p.connected === false ? ' (offline)' : ''),
      h('div', { className: 'seat-stats' },
        `Bid ${bidLabel(pid)} · Won ${g.tricksWon[pid]} · 🂠${g.handCounts[pid]}`),
      h('div', { className: 'seat-score' }, g.scores[pid]),
    );
  }));

  // Center: trump card + trick
  const trumpBox = h('div', { className: 'trump-box' },
    h('div', { className: 'muted' }, 'Trump card'),
    g.trumpCard ? cardEl(g.trumpCard, { small: true }) : h('div', { className: 'card small empty' }, '—'),
    h('div', {}, trumpInfo),
    g.settings.trumpBreaking && g.trumpSuit
      ? h('div', { className: g.trumpBroken ? 'badge on' : 'badge' }, g.trumpBroken ? 'Trump broken' : 'Trump not broken')
      : null,
  );
  const showingLast = g.trick.length === 0 && g.lastTrick;
  const plays = showingLast ? g.lastTrick.plays : g.trick;
  const trickArea = h('div', { className: 'trick' },
    plays.length === 0 ? h('div', { className: 'muted' }, 'No cards played yet') : null,
    plays.map((p) => h('div', { className: 'play' },
      cardEl(p.card, { dim: showingLast && p.pid !== g.lastTrick.winner, highlight: showingLast && p.pid === g.lastTrick.winner }),
      h('div', { className: 'play-name' }, nameOf(p.pid)))),
    showingLast ? h('div', { className: 'trick-caption' }, `${nameOf(g.lastTrick.winner)} won the trick`) : null,
  );
  const center = h('div', { className: 'center' }, trumpBox, trickArea);

  // Prompt / controls
  const prompt = h('div', { className: 'prompt' });
  if (g.phase === 'chooseTrump') {
    if (myTurn) {
      prompt.append(h('div', {}, 'A Wizard was turned up — you choose trump:'),
        h('div', { className: 'row' }, SUITS.map((s) => h('button', { onclick: () => socket.emit('chooseTrump', { suit: s }) }, suitText(s)))));
    } else prompt.append(`Waiting for ${nameOf(turnPid)} (dealer) to choose trump…`);
  } else if (g.phase === 'bidding') {
    const modeNote = g.settings.bidding === 'blind' ? 'Blind bidding: bids are revealed once everyone has bid.'
      : g.settings.bidding === 'doubleBlind' ? 'Double-blind bidding: bids stay hidden until the round ends.' : null;
    if (g.needBid) {
      const bids = [];
      for (let n = 0; n <= g.round; n++) {
        bids.push(h('button', { className: 'bid', disabled: n === g.forbiddenBid, title: n === g.forbiddenBid ? 'Not allowed (screw the dealer)' : '', onclick: () => socket.emit('bid', { n }) }, n));
      }
      prompt.append(h('div', {}, 'How many tricks will you win?'), h('div', { className: 'row wrap' }, bids));
    } else if (blind) {
      const waiting = g.order.filter((p) => !hasBid.has(p)).map(nameOf);
      prompt.append(h('div', {}, `You bid ${g.bids[me]}. Waiting for ${waiting.join(', ')}…`));
    } else prompt.append(`Waiting for ${nameOf(turnPid)} to bid…`);
    if (modeNote) prompt.append(h('div', { className: 'muted' }, modeNote));
  } else if (g.phase === 'playing') {
    const totalBids = Object.values(g.bids).reduce((a, b) => a + b, 0);
    prompt.append(
      h('div', {}, myTurn ? h('strong', {}, 'Your turn — play a card') : `Waiting for ${nameOf(turnPid)} to play…`),
      h('div', { className: 'muted' }, g.settings.bidding === 'doubleBlind'
        ? `Your bid: ${g.bids[me]} · other bids are hidden until the round ends`
        : `Total bids: ${totalBids} of ${g.round} tricks`),
    );
  } else if (g.phase === 'roundEnd' || g.phase === 'gameOver') {
    const last = g.history[g.history.length - 1];
    prompt.append(
      h('div', {}, h('strong', {}, `Round ${last.round} results`)),
      h('table', { className: 'results' },
        h('tr', {}, h('th', {}, ''), h('th', {}, 'Bid'), h('th', {}, 'Won'), h('th', {}, 'Points'), h('th', {}, 'Total')),
        g.order.map((pid) => h('tr', {},
          h('td', {}, nameOf(pid)), h('td', {}, last.bids[pid]), h('td', {}, last.tricks[pid]),
          h('td', { className: last.deltas[pid] >= 0 ? 'pos' : 'neg' }, (last.deltas[pid] > 0 ? '+' : '') + last.deltas[pid]),
          h('td', {}, g.scores[pid])))),
    );
    if (g.phase === 'roundEnd') {
      prompt.append(h('button', { className: 'primary', onclick: () => socket.emit('nextRound') }, `Deal round ${g.round + 1}`));
    } else {
      const ranked = [...g.order].sort((a, b) => g.scores[b] - g.scores[a]);
      const best = g.scores[ranked[0]];
      const winners = ranked.filter((p) => g.scores[p] === best).map(nameOf);
      prompt.append(h('h2', {}, `🏆 ${winners.join(' & ')} win${winners.length > 1 ? '' : 's'} with ${best}!`));
      if (view.hostId === me) prompt.append(h('button', { className: 'primary', onclick: () => socket.emit('backToLobby') }, 'Back to lobby'));
    }
  }

  // Hand
  const legal = new Set(g.legal);
  const hand = h('div', { className: 'hand' },
    g.hand.length === 0 ? h('div', { className: 'muted' }, 'No cards in hand') : null,
    g.hand.map((c) => {
      const playable = legal.has(c.id);
      return cardEl(c, {
        playable,
        dim: myTurn && g.phase === 'playing' && !playable,
        onclick: playable ? () => socket.emit('playCard', { cardId: c.id }) : undefined,
      });
    }));

  // Score sheet
  const sheet = g.history.length ? h('details', { className: 'sheet' },
    h('summary', {}, 'Score sheet'),
    h('div', { className: 'sheet-scroll' }, h('table', {},
      h('tr', {}, h('th', {}, 'Rd'), g.order.map((pid) => h('th', {}, nameOf(pid)))),
      g.history.map((r) => h('tr', {}, h('td', {}, r.round), g.order.map((pid) =>
        h('td', { title: `bid ${r.bids[pid]}, won ${r.tricks[pid]}` }, `${r.bids[pid]}/${r.tricks[pid]} `, h('span', { className: r.deltas[pid] >= 0 ? 'pos' : 'neg' }, (r.deltas[pid] > 0 ? '+' : '') + r.deltas[pid]))))),
    ))) : null;

  return h('div', { className: 'game' }, top, board, center, prompt, h('div', { className: 'hand-label muted' }, 'Your hand'), hand, sheet);
}

render();
