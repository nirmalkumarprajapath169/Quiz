const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static('public'));
app.get('/health', (_req, res) => res.json({ ok: true }));

const rooms = new Map();
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode = () => Array.from({ length: 5 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
const cleanName = value => String(value || '').trim().slice(0, 24);
const cleanQuestion = q => ({
  text: String(q?.text || '').trim().slice(0, 240),
  options: Array.isArray(q?.options) ? q.options.slice(0, 4).map(x => String(x || '').trim().slice(0, 100)) : [],
  answer: Number(q?.answer),
  seconds: Math.max(5, Math.min(90, Number(q?.seconds) || 20))
});

function publicState(room) {
  const question = room.questions[room.questionIndex];
  return {
    code: room.code, status: room.status, hostName: room.hostName, hostId: room.hostId,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, score: p.score, connected: p.connected, answered: room.answers.has(p.id) })),
    questionIndex: room.questionIndex, questionCount: room.questions.length,
    question: question && ['question', 'reveal'].includes(room.status) ? { text: question.text, options: question.options, seconds: question.seconds, endsAt: room.endsAt } : null,
    lastResult: room.lastResult
  };
}
function broadcast(room) { io.to(room.code).emit('room:state', publicState(room)); }
function endQuestion(room) {
  if (room.status !== 'question') return;
  clearTimeout(room.timer); room.status = 'reveal';
  const q = room.questions[room.questionIndex];
  room.lastResult = { answer: q.answer, correct: q.options[q.answer], counts: q.options.map((_, i) => [...room.answers.values()].filter(a => a.choice === i).length) };
  broadcast(room);
}
function roomFor(socket) { return rooms.get(socket.data.code); }
function isHost(socket, room) { return !!room && room.hostId === socket.data.playerId; }

io.on('connection', socket => {
  socket.on('room:create', ({ name, questions } = {}, reply = () => {}) => {
    name = cleanName(name);
    if (!name) return reply({ error: 'Add your name first.' });
    const list = Array.isArray(questions) ? questions.map(cleanQuestion).filter(q => q.text && q.options.length >= 2 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length) : [];
    if (!list.length) return reply({ error: 'Add at least one question with a correct answer.' });
    let code; do { code = makeCode(); } while (rooms.has(code));
    const playerId = crypto.randomUUID();
    const room = { code, hostId: playerId, hostName: name, players: new Map([[playerId, { id: playerId, name, score: 0, connected: true, socketId: socket.id }]]), questions: list, questionIndex: -1, answers: new Map(), status: 'lobby', timer: null, endsAt: null, lastResult: null };
    rooms.set(code, room); socket.data = { code, playerId }; socket.join(code);
    reply({ code, playerId, role: 'host' }); broadcast(room);
  });

  socket.on('room:join', ({ code, name, playerId } = {}, reply = () => {}) => {
    code = String(code || '').trim().toUpperCase(); name = cleanName(name);
    const room = rooms.get(code);
    if (!room) return reply({ error: 'Room not found. Check the code and try again.' });
    if (!name) return reply({ error: 'Add your name first.' });
    let player = playerId && room.players.get(playerId);
    if (player) { player.connected = true; player.socketId = socket.id; }
    else {
      if (room.status === 'finished') return reply({ error: 'This game has ended.' });
      if (room.players.size >= 32) return reply({ error: 'This room is full (32 players).' });
      playerId = crypto.randomUUID(); player = { id: playerId, name, score: 0, connected: true, socketId: socket.id }; room.players.set(playerId, player);
    }
    socket.data = { code, playerId }; socket.join(code);
    const role = isHost(socket, room) ? 'host' : 'player';
    if (role === 'host') socket.emit('host:questions', room.questions);
    reply({ code, playerId, role }); broadcast(room);
  });

  socket.on('game:start', ({ questions } = {}) => {
    const room = roomFor(socket); if (!isHost(socket, room) || room.status === 'finished') return;
    if (Array.isArray(questions)) {
      const list = questions.map(cleanQuestion).filter(q => q.text && q.options.length >= 2 && q.options.every(Boolean) && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length);
      if (!list.length) return socket.emit('notice', 'Add at least one complete question before starting.');
      room.questions = list;
    }
    room.questionIndex = 0; room.status = 'question'; room.answers.clear(); room.lastResult = null;
    room.endsAt = Date.now() + room.questions[0].seconds * 1000;
    room.timer = setTimeout(() => endQuestion(room), room.questions[0].seconds * 1000); broadcast(room);
  });
  socket.on('answer:submit', ({ choice } = {}, reply = () => {}) => {
    const room = roomFor(socket); const player = room?.players.get(socket.data.playerId);
    if (!room || !player || room.status !== 'question') return reply({ error: 'There is no active question.' });
    const q = room.questions[room.questionIndex];
    if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) return reply({ error: 'Choose one of the options.' });
    if (room.answers.has(player.id)) return reply({ error: 'Your answer is already locked in.' });
    if (Date.now() > room.endsAt) return reply({ error: 'Time is up.' });
    const elapsed = Math.max(0, room.endsAt - Date.now()); const correct = choice === q.answer;
    const points = correct ? 500 + Math.round(500 * elapsed / (q.seconds * 1000)) : 0;
    room.answers.set(player.id, { choice, correct }); player.score += points;
    reply({ ok: true, points }); broadcast(room);
    if ([...room.players.values()].filter(p => p.connected && p.id !== room.hostId).every(p => room.answers.has(p.id))) endQuestion(room);
  });
  socket.on('game:next', () => {
    const room = roomFor(socket); if (!isHost(socket, room) || room.status !== 'reveal') return;
    if (room.questionIndex + 1 >= room.questions.length) { room.status = 'finished'; broadcast(room); return; }
    room.questionIndex++; room.answers.clear(); room.lastResult = null; room.status = 'question';
    const q = room.questions[room.questionIndex]; room.endsAt = Date.now() + q.seconds * 1000;
    room.timer = setTimeout(() => endQuestion(room), q.seconds * 1000); broadcast(room);
  });
  socket.on('game:end', () => { const room = roomFor(socket); if (isHost(socket, room)) { clearTimeout(room.timer); room.status = 'finished'; broadcast(room); } });
  socket.on('disconnect', () => {
    const room = roomFor(socket); const p = room?.players.get(socket.data.playerId);
    if (p && p.socketId === socket.id) { p.connected = false; broadcast(room); }
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Quiz room running at http://localhost:${port}`));
