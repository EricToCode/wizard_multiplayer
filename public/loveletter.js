/* global socket, h, view, nameOf, leaveButton, toast, render */
// Love Letter screens. Shares helpers (h, socket, view, nameOf, leaveButton…) with client.js.

const LL_CARDS = {
  1: { name: 'Guard', icon: '💂', count: 5, color: '#4f6d9a', text: 'Name a non-Guard card and choose another player. If they hold it, they are out.' },
  2: { name: 'Priest', icon: '🙏', count: 2, color: '#7c5cad', text: "Look at another player's hand." },
  3: { name: 'Baron', icon: '🎩', count: 2, color: '#2f8a74', text: 'Secretly compare hands with another player. The lower card is out.' },
  4: { name: 'Handmaid', icon: '🛡️', count: 2, color: '#c27c1e', text: 'Until your next turn, other players cannot target you.' },
  5: { name: 'Prince', icon: '🤴', count: 2, color: '#b4572c', text: 'Choose any player (even yourself) to discard their hand and draw a new card.' },
  6: { name: 'King', icon: '👑', count: 1, color: '#a8841c', text: 'Trade hands with another player.' },
  7: { name: 'Countess', icon: '💃', count: 1, color: '#a83f86', text: 'You must play this card if you also hold the King or Prince.' },
  8: { name: 'Princess', icon: '👸', count: 1, color: '#d23c5a', text: 'If you discard this card for any reason, you are out of the round.' },
};
const LL_TARGETED = new Set([1, 2, 3, 5, 6]);

// Your in-progress choice for this turn: { key, cardId, target, guess }.
let llPick = null;
// Phone only: whether the card list overlay is open (on desktop it's always visible).
let llSideOpen = false;

// ---------- cards ----------
function llCardEl(card, { mini = false, selected = false, disabled = false, onclick } = {}) {
  const info = LL_CARDS[card.value];
  const cls = ['lcard', mini && 'mini', selected && 'selected', disabled && 'disabled', onclick && 'clickable'].filter(Boolean).join(' ');
  const head = h('div', { className: 'lc-head' },
    h('span', { className: 'lc-val' }, card.value),
    mini ? h('span', { className: 'lc-icon' }, info.icon) : null,
    h('span', { className: 'lc-name' }, info.name));
  const body = mini ? [] : [h('div', { className: 'lc-art' }, info.icon), h('div', { className: 'lc-text' }, info.text)];
  return h(onclick ? 'button' : 'div', {
    className: cls,
    style: `--c:${info.color}`,
    title: `${info.name} (${card.value}): ${info.text}`,
    onclick,
  }, head, body);
}

const llBack = (mini = false) => h('div', { className: `lcard back${mini ? ' mini' : ''}` }, h('span', {}, '💌'));

// Turn "@[pid]" markers from the server log into player names.
function llText(text) {
  return text.split(/(@\[[^\]]+\])/).map((part) => {
    const m = part.match(/^@\[([^\]]+)\]$/);
    if (!m) return part;
    return h('strong', { className: m[1] === view.you ? 'me-name' : '' }, nameOf(m[1]));
  });
}

const hearts = (n, total) => h('span', { className: 'tokens', title: `${n} of ${total} tokens` },
  h('span', { className: 'filled' }, '❤'.repeat(n)), h('span', { className: 'empty' }, '♡'.repeat(Math.max(0, total - n))));

function llReference() {
  return h('details', { className: 'sheet ll-ref' },
    h('summary', {}, 'Card reference (16 cards)'),
    h('div', { className: 'ref-list' }, Object.entries(LL_CARDS).reverse().map(([v, c]) =>
      h('div', { className: 'ref-row' },
        llCardEl({ value: Number(v) }, { mini: true }),
        h('span', { className: 'ref-count' }, `×${c.count}`),
        h('span', { className: 'ref-text' }, c.text)))));
}

// ---------- lobby ----------
function renderLoveLobby() {
  const isHost = view.hostId === view.you;
  const link = `${location.origin}${location.pathname}#${view.code}`;
  const n = view.players.length;
  const goal = { 2: 7, 3: 5, 4: 4 }[n];
  return h('div', { className: 'panel lobby' },
    h('div', { className: 'topbar' }, h('span', {}, '💌 Love Letter room'), leaveButton()),
    h('div', { className: 'room-code' }, view.code),
    h('button', { className: 'link', onclick: () => navigator.clipboard?.writeText(link).then(() => toast('Invite link copied')) }, 'Copy invite link'),
    h('h3', {}, `Players (${n}/4)`),
    h('ul', { className: 'players' }, view.players.map((p) =>
      h('li', {}, p.name, p.id === view.hostId ? ' 👑' : '', p.id === view.you ? h('span', { className: 'muted' }, ' (you)') : ''))),
    h('h3', {}, 'How to play'),
    h('ul', { className: 'rules' },
      h('li', {}, 'Everyone holds one card. On your turn, draw a card, then play one of your two.'),
      h('li', {}, 'Each card has an effect — knock rivals out, peek at hands, or protect yourself.'),
      h('li', {}, 'The round ends when one player is left or the deck runs out (highest card wins).'),
      h('li', {}, 'Round winners earn a token of affection. ', goal
        ? `First to ${goal} tokens wins (${n} players).`
        : 'Tokens to win: 7 (2 players), 5 (3), 4 (4).')),
    llReference(),
    isHost
      ? h('button', { className: 'primary', disabled: n < 2, onclick: () => socket.emit('startGame') }, n < 2 ? 'Need 1 more player' : 'Start game')
      : h('p', { className: 'muted' }, 'Waiting for the host to start…'),
  );
}

// ---------- game ----------
function renderLoveGame() {
  const g = view.game;
  const me = view.you;
  const turnPid = g.order[g.turn];
  const playing = g.phase === 'playing';
  const myTurn = playing && turnPid === me;

  // Drop a stale pick (new turn, or card no longer in hand).
  const key = `${g.round}:${g.turnNo}`;
  if (!myTurn || (llPick && (llPick.key !== key || !g.hand.some((c) => c.id === llPick.cardId)))) llPick = null;
  const setPick = (patch) => { llPick = { key, ...llPick, ...patch }; render(); };

  const top = h('div', { className: 'topbar' },
    h('span', {}, `💌 Room ${view.code} · Round ${g.round} · First to ${g.tokensToWin} ❤`),
    leaveButton());

  // Seats
  const seats = h('div', { className: 'scoreboard ll-seats' }, g.order.map((pid, i) => {
    const p = view.players.find((x) => x.id === pid) || {};
    const out = g.eliminated[pid];
    const cls = ['seat', 'll-seat',
      playing && i === g.turn && 'active', pid === me && 'me', out && 'out', p.connected === false && 'offline'].filter(Boolean).join(' ');
    return h('div', { className: cls },
      h('div', { className: 'seat-name' }, p.name || '?', pid === me ? h('span', { className: 'muted' }, ' (you)') : '', p.connected === false ? ' (offline)' : ''),
      h('div', { className: 'seat-line' },
        hearts(g.tokens[pid], g.tokensToWin),
        out ? h('span', { className: 'pill out' }, 'Out')
          : g.protected[pid] ? h('span', { className: 'pill prot' }, '🛡️ Protected')
            : playing && i === g.turn ? h('span', { className: 'pill turn' }, 'Playing') : null),
      h('div', { className: 'discards' },
        g.discards[pid].length ? g.discards[pid].map((c) => llCardEl(c, { mini: true })) : h('span', { className: 'muted small' }, 'No discards yet')),
    );
  }));

  // Table: deck + removed cards
  const table = h('div', { className: 'll-table' },
    h('div', { className: 'pile' }, llBack(), h('div', { className: 'small' }, `Deck: ${g.deckCount}`)),
    h('div', { className: 'pile' }, g.hasSetAside ? llBack() : h('div', { className: 'lcard back empty' }), h('div', { className: 'small' }, 'Set aside')),
    g.faceUp.length ? h('div', { className: 'pile' },
      h('div', { className: 'faceup' }, g.faceUp.map((c) => llCardEl(c, { mini: true }))),
      h('div', { className: 'small' }, 'Removed face up')) : null,
  );

  // Prompt
  const prompt = h('div', { className: 'prompt' });
  if (playing && !myTurn) {
    prompt.append(h('div', {}, 'Waiting for ', h('strong', {}, nameOf(turnPid)), ' to play…'));
    if (g.eliminated[me]) prompt.append(h('div', { className: 'muted' }, "You're out this round — watch the rest unfold."));
  } else if (myTurn && !llPick) {
    prompt.append(h('strong', {}, 'Your turn — pick a card from your hand to play.'));
    if (g.mustCountess) prompt.append(h('div', { className: 'warn' }, 'You hold the Countess with the King or Prince, so you must play the Countess.'));
  } else if (myTurn) {
    const card = g.hand.find((c) => c.id === llPick.cardId);
    const info = LL_CARDS[card.value];
    const targets = g.targets[card.id] || [];
    prompt.append(h('div', {}, 'Playing the ', h('strong', {}, `${info.name} (${card.value})`)));
    if (LL_TARGETED.has(card.value) && !targets.length) {
      prompt.append(h('div', { className: 'muted' }, 'Every other player is protected — this card will have no effect.'));
    }
    if (targets.length) {
      prompt.append(h('div', { className: 'muted' }, card.value === 5 ? 'Choose a player (can be yourself):' : 'Choose a player:'),
        h('div', { className: 'row wrap' }, targets.map((t) => h('button', {
          className: `choice${llPick.target === t ? ' on' : ''}`,
          onclick: () => setPick({ target: t }),
        }, t === me ? 'Yourself' : nameOf(t)))));
    }
    if (card.value === 1 && llPick.target) {
      prompt.append(h('div', { className: 'muted' }, `Which card does ${nameOf(llPick.target)} hold?`),
        h('div', { className: 'row wrap' }, [2, 3, 4, 5, 6, 7, 8].map((v) => h('button', {
          className: `choice${llPick.guess === v ? ' on' : ''}`,
          onclick: () => setPick({ guess: v }),
        }, `${LL_CARDS[v].icon} ${LL_CARDS[v].name} (${v})`))));
    }
    if (card.value === 8) prompt.append(h('div', { className: 'warn' }, 'Discarding the Princess knocks you out of the round!'));
    const ready = (!targets.length || llPick.target) && (card.value !== 1 || !targets.length || llPick.guess);
    prompt.append(h('div', { className: 'row' },
      h('button', { className: 'link', onclick: () => { llPick = null; render(); } }, 'Cancel'),
      h('button', { className: 'primary', disabled: !ready, onclick: () => {
        socket.emit('llPlay', { cardId: card.id, target: llPick.target || null, guess: llPick.guess || null });
        llPick = null;
      } }, `Play ${info.name}`)));
  } else {
    prompt.append(renderLoveResult(g));
  }

  // Hand
  const hand = h('div', { className: 'hand ll-hand' },
    g.hand.length === 0 ? h('div', { className: 'muted' }, g.eliminated[me] ? 'Out of the round' : 'No cards in hand') : null,
    g.hand.map((c) => {
      const blocked = g.mustCountess && c.value !== 7;
      return llCardEl(c, {
        selected: llPick && llPick.cardId === c.id,
        disabled: myTurn && blocked,
        onclick: myTurn && !blocked ? () => { llPick = { key, cardId: c.id }; render(); } : undefined,
      });
    }));

  // Log (newest first)
  const log = h('div', { className: 'll-log' },
    h('div', { className: 'log-title' }, 'What happened'),
    h('ul', {}, g.log.slice(-12).reverse().map((e, i) =>
      h('li', { className: `${e.private ? 'private' : ''}${i === 0 ? ' latest' : ''}` },
        e.private ? h('span', { className: 'lock', title: 'Only you can see this' }, '🔒 ') : null, llText(e.text)))));

  const toggle = h('button', { className: 'side-toggle', onclick: () => { llSideOpen = true; render(); } }, '📜 Card list & rules');
  const main = h('div', { className: 'game ll-game' }, top, toggle, seats, table, prompt,
    h('div', { className: 'hand-label muted' }, 'Your hand'), hand, log);
  return h('div', { className: 'll-layout' }, main, llSidebar(g));
}

// How many of each card you haven't seen yet: total minus every face-up card
// (discards, removed cards) minus your own hand. Uses only what you're allowed to know.
function llUnseen(g) {
  const left = Object.fromEntries(Object.entries(LL_CARDS).map(([v, c]) => [v, c.count]));
  const seen = [...g.faceUp, ...Object.values(g.discards).flat()];
  if (g.result) {
    seen.push(...Object.values(g.result.hands));
    if (g.result.setAside) seen.push(g.result.setAside);
  } else {
    seen.push(...g.hand);
  }
  for (const c of seen) left[c.value] = Math.max(0, left[c.value] - 1);
  return left;
}

function llSidebar(g) {
  const left = llUnseen(g);
  const close = () => { llSideOpen = false; render(); };
  return h('aside', { className: `ll-side${llSideOpen ? ' open' : ''}` },
    h('div', { className: 'side-head' },
      h('span', {}, 'Cards'),
      h('button', { className: 'link side-close', onclick: close }, 'Close')),
    h('div', { className: 'side-hint' }, 'Unseen = not played, discarded, removed or in your hand.'),
    Object.entries(LL_CARDS).reverse().map(([v, c]) => h('div', {
      className: `side-card${left[v] === 0 ? ' gone' : ''}`,
      style: `--c:${c.color}`,
    },
    h('div', { className: 'sc-top' },
      h('span', { className: 'lc-val' }, v),
      h('span', { className: 'sc-name' }, `${c.icon} ${c.name}`),
      h('span', { className: 'sc-left', title: `${left[v]} of ${c.count} not yet seen` }, `${left[v]} of ${c.count} unseen`)),
    h('div', { className: 'sc-text' }, c.text))),
    h('div', { className: 'side-rules' },
      h('div', { className: 'log-title' }, 'Rules'),
      h('ul', {},
        h('li', {}, 'On your turn, draw 1 card, then play 1 of your 2 cards.'),
        h('li', {}, 'The round ends when only one player is left, or the deck runs out.'),
        h('li', {}, 'If the deck runs out, the highest card wins. Tie: highest total of discarded cards.'),
        h('li', {}, `Win a round to earn a ❤. First to ${g.tokensToWin} ❤ wins the game.`))),
  );
}

function renderLoveResult(g) {
  const r = g.result;
  const box = h('div', { className: 'll-result' });
  const winners = r.winners.map(nameOf);
  const why = r.reason === 'last' ? 'last one standing' : r.reason === 'highest' ? 'highest card' : 'tie broken by discard total';
  box.append(h('h2', {}, `💌 ${winners.join(' & ')} win${winners.length > 1 ? '' : 's'} round ${g.round}`),
    h('div', { className: 'muted' }, `(${why})`));
  box.append(h('div', { className: 'reveal' }, g.order.map((pid) => h('div', { className: `reveal-seat${r.winners.includes(pid) ? ' won' : ''}` },
    h('div', { className: 'small' }, nameOf(pid)),
    r.hands[pid] ? llCardEl(r.hands[pid], { mini: true }) : h('span', { className: 'pill out' }, 'Out'),
    r.reason === 'tiebreak' && r.hands[pid] ? h('div', { className: 'small muted' }, `discards: ${r.discardTotals[pid]}`) : null,
  ))));
  if (r.setAside) box.append(h('div', { className: 'small muted row' }, 'Set-aside card was:', llCardEl(r.setAside, { mini: true })));

  if (g.phase === 'roundEnd') {
    box.append(h('button', { className: 'primary', onclick: () => socket.emit('llNextRound') }, `Deal round ${g.round + 1}`));
  } else {
    const champs = g.order.filter((p) => g.tokens[p] >= g.tokensToWin).map(nameOf);
    box.append(h('h2', {}, `💖 ${champs.join(' & ')} won the Princess's heart!`));
    if (view.hostId === view.you) box.append(h('button', { className: 'primary', onclick: () => socket.emit('backToLobby') }, 'Back to lobby'));
    else box.append(h('div', { className: 'muted' }, 'Waiting for the host…'));
  }
  return box;
}
