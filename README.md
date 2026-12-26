# Quizclub

Quizclub is a real-time multiplayer quiz platform. People can create accounts, author quizzes, host private or public rooms, join as players or spectators, and follow server-timed rounds and live rankings.

## Features

- JWT accounts with bcrypt password hashing, editable profiles, protected APIs, and authenticated sockets.
- Quiz authoring for single-choice, multiple-select, true/false, and image questions. Configure timers, points, and optional negative marking.
- Public and private rooms, optional room passwords, room capacity settings, unique room codes, and simultaneous isolated games.
- Server-authoritative timers, answer checks, duplicate and late answer rejection, and response-time scoring.
- Live leaderboards, answered-player indicators, spectator access, pause/resume/skip/end controls, and participant removal.
- Reconnection with saved account identity, score, answers, and the current question state.
- Persisted quiz results, quiz history, and score, win rate, accuracy, and response-time analytics.
- MongoDB persistence and Redis Socket.IO adapter plus distributed timer leases.
- Responsive React UI, Dockerfiles, Docker Compose, and Vitest suites.

## Technology and architecture

The repository is an npm workspace:

- `client/`: React 19, Vite, JavaScript, Tailwind CSS, React Router, Context API, Socket.IO client, Lucide icons, and Recharts.
- `server/`: Express, Socket.IO, Mongoose, MongoDB, JWT, bcrypt, Zod validation, Redis adapter, and game services.
- `docker-compose.yml`: frontend, API, MongoDB, and Redis.

The browser sends credentials and game actions, but the server owns room membership, question deadlines, answer validation, scoring, and completion. Correct answers are omitted from active question payloads and broadcast only after a question closes. Room state and results are stored in MongoDB. Redis distributes Socket.IO events between API instances and leases timer ownership.

## Database models

- `User`: name, unique email, selected password hash, avatar color, and timestamps.
- `Quiz`: owner, title, description, embedded validated questions, scoring settings, visibility, and timestamps.
- `Room`: unique room code, quiz and host references, participants, spectators, visibility, optional password hash, capacity, lifecycle, and timer timestamps.
- `Answer`: one unique answer per room, question, and user, with server-recorded timing, correctness, and score.
- `QuizResult`: one result per room and user with final score, rank, accuracy, and average answer time.

## Socket.IO events

All sockets require a valid JWT in `handshake.auth.token`. Important client events accept acknowledgements containing either `{ ok: true, ... }` or `{ error }`.

| Client event | Purpose |
| --- | --- |
| `room:create` | Create a room from an owned quiz and room settings |
| `room:join` / `room:spectate` | Join as a player or spectator |
| `room:reconnect` | Restore an existing participant or spectator session |
| `room:leave` | Leave a room |
| `game:start`, `game:pause`, `game:resume` | Host game lifecycle controls |
| `game:next`, `game:skip`, `game:end` | Advance, skip, or finish a game |
| `answer:submit` | Submit one answer for the active question |
| `participant:remove` | Remove a participant as the host |

Server events include `room:state`, `participant:joined`, `spectator:joined`, `question:started`, `answers:progress`, `answer:accepted`, `question:ended`, `leaderboard:updated`, `game:paused`, `game:resumed`, `game:completed`, and `participant:removed`.

## REST API

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/me`
- `GET /api/quizzes`, `POST /api/quizzes`, `GET /api/quizzes/:id`, `PUT /api/quizzes/:id`, `DELETE /api/quizzes/:id`
- `GET /api/rooms/public`, `GET /api/rooms/history`, `GET /api/rooms/analytics`
- `GET /api/health`

Quiz management, profile, history, and analytics routes require `Authorization: Bearer <JWT>`. Public room discovery does not require login.

## Run with Docker Compose

Install Docker Desktop, copy `.env.example` to `.env`, and replace `JWT_SECRET` with a private random value containing at least 32 characters. Then run:

```sh
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080). MongoDB and Redis data are kept in named Docker volumes. Stop the stack with `docker compose down`; `docker compose down -v` also removes the stored data.

## Run for development

Requirements: Node.js 22+, npm, MongoDB, and Redis. The database and cache can be started with Docker:

```sh
Copy-Item .env.example .env
docker compose up -d mongo redis
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies API and Socket.IO requests to the API on port 3000. Set `MONGODB_URI`, `REDIS_URL`, and `CLIENT_ORIGIN` in `.env` to match your local services. To build the client, run `npm run build`; to run the production API, run `npm start`.

## Environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `JWT_SECRET` | JWT signing key, at least 32 characters | Required |
| `JWT_EXPIRES_IN` | JWT lifetime | `7d` |
| `PORT` | API and Socket.IO port | `3000` |
| `MONGODB_URI` | MongoDB connection string | Required |
| `REDIS_URL` | Redis adapter and timer lease connection | Optional for one instance |
| `CLIENT_ORIGIN` | Comma-separated allowed browser origins | Open in local development |
| `VITE_API_URL` | Optional client API base URL | `/api` |
| `VITE_SOCKET_URL` | Optional Socket.IO endpoint | Current browser origin |

Do not commit `.env` or put production secrets in client-side `VITE_` variables.

## Testing

```sh
npm test
```

Current automated coverage includes API health and authentication guards, malformed login validation, server scoring and negative-marking behavior, and client authentication state persistence/logout. For a live multiplayer check, register accounts in separate browsers/devices, create a quiz, host it, and join its room code from the other accounts.

## Deployment

Build and deploy the API image from `server/Dockerfile` and the static client image from `client/Dockerfile`. Provide persistent MongoDB and Redis services, set a unique long `JWT_SECRET`, and configure `CLIENT_ORIGIN` to your frontend domain. The client Nginx config proxies `/api` and `/socket.io` to the API service. Use TLS at the ingress or load balancer. Multiple API instances can share rooms and Socket.IO broadcasts through MongoDB and Redis.

## Current boundaries

- Image questions use a supplied image URL; there is no image upload or media storage service.
- Host recovery is supported when the same host account reconnects. Automatic host transfer to another account is not implemented.
- Unit and API tests cover core behavior, but the full multi-device acceptance matrix is not automated yet.
