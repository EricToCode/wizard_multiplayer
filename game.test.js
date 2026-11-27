const test = require('node:test');
const assert = require('node:assert/strict');
const g = require('./game');

const N = (suit, rank) => ({ id: `${suit[0]}${rank}`, type: 'normal', suit, rank });
const W = (i = 1) => ({ id: `W${i}`, type: 'wizard' });
const J = (i = 1) => ({ id: `J${i}`, type: 'jester' });
const plays = (...cards) => cards.map((card, i) => ({ pid: `p${i}`, card }));
const ids = (cards) => cards.map((c) => c.id).sort();

test('deck has 60 unique cards with 4 wizards and 4 jesters', () => {
  const deck = g.createDeck();
  assert.equal(deck.length, 60);
  assert.equal(new Set(deck.map((c) => c.id)).size, 60);
  assert.equal(deck.filter((c) => c.type === 'wizard').length, 4);
  assert.equal(deck.filter((c) => c.type === 'jester').length, 4);
});

test('round count per player count', () => {
  assert.deepEqual([3, 4, 5, 6].map(g.totalRounds), [20, 15, 12, 10]);
});

test('trick winner: first wizard wins', () => {
  assert.equal(g.trickWinner(plays(N('hearts', 14), W(1), W(2)), 'hearts'), 'p1');
});

test('trick winner: all jesters -> first jester', () => {
  assert.equal(g.trickWinner(plays(J(1), J(2), J(3)), 'hearts'), 'p0');
});

test('trick winner: trump beats led suit', () => {
  assert.equal(g.trickWinner(plays(N('clubs', 14), N('hearts', 2), N('clubs', 13)), 'hearts'), 'p1');
});

test('trick winner: highest of led suit, off-suit loses', () => {
  assert.equal(g.trickWinner(plays(N('clubs', 5), N('spades', 14), N('clubs', 9)), 'hearts'), 'p2');
});

test('trick winner: jester lead, next normal card sets suit', () => {
  assert.equal(g.trickWinner(plays(J(), N('spades', 3), N('clubs', 14)), null), 'p1');
});

test('follow suit: must follow if able, wizard/jester always allowed', () => {
  const hand = [N('clubs', 3), N('hearts', 9), W(), J()];
  const legal = g.legalCards(hand, plays(N('clubs', 10)));
  assert.deepEqual(ids(legal), ids([N('clubs', 3), W(), J()]));
});

test('follow suit: void in led suit -> anything', () => {
  const hand = [N('hearts', 9), N('spades', 2)];
  assert.equal(g.legalCards(hand, plays(N('clubs', 10))).length, 2);
});

test('follow suit: wizard led -> no requirement', () => {
  const hand = [N('clubs', 3), N('hearts', 9)];
  assert.equal(g.legalCards(hand, plays(W(), N('clubs', 10))).length, 2);
});

test('follow suit: jester led, suit set by next normal card', () => {
  const hand = [N('clubs', 3), N('hearts', 9)];
  assert.deepEqual(ids(g.legalCards(hand, plays(J(), N('hearts', 2)))), ['h9']);
});

test('trump breaking: cannot lead trump while unbroken', () => {
  const hand = [N('hearts', 9), N('clubs', 3), J()];
  const legal = g.legalCards(hand, [], { trumpSuit: 'hearts', trumpBreaking: true });
  assert.deepEqual(ids(legal), ids([N('clubs', 3), J()]));
});

test('trump breaking: may lead trump if only trump + wizards/jesters', () => {
  const hand = [N('hearts', 9), W(), J()];
  const legal = g.legalCards(hand, [], { trumpSuit: 'hearts', trumpBreaking: true });
  assert.equal(legal.length, 3);
});

test('trump breaking: ignored when off, broken, or no trump', () => {
  const hand = [N('hearts', 9), N('clubs', 3)];
  assert.equal(g.legalCards(hand, [], { trumpSuit: 'hearts', trumpBreaking: false }).length, 2);
  assert.equal(g.legalCards(hand, [], { trumpSuit: 'hearts', trumpBreaking: true, trumpBroken: true }).length, 2);
  assert.equal(g.legalCards(hand, [], { trumpSuit: null, trumpBreaking: true }).length, 2);
});

test('trump breaking: discarding trump on non-trump trick breaks it', () => {
  const s = g.createGame(['a', 'b', 'c'], { trumpBreaking: true }, () => 0.5);
  // Set up a controlled 2-card round.
  Object.assign(s, {
    phase: 'playing', round: 2, trumpSuit: 'hearts', trumpBroken: false, trick: [], turn: 0, leader: 0,
    bids: { a: 0, b: 0, c: 0 }, tricksWon: { a: 0, b: 0, c: 0 },
    hands: {
      a: [N('clubs', 10), N('hearts', 5)],
      b: [N('hearts', 2), N('spades', 4)],
      c: [N('clubs', 2), N('spades', 7)],
    },
  });
  assert.equal(g.playCard(s, 'a', 'h5'), "Trump hasn't been broken yet");
  assert.equal(g.playCard(s, 'a', 'c10'), null);
  assert.equal(g.playCard(s, 'b', 'h2'), null); // void in clubs -> trump discard
  assert.equal(s.trumpBroken, true);
  assert.equal(g.playCard(s, 'c', 'c2'), null);
  assert.equal(s.lastTrick.winner, 'b');
  assert.equal(s.turn, 1); // winner leads
  assert.equal(g.playCard(s, 'b', 's4'), null);
  assert.equal(g.playCard(s, 'c', 's7'), null);
  assert.equal(g.playCard(s, 'a', 'h5'), null); // now legal (void in spades anyway)
  assert.equal(s.phase, 'roundEnd');
  assert.deepEqual(s.tricksWon, { a: 1, b: 1, c: 0 });
  assert.deepEqual(s.history.at(-1).deltas, { a: -10, b: -10, c: 20 });
});

test('trump breaking: after a jester lead, first regular card cannot be trump', () => {
  const opts = { trumpSuit: 'hearts', trumpBreaking: true };
  const hand = [N('hearts', 9), N('clubs', 3), W()];
  assert.deepEqual(ids(g.legalCards(hand, plays(J()), opts)), ids([N('clubs', 3), W()]));
  assert.deepEqual(ids(g.legalCards(hand, plays(J(1), J(2)), opts)), ids([N('clubs', 3), W()]));
  // only trump (plus specials) -> allowed
  assert.equal(g.legalCards([N('hearts', 9), J(3)], plays(J()), opts).length, 2);
  // once broken -> allowed
  assert.equal(g.legalCards(hand, plays(J()), { ...opts, trumpBroken: true }).length, 3);
  // wizard lead -> no suit, trump may be played (and will break trump)
  assert.equal(g.legalCards(hand, plays(W(2)), opts).length, 3);
});

test('settings: defaults and blind modes disable screw-the-dealer', () => {
  assert.deepEqual(g.normalizeSettings(), { trumpBreaking: true, screwTheDealer: true, bidding: 'open' });
  assert.equal(g.normalizeSettings({ bidding: 'blind', screwTheDealer: true }).screwTheDealer, false);
  assert.equal(g.normalizeSettings({ bidding: 'doubleBlind' }).screwTheDealer, false);
  assert.equal(g.normalizeSettings({ bidding: 'bogus' }).bidding, 'open');
});

function biddingGame(bidding) {
  const s = g.createGame(['a', 'b', 'c'], { bidding });
  if (s.phase === 'chooseTrump') g.chooseTrump(s, 'a', 'spades');
  return s;
}

test('blind bidding: any order, final, hidden until all bid', () => {
  const s = biddingGame('blind');
  assert.equal(s.settings.screwTheDealer, false);
  assert.equal(g.placeBid(s, 'a', 1), null); // dealer bids first: fine in blind
  assert.equal(g.placeBid(s, 'a', 0), 'You already bid');
  assert.deepEqual(g.visibleBids(s, 'a'), { a: 1 });
  assert.deepEqual(g.visibleBids(s, 'b'), {});
  assert.equal(g.needsToBid(s, 'a'), false);
  assert.equal(g.needsToBid(s, 'b'), true);
  assert.equal(g.needsToBid(s, 'c'), true);
  assert.equal(g.placeBid(s, 'c', 0), null);
  assert.equal(g.placeBid(s, 'b', 0), null); // total = 1 = round: allowed, no screw-the-dealer
  assert.equal(s.phase, 'playing');
  assert.equal(s.turn, s.leader);
  assert.deepEqual(g.visibleBids(s, 'b'), { a: 1, b: 0, c: 0 });
});

test('double-blind bidding: hidden through play, revealed at round end', () => {
  const s = biddingGame('doubleBlind');
  for (const p of ['b', 'a', 'c']) assert.equal(g.placeBid(s, p, 0), null);
  assert.equal(s.phase, 'playing');
  assert.deepEqual(g.visibleBids(s, 'b'), { b: 0 });
  const pid = s.players[s.turn];
  for (let i = 0; i < 3; i++) {
    const p = s.players[s.turn];
    assert.equal(g.playCard(s, p, g.legalCardsFor(s, p)[0].id), null);
  }
  assert.ok(pid);
  assert.equal(s.phase, 'roundEnd');
  assert.deepEqual(g.visibleBids(s, 'b'), { a: 0, b: 0, c: 0 });
});

test('scoring', () => {
  assert.equal(g.scoreFor(0, 0), 20);
  assert.equal(g.scoreFor(3, 3), 50);
  assert.equal(g.scoreFor(2, 4), -20);
  assert.equal(g.scoreFor(3, 0), -30);
});

test('dealing, bidding order and screw-the-dealer', () => {
  const s = g.createGame(['a', 'b', 'c'], { screwTheDealer: true });
  assert.equal(s.round, 1);
  for (const p of s.players) assert.equal(s.hands[p].length, 1);
  if (s.phase === 'chooseTrump') assert.equal(g.chooseTrump(s, 'a', 'spades'), null);
  // Dealer is a (index 0), so b bids first, then c, then a.
  assert.equal(g.placeBid(s, 'a', 0), 'Not your turn');
  assert.equal(g.placeBid(s, 'b', 1), null);
  assert.equal(g.placeBid(s, 'c', 0), null);
  assert.match(g.placeBid(s, 'a', 0), /Dealer can't bid 0/);
  assert.equal(g.placeBid(s, 'a', 1), null);
  assert.equal(s.phase, 'playing');
});

test('final round has no trump card', () => {
  const s = g.createGame(['a', 'b', 'c']);
  s.round = 19;
  g.startRound(s);
  assert.equal(s.round, 20);
  assert.equal(s.trumpCard, null);
  assert.equal(s.trumpSuit, null);
  assert.equal(s.phase, 'bidding');
});

test('wizard trump flip -> dealer chooses', () => {
  const s = g.createGame(['a', 'b', 'c']);
  s.round = 0;
  // Find an rng-independent check by forcing the trump card.
  g.startRound(s);
  s.trumpCard = W();
  s.trumpSuit = null;
  s.phase = 'chooseTrump';
  s.turn = s.dealer;
  assert.equal(g.chooseTrump(s, 'b', 'hearts'), 'Only the dealer chooses trump');
  assert.equal(g.chooseTrump(s, 'a', 'hearts'), null);
  assert.equal(s.trumpSuit, 'hearts');
  assert.equal(s.phase, 'bidding');
});

test('full random game completes', () => {
  for (const n of [3, 4, 5, 6]) {
    const pids = Array.from({ length: n }, (_, i) => `p${i}`);
    const s = g.createGame(pids, { trumpBreaking: true, screwTheDealer: true });
    let guard = 0;
    while (s.phase !== 'gameOver' && guard++ < 10000) {
      const pid = s.players[s.turn];
      if (s.phase === 'chooseTrump') g.chooseTrump(s, pid, 'clubs');
      else if (s.phase === 'bidding') {
        const bad = g.forbiddenBid(s, pid);
        assert.equal(g.placeBid(s, pid, bad === 0 ? 1 : 0), null);
      } else if (s.phase === 'playing') {
        const legal = g.legalCardsFor(s, pid);
        assert.ok(legal.length > 0);
        assert.equal(g.playCard(s, pid, legal[0].id), null);
      } else if (s.phase === 'roundEnd') g.nextRound(s);
    }
    assert.equal(s.phase, 'gameOver');
    assert.equal(s.history.length, g.totalRounds(n));
  }
});
