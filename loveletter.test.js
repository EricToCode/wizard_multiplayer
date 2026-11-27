const test = require('node:test');
const assert = require('node:assert/strict');
const ll = require('./loveletter');

let seq = 0;
const C = (value) => ({ id: `c${value}-${++seq}`, value });

// A 3-player game (a, b, c) where it's a's turn, with fixed hands and deck.
function setup({ a, b, c, deck = [C(1), C(1), C(1)], setAside = C(2), players = ['a', 'b', 'c'] } = {}) {
  const s = ll.createGame(players, () => 0);
  const hands = { a, b, c };
  for (const p of players) {
    s.hands[p] = hands[p];
    s.discards[p] = [];
    s.eliminated[p] = false;
    s.protected[p] = false;
  }
  s.deck = deck;
  s.setAside = setAside;
  s.turn = 0;
  s.phase = 'playing';
  return s;
}

test('deck has the classic 16 cards', () => {
  const deck = ll.createDeck();
  assert.equal(deck.length, 16);
  assert.equal(new Set(deck.map((c) => c.id)).size, 16);
  const counts = {};
  for (const c of deck) counts[c.value] = (counts[c.value] || 0) + 1;
  assert.deepEqual(counts, { 1: 5, 2: 2, 3: 2, 4: 2, 5: 2, 6: 1, 7: 1, 8: 1 });
});

test('setup: tokens to win, one card each, first player has drawn', () => {
  const s3 = ll.createGame(['a', 'b', 'c']);
  assert.equal(s3.tokensToWin, 5);
  assert.equal(s3.faceUp.length, 0);
  const first = s3.players[s3.turn];
  for (const p of s3.players) assert.equal(s3.hands[p].length, p === first ? 2 : 1);
  assert.equal(s3.deck.length, 16 - 1 - 3 - 1);

  const s2 = ll.createGame(['a', 'b']);
  assert.equal(s2.tokensToWin, 7);
  assert.equal(s2.faceUp.length, 3);
  assert.equal(s2.deck.length, 16 - 1 - 3 - 2 - 1);
  assert.equal(ll.createGame(['a', 'b', 'c', 'd']).tokensToWin, 4);
  assert.throws(() => ll.createGame(['a']));
  assert.throws(() => ll.createGame(['a', 'b', 'c', 'd', 'e']));
});

test('only the current player can play, and only their cards', () => {
  const s = setup({ a: [C(4), C(7)], b: [C(1)], c: [C(2)] });
  assert.equal(ll.playCard(s, 'b', s.hands.b[0].id), 'Not your turn');
  assert.equal(ll.playCard(s, 'a', 'nope'), "You don't have that card");
});

test('Countess must be played with King or Prince', () => {
  const king = C(6);
  const countess = C(7);
  const s = setup({ a: [king, countess], b: [C(1)], c: [C(2)] });
  assert.match(ll.playCard(s, 'a', king.id, { target: 'b' }), /Countess/);
  assert.equal(ll.playCard(s, 'a', countess.id), null);
  assert.equal(ll.mustPlayCountess([C(7), C(8)]), false);
  assert.equal(ll.mustPlayCountess([C(7), C(5)]), true);
});

test('Guard: correct guess eliminates, Guard guess not allowed, wrong guess does nothing', () => {
  let guard = C(1);
  let s = setup({ a: [guard, C(4)], b: [C(3)], c: [C(2)] });
  assert.match(ll.playCard(s, 'a', guard.id, { target: 'b', guess: 1 }), /other than the Guard/);
  assert.match(ll.playCard(s, 'a', guard.id, { target: 'a', guess: 3 }), /valid player/);
  assert.equal(ll.playCard(s, 'a', guard.id, { target: 'b', guess: 3 }), null);
  assert.equal(s.eliminated.b, true);
  assert.equal(s.discards.b[0].value, 3);
  assert.equal(s.players[s.turn], 'c'); // b skipped

  guard = C(1);
  s = setup({ a: [guard, C(4)], b: [C(3)], c: [C(2)] });
  ll.playCard(s, 'a', guard.id, { target: 'b', guess: 5 });
  assert.equal(s.eliminated.b, false);
});

test('Priest reveals the hand only to the two players involved', () => {
  const priest = C(2);
  const s = setup({ a: [priest, C(4)], b: [C(8)], c: [C(1)] });
  ll.playCard(s, 'a', priest.id, { target: 'b' });
  const last = (pid) => ll.viewFor(s, pid).log.find((e) => /Priest/.test(e.text) && /hand|saw|holding/.test(e.text));
  assert.match(last('a').text, /Princess/);
  assert.equal(last('a').private, true);
  assert.doesNotMatch(last('c').text, /Princess/);
});

test('Baron: lower card is out; tie does nothing', () => {
  let baron = C(3);
  let s = setup({ a: [baron, C(6)], b: [C(5)], c: [C(1)] });
  ll.playCard(s, 'a', baron.id, { target: 'b' });
  assert.equal(s.eliminated.b, true);
  assert.equal(s.eliminated.a, false);

  baron = C(3);
  s = setup({ a: [baron, C(2)], b: [C(5)], c: [C(1)] });
  ll.playCard(s, 'a', baron.id, { target: 'b' });
  assert.equal(s.eliminated.a, true);

  baron = C(3);
  s = setup({ a: [baron, C(5)], b: [C(5)], c: [C(1)] });
  ll.playCard(s, 'a', baron.id, { target: 'b' });
  assert.equal(s.eliminated.a, false);
  assert.equal(s.eliminated.b, false);
});

test('Handmaid protects until your next turn; no valid targets means no effect', () => {
  const s = setup({ a: [C(4), C(1)], b: [C(4)], c: [C(1)] });
  // a plays Handmaid
  ll.playCard(s, 'a', s.hands.a[0].id);
  assert.equal(s.protected.a, true);
  // b plays Handmaid
  ll.playCard(s, 'b', s.hands.b.find((c) => c.value === 4).id);
  // c's Guard has nobody to target -> plays with no effect
  const guard = s.hands.c.find((c) => c.value === 1);
  assert.deepEqual(ll.validTargets(s, 'c', 1), []);
  assert.equal(ll.playCard(s, 'c', guard.id), null);
  assert.equal(s.players[s.turn], 'a');
  assert.equal(s.protected.a, false); // protection ends at the start of a's turn
});

test('Prince: can target yourself; discarding the Princess eliminates; empty deck draws set-aside card', () => {
  let prince = C(5);
  let s = setup({ a: [prince, C(1)], b: [C(8)], c: [C(2)] });
  ll.playCard(s, 'a', prince.id, { target: 'b' });
  assert.equal(s.eliminated.b, true);

  prince = C(5);
  const aside = C(6);
  s = setup({ a: [prince, C(2)], b: [C(1)], c: [C(2)], deck: [], setAside: aside });
  ll.playCard(s, 'a', prince.id, { target: 'a' });
  assert.equal(s.discards.a.length, 2);
  // deck was empty -> round ends, a got the set-aside King and wins
  assert.equal(s.phase, 'roundEnd');
  assert.deepEqual(s.result.winners, ['a']);
  assert.equal(s.result.hands.a.id, aside.id);
});

test('King swaps hands', () => {
  const king = C(6);
  const mine = C(8);
  const theirs = C(1);
  const s = setup({ a: [king, mine], b: [theirs], c: [C(2)] });
  ll.playCard(s, 'a', king.id, { target: 'b' });
  assert.equal(s.hands.a[0].id, theirs.id);
  assert.equal(s.hands.b[0].id, mine.id);
});

test('Princess: discarding it knocks you out', () => {
  const princess = C(8);
  const s = setup({ a: [princess, C(1)], b: [C(1)], c: [C(2)] });
  ll.playCard(s, 'a', princess.id);
  assert.equal(s.eliminated.a, true);
  assert.equal(s.hands.a.length, 0);
});

test('round end: last player standing wins a token and starts next round', () => {
  const guard = C(1);
  const s = setup({ a: [guard, C(4)], b: [C(3)], c: [C(2)], players: ['a', 'b'] });
  ll.playCard(s, 'a', guard.id, { target: 'b', guess: 3 });
  assert.equal(s.phase, 'roundEnd');
  assert.deepEqual(s.result.winners, ['a']);
  assert.equal(s.tokens.a, 1);
  assert.equal(ll.nextRound(s), null);
  assert.equal(s.players[s.turn], 'a');
  assert.equal(s.round, 2);
});

test('round end by empty deck: highest card, then discard total breaks ties', () => {
  const s = setup({ a: [C(4), C(5)], b: [C(5)], c: [C(5)], deck: [] });
  s.discards.b = [C(3)];
  s.discards.c = [C(1)];
  ll.playCard(s, 'a', s.hands.a[0].id); // a keeps Prince (5), discards Handmaid (4)
  // a, b, c all hold 5; discard totals a=4, b=3, c=1
  assert.equal(s.result.reason, 'tiebreak');
  assert.deepEqual(s.result.winners, ['a']);
});

test('game over when someone reaches the token goal', () => {
  const guard = C(1);
  const s = setup({ a: [guard, C(4)], b: [C(3)], c: [C(2)], players: ['a', 'b'] });
  s.tokens.a = s.tokensToWin - 1;
  ll.playCard(s, 'a', guard.id, { target: 'b', guess: 3 });
  assert.equal(s.phase, 'gameOver');
  assert.equal(ll.nextRound(s), 'Round not over');
});

test('view hides other hands', () => {
  const s = ll.createGame(['a', 'b', 'c']);
  const v = ll.viewFor(s, 'b');
  assert.deepEqual(v.hand, s.hands.b);
  assert.equal(JSON.stringify(v).includes(s.setAside.id), false);
  for (const p of ['a', 'c']) {
    for (const c of s.hands[p]) assert.equal(JSON.stringify(v).includes(`"${c.id}"`), false);
  }
});

test('random full games complete with consistent card counts', () => {
  for (const n of [2, 3, 4]) {
    for (let g = 0; g < 50; g++) {
      const players = ['a', 'b', 'c', 'd'].slice(0, n);
      const s = ll.createGame(players);
      let steps = 0;
      while (s.phase !== 'gameOver') {
        assert.ok(++steps < 5000, 'game should end');
        if (s.phase === 'roundEnd') { assert.equal(ll.nextRound(s), null); continue; }
        const pid = s.players[s.turn];
        const v = ll.viewFor(s, pid);
        const options = v.hand.filter((c) => !v.mustCountess || c.value === 7);
        const card = options[Math.floor(Math.random() * options.length)];
        const targets = v.targets[card.id];
        const target = targets.length ? targets[Math.floor(Math.random() * targets.length)] : null;
        const guess = 2 + Math.floor(Math.random() * 7);
        assert.equal(ll.playCard(s, pid, card.id, { target, guess }), null);
        const total = s.deck.length + (s.setAside ? 1 : 0) + s.faceUp.length
          + players.reduce((a, p) => a + s.hands[p].length + s.discards[p].length, 0);
        assert.equal(total, 16);
      }
      assert.ok(players.some((p) => s.tokens[p] >= s.tokensToWin));
    }
  }
});
