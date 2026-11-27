# Card Games Online

Online multiplayer card games. Pick a game on the home page, create a room, and share the 4-letter code.

- **Wizard** – 60 cards: 52 standard + 4 Wizards + 4 Jesters, 3–6 players (`game.js`).
- **Love Letter** – classic 16-card rules, 2–4 players (`loveletter.js`, UI in `public/loveletter.js`).

Node + Express + Socket.IO, game state kept in memory, plain HTML/CSS/JS frontend.

## Run locally
```
npm install
npm start          # http://localhost:3000
npm test           # game-logic unit tests
```
Open several browser tabs to simulate players — each tab is its own player, and refreshing a tab rejoins the same seat.

## Wizard house rules (host picks in lobby)
- **Trump must be broken** (on by default) – you can't lead trump until someone has played trump on a non-trump trick, unless you hold only trump (plus Wizards/Jesters). After a Jester lead, the first regular card counts as the lead, so it can't be trump either.
- **Screw the dealer** (on by default) – the dealer's bid can't make the total bids equal the number of cards dealt. Unavailable with blind bidding.
- **Bidding** – *Open* (in turn, visible), *Blind* (simultaneous and secret, revealed once all are in), or *Double-blind* (secret until the round ends).

## Love Letter rules (classic edition)
- Deck: Guard (1) ×5, Priest (2) ×2, Baron (3) ×2, Handmaid (4) ×2, Prince (5) ×2, King (6), Countess (7), Princess (8).
- Each round one card is set aside face down (with 2 players, 3 more are removed face up). Everyone gets one card; on your turn draw one and play one.
- The Countess must be played if you also hold the King or Prince. If every other player is protected by the Handmaid, a targeted card has no effect (the Prince must then target yourself).
- A round ends when one player is left or the deck runs out — highest card wins, ties broken by the highest total of discarded cards (still tied: all tied players win).
- Round winners get a token and start the next round. First to 7 / 5 / 4 tokens (2 / 3 / 4 players) wins.

## Deploy free on Render
1. Push this folder to a GitHub repo.
2. render.com → New → Web Service → pick the repo.
3. Runtime: Node · Build: `npm install` · Start: `npm start` · Instance type: **Free**.
4. Share `https://<your-app>.onrender.com`. Invite links look like `https://<your-app>.onrender.com/#ABCD`.

Free instances sleep after ~15 min idle (first load takes ~30–60 s) and restarts clear in-progress games.
