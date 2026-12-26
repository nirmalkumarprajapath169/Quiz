# Quizclub

A small real-time multiplayer quiz app. Hosts create a room, build multiple-choice questions, and share a five-character code. Players answer on their own devices while the room roster and scores update live.

## Run locally

Requires Node.js 20 or newer.

```sh
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000) in a browser. Use another browser window or device to join with the room code. For a hot-reloading server process, run `npm run dev`.

## Docker

```sh
docker compose up --build
```

Then open [http://localhost:3000](http://localhost:3000).

## Current behavior

- One host and up to 31 additional players per room; room codes are generated on the server.
- The host can add questions, edit four answer choices, select the correct answer, set a shared timer, start, advance, or end the game.
- Answers are accepted once per player and question. Correct answers earn 500 to 1,000 points based on response time.
- The server controls question timing and answer validation. Reconnecting clients rejoin their room using a browser-stored player identity.
- Room data is held in server memory and is cleared when the server restarts. Run a single app instance; Redis-backed horizontal scaling is not included yet.
