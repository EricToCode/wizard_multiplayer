# Wizard Online

Online multiplayer Wizard card game (60 cards: 52 standard + 4 Wizards + 4 Jesters, 3–6 players).
Node + Express + Socket.IO, game state kept in memory, plain HTML/CSS/JS frontend.

## Run locally
```
npm install
npm start          # http://localhost:3000
npm test           # game-logic unit tests
```
Open several browser tabs to simulate players — each tab is its own player, and refreshing a tab rejoins the same seat.

## House rules (host picks in lobby)
- **Trump must be broken** (on by default) – you can't lead trump until someone has played trump on a non-trump trick, unless you hold only trump (plus Wizards/Jesters). After a Jester lead, the first regular card counts as the lead, so it can't be trump either.
- **Screw the dealer** (on by default) – the dealer's bid can't make the total bids equal the number of cards dealt. Unavailable with blind bidding.
- **Bidding** – *Open* (in turn, visible), *Blind* (simultaneous and secret, revealed once all are in), or *Double-blind* (secret until the round ends).

## Deploy free on Render
1. Push this folder to a GitHub repo.
2. render.com → New → Web Service → pick the repo.
3. Runtime: Node · Build: `npm install` · Start: `npm start` · Instance type: **Free**.
4. Share `https://<your-app>.onrender.com`. Invite links look like `https://<your-app>.onrender.com/#ABCD`.

Free instances sleep after ~15 min idle (first load takes ~30–60 s) and restarts clear in-progress games.
