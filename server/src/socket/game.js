const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { z } = require('zod');
const Room = require('../models/Room');
const Quiz = require('../models/Quiz');
const Answer = require('../models/Answer');
const QuizResult = require('../models/QuizResult');
const { evaluateAnswer } = require('../utils/scoring');

const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const roomCode = () => Array.from({ length: 5 }, () => codeAlphabet[crypto.randomInt(codeAlphabet.length)]).join('');
const objectId = id => String(id);
const roomChannel = code => `room:${code}`;
const createRoomSchema = z.object({ quizId: z.string().min(1), visibility: z.enum(['public', 'private']).default('private'), password: z.string().max(72).optional(), maxParticipants: z.number().int().min(2).max(100).default(32) });
const joinSchema = z.object({ code: z.string().trim().length(5), password: z.string().optional() });

function socketUser(socket) { return socket.data.user; }
function isHost(room, userId) { return objectId(room.hostId) === objectId(userId); }
function safeQuestion(q) { return { id: String(q._id), questionText: q.questionText, questionType: q.questionType, options: q.options, timeLimit: q.timeLimit, marks: q.marks, imageUrl: q.imageUrl }; }

function createGameSocket(io, redisClient) {
  const timers = new Map();
  const locksEnabled = !!redisClient?.isReady;

  async function roomSnapshot(room, userId) {
    const quiz = await Quiz.findById(room.quizId).lean();
    if (!quiz) throw new Error('Quiz not found.');
    const index = room.currentQuestionIndex;
    const active = room.roomStatus === 'IN_PROGRESS' || room.roomStatus === 'PAUSED';
    const q = active && index >= 0 ? quiz.questions[index] : null;
    const count = q ? await Answer.countDocuments({ roomId: room._id, questionId: q._id }) : 0;
    const answerRows = q ? await Answer.find({ roomId: room._id, questionId: q._id }).select('userId').lean() : [];
    const answerIds = new Set(answerRows.map(a => objectId(a.userId)));
    return {
      room: { code: room.roomCode, status: room.roomStatus, visibility: room.visibility, maxParticipants: room.maxParticipants, hostId: objectId(room.hostId), hostOnline: !!room.participants.find(p => isHost(room, p.userId) && p.connected), currentQuestionIndex: index, questionCount: quiz.questions.length, participants: room.participants.map(p => ({ id: objectId(p.userId), name: p.name, score: p.score, connected: p.connected, isHost: p.isHost, answered: answerIds.has(objectId(p.userId)) })), spectators: room.spectators.map(objectId), question: q ? { ...safeQuestion(q), ...(room.questionClosed ? { correctAnswers: q.correctAnswers } : {}), endsAt: room.questionEndsAt?.getTime() || null, closed: room.questionClosed } : null, answerCount: count, leaderboard: leaderboard(room.participants), quiz: { title: quiz.title, description: quiz.description }, viewerRole: objectId(room.hostId) === objectId(userId) ? 'host' : (room.spectators.some(id => objectId(id) === objectId(userId)) ? 'spectator' : 'participant') }
    };
  }
  function leaderboard(participants) { return participants.filter(p => !p.isHost).map(p => ({ id: objectId(p.userId), name: p.name, score: p.score, connected: p.connected })).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).map((p, index, all) => ({ ...p, rank: index > 0 && p.score === all[index - 1].score ? all[index - 1].rank : index + 1 })); }
  async function broadcast(room) {
    const data = await roomSnapshot(room, room.hostId);
    io.to(roomChannel(room.roomCode)).emit('room:state', data);
    io.to(roomChannel(room.roomCode)).emit('leaderboard:updated', data.room.leaderboard);
  }
  async function emitProgress(room) {
    const question = room.currentQuestionIndex >= 0 ? (await Quiz.findById(room.quizId).lean())?.questions[room.currentQuestionIndex] : null;
    if (!question) return;
    const answers = await Answer.find({ roomId: room._id, questionId: question._id }).select('userId');
    io.to(roomChannel(room.roomCode)).emit('answers:progress', { answeredIds: answers.map(a => objectId(a.userId)), total: Math.max(0, room.participants.filter(p => !p.isHost).length) });
  }
  async function scheduleQuestion(room) {
    clearTimeout(timers.get(objectId(room._id)));
    const delay = Math.max(0, (room.questionEndsAt?.getTime() || Date.now()) - Date.now());
    const timer = setTimeout(() => closeQuestion(room._id), delay);
    timer.unref?.(); timers.set(objectId(room._id), timer);
    if (locksEnabled) {
      try {
        const lock = await redisClient.set(`quizclub:timer:${room._id}:${room.currentQuestionIndex}`, String(room.questionEndsAt.getTime()), { NX: true, PX: Math.max(5000, delay + 5000) });
        if (!lock) {
          clearTimeout(timer);
          const retry = setTimeout(async () => {
            try { const current = await Room.findById(room._id); if (current?.roomStatus === 'IN_PROGRESS' && !current.questionClosed) await scheduleQuestion(current); }
            catch (error) { console.error('timer lease retry:', error); }
          }, 1000);
          retry.unref?.(); timers.set(objectId(room._id), retry);
        }
      } catch (error) { console.error('Redis timer lease unavailable; using local timer:', error.message); }
    }
  }
  async function releaseTimerLease(room) {
    if (locksEnabled) await redisClient.del(`quizclub:timer:${room._id}:${room.currentQuestionIndex}`);
  }
  async function closeQuestion(roomId) {
    try {
      let room = await Room.findOneAndUpdate({ _id: roomId, roomStatus: 'IN_PROGRESS', questionClosed: false, questionEndsAt: { $lte: new Date() } }, { $set: { questionClosed: true } }, { new: true });
      if (!room) { const current = await Room.findById(roomId); if (current?.roomStatus === 'IN_PROGRESS' && !current.questionClosed) return scheduleQuestion(current); return; }
      const quiz = await Quiz.findById(room.quizId).lean(); const q = quiz.questions[room.currentQuestionIndex];
      const answers = await Answer.find({ roomId: room._id, questionId: q._id }).populate('userId', 'name');
      io.to(roomChannel(room.roomCode)).emit('question:ended', { questionId: String(q._id), correctAnswers: q.correctAnswers, answers: answers.map(a => ({ userId: objectId(a.userId), name: a.userId?.name, selectedAnswer: a.selectedAnswer, correct: a.isCorrect, score: a.scoreAwarded, responseTimeMs: a.responseTimeMs })) });
      await broadcast(room);
    } catch (error) { console.error('close question:', error); }
  }
  async function finishRoom(room) {
    room = await Room.findOneAndUpdate({ _id: room._id, roomStatus: { $ne: 'COMPLETED' } }, { $set: { roomStatus: 'COMPLETED', questionClosed: true, completedAt: new Date() } }, { new: true });
    if (!room) return;
    clearTimeout(timers.get(objectId(room._id))); timers.delete(objectId(room._id));
    const board = leaderboard(room.participants); const quiz = await Quiz.findById(room.quizId).lean();
    const results = await Promise.all(board.map(async (p) => {
      const answers = await Answer.find({ roomId: room._id, userId: p.id }); const correct = answers.filter(a => a.isCorrect).length;
      return { roomId: room._id, quizId: room.quizId, userId: p.id, finalScore: p.score, rank: p.rank, accuracy: answers.length ? Math.round(correct / answers.length * 100) : 0, averageResponseTime: answers.length ? Math.round(answers.reduce((s, a) => s + a.responseTimeMs, 0) / answers.length) : 0, completedAt: room.completedAt };
    }));
    if (results.length) await QuizResult.bulkWrite(results.map(r => ({ updateOne: { filter: { roomId: r.roomId, userId: r.userId }, update: { $set: r }, upsert: true } })));
    io.to(roomChannel(room.roomCode)).emit('game:completed', { room: room.roomCode, quiz: quiz.title, leaderboard: board, winner: board[0] || null });
    await broadcast(room);
  }
  async function advance(room) {
    const quiz = await Quiz.findById(room.quizId).lean();
    if (room.currentQuestionIndex + 1 >= quiz.questions.length) return finishRoom(room);
    const nextIndex = room.currentQuestionIndex + 1; const q = quiz.questions[nextIndex]; const startedAt = new Date(); const endsAt = new Date(startedAt.getTime() + q.timeLimit * 1000);
    const expectedClosed = room.currentQuestionIndex >= 0;
    const nextRoom = await Room.findOneAndUpdate({ _id: room._id, roomStatus: 'IN_PROGRESS', currentQuestionIndex: room.currentQuestionIndex, questionClosed: expectedClosed }, { $set: { currentQuestionIndex: nextIndex, questionClosed: false, questionStartedAt: startedAt, questionEndsAt: endsAt } }, { new: true });
    if (!nextRoom) return;
    io.to(roomChannel(nextRoom.roomCode)).emit('question:started', { questionIndex: nextIndex, questionCount: quiz.questions.length, question: safeQuestion(q), startedAt: startedAt.getTime(), endsAt: endsAt.getTime() });
    await broadcast(nextRoom); await scheduleQuestion(nextRoom);
  }
  function ackError(ack, error) { const response = { error: error?.message || 'Request failed.' }; if (typeof ack === 'function') ack(response); return response; }
  function on(socket, event, handler) {
    socket.on(event, async (payload = {}, ack) => {
      try { const result = await handler(payload); if (typeof ack === 'function') ack(result || { ok: true }); }
      catch (error) { if (typeof ack === 'function') ack(ackError(ack, error)); else socket.emit('operation:error', { event, error: error.message }); }
    });
  }
  async function findRoom(code, withPassword = false) { return Room.findOne({ roomCode: String(code || '').toUpperCase() }).select(withPassword ? '+passwordHash' : ''); }
  async function requireMember(socket, { host = false, participant = false } = {}) {
    const room = await findRoom(socket.data.roomCode);
    if (!room) throw new Error('Room not found.');
    if (host && !isHost(room, socketUser(socket).id)) throw new Error('Only the host can do that.');
    if (participant && (socket.data.spectator || !room.participants.some(p => objectId(p.userId) === objectId(socketUser(socket).id) && !p.isHost))) throw new Error('Participants only.');
    if (!room.participants.some(p => objectId(p.userId) === objectId(socketUser(socket).id)) && !room.spectators.some(id => objectId(id) === objectId(socketUser(socket).id))) throw new Error('Join this room first.');
    return room;
  }

  io.on('connection', socket => {
    socket.data.user = socket.handshake.user;
    const user = socketUser(socket);
    on(socket, 'room:create', async payload => {
      const input = createRoomSchema.parse(payload); const quiz = await Quiz.findById(input.quizId);
      if (!quiz || objectId(quiz.hostId) !== objectId(user.id)) throw new Error('Quiz not found or you are not its host.');
      if (!quiz.questions.length) throw new Error('Add at least one question first.');
      let code; for (let n = 0; n < 12; n++) { code = roomCode(); if (!(await Room.exists({ roomCode: code }))) break; code = null; }
      if (!code) throw new Error('Could not allocate a room code. Try again.');
      const room = await Room.create({ roomCode: code, quizId: quiz._id, hostId: user.id, visibility: input.visibility, passwordHash: input.password ? await bcrypt.hash(input.password, 10) : null, maxParticipants: input.maxParticipants, participants: [{ userId: user.id, name: user.name, isHost: true, connected: true }] });
      socket.data.roomCode = code; socket.join(roomChannel(code)); await broadcast(room); return { code, role: 'host', roomId: String(room._id) };
    });
    async function join(payload, spectator) {
      const input = joinSchema.parse(payload); let room = await findRoom(input.code, true);
      if (!room) throw new Error('Room not found. Check the code and try again.');
      if (room.roomStatus === 'COMPLETED') throw new Error('This game has ended.');
      if (room.passwordHash && !(await bcrypt.compare(input.password || '', room.passwordHash))) throw new Error('Room password is incorrect.');
      if (spectator && room.participants.some(p => objectId(p.userId) === objectId(user.id))) throw new Error('You are already in this room as a player.');
      if (spectator) {
        await Room.updateOne({ _id: room._id, roomStatus: { $ne: 'COMPLETED' } }, { $addToSet: { spectators: user.id } });
      } else if (!room.participants.some(p => objectId(p.userId) === objectId(user.id))) {
        if (room.roomStatus !== 'WAITING') throw new Error('This quiz has already started. Join as a spectator instead.');
        const joined = await Room.findOneAndUpdate({ _id: room._id, roomStatus: 'WAITING', 'participants.userId': { $ne: user.id }, $expr: { $lt: [{ $size: '$participants' }, '$maxParticipants'] } }, { $push: { participants: { userId: user.id, name: user.name, connected: true, isHost: false, lastSeen: new Date() } } }, { new: true });
        if (!joined) {
          const latest = await Room.findById(room._id);
          if (latest?.participants.some(p => objectId(p.userId) === objectId(user.id))) room = latest;
          else if (latest?.roomStatus !== 'WAITING') throw new Error('This quiz has already started. Join as a spectator instead.');
          else throw new Error('This room is full.');
        } else room = joined;
      }
      if (!spectator) {
        await Room.updateOne({ _id: room._id }, { $pull: { spectators: user.id } });
        await Room.updateOne({ _id: room._id, roomStatus: { $ne: 'COMPLETED' }, 'participants.userId': user.id }, { $set: { 'participants.$.connected': true, 'participants.$.lastSeen': new Date() } });
      }
      room = await Room.findById(room._id);
      socket.data.roomCode = room.roomCode; socket.data.spectator = spectator; socket.join(roomChannel(room.roomCode));
      await broadcast(room); io.to(roomChannel(room.roomCode)).emit(spectator ? 'spectator:joined' : 'participant:joined', { id: user.id, name: user.name });
      return { room: await roomSnapshot(room, user.id), role: spectator ? 'spectator' : (isHost(room, user.id) ? 'host' : 'participant') };
    }
    on(socket, 'room:join', payload => join(payload, false));
    on(socket, 'room:spectate', payload => join(payload, true));
    on(socket, 'room:reconnect', async payload => {
      const input = joinSchema.parse(payload); const room = await findRoom(input.code, true);
      if (!room) throw new Error('Room not found.');
      if (room.passwordHash && !(await bcrypt.compare(input.password || '', room.passwordHash))) throw new Error('Room password is incorrect.');
      const player = room.participants.find(p => objectId(p.userId) === objectId(user.id));
      const spectator = room.spectators.some(id => objectId(id) === objectId(user.id));
      if (!player && !spectator) throw new Error('This account was not in the room.');
      if (player) { await Room.updateOne({ _id: room._id, 'participants.userId': user.id }, { $set: { 'participants.$.connected': true, 'participants.$.lastSeen': new Date() } }); room = await Room.findById(room._id); }
      socket.data.roomCode = room.roomCode; socket.data.spectator = !player; socket.join(roomChannel(room.roomCode));
      return { room: await roomSnapshot(room, user.id), role: player?.isHost ? 'host' : (player ? 'participant' : 'spectator') };
    });
    on(socket, 'room:leave', async () => {
      const room = await findRoom(socket.data.roomCode); if (!room) return;
      if (isHost(room, user.id)) await Room.updateOne({ _id: room._id, 'participants.userId': user.id }, { $set: { 'participants.$.connected': false, 'participants.$.lastSeen': new Date() } });
      else if (!socket.data.spectator) await Room.updateOne({ _id: room._id }, { $pull: { participants: { userId: user.id } } });
      if (socket.data.spectator) await Room.updateOne({ _id: room._id }, { $pull: { spectators: user.id } });
      socket.leave(roomChannel(room.roomCode)); await broadcast(await Room.findById(room._id)); return { ok: true };
    });
    on(socket, 'game:start', async () => {
      const room = await requireMember(socket, { host: true });
      if (room.roomStatus !== 'WAITING') throw new Error('This quiz cannot be started now.');
      const started = await Room.findOneAndUpdate({ _id: room._id, roomStatus: 'WAITING' }, { $set: { roomStatus: 'IN_PROGRESS', currentQuestionIndex: -1, questionClosed: false } }, { new: true });
      if (!started) throw new Error('This quiz has already started.');
      io.to(roomChannel(started.roomCode)).emit('game:started', { code: started.roomCode }); await advance(started); return { ok: true };
    });
    on(socket, 'answer:submit', async payload => {
      const room = await requireMember(socket, { participant: true });
      if (room.roomStatus !== 'IN_PROGRESS' || room.questionClosed) throw new Error('There is no open question.');
      if (Date.now() > room.questionEndsAt.getTime()) { await closeQuestion(room._id); throw new Error('Time is up.'); }
      const quiz = await Quiz.findById(room.quizId).lean(); const q = quiz.questions[room.currentQuestionIndex];
      const selected = Array.isArray(payload.selectedAnswer) ? payload.selectedAnswer : [payload.selectedAnswer];
      if (!selected.length || selected.some(v => !Number.isInteger(Number(v)) || Number(v) < 0 || Number(v) >= q.options.length)) throw new Error('Choose a valid answer.');
      const elapsed = Date.now() - room.questionStartedAt.getTime();
      const evaluation = evaluateAnswer(selected, q.correctAnswers, q, elapsed, quiz.settings.speedBonus, quiz.settings.negativeMarking);
      let answer;
      try { answer = await Answer.create({ roomId: room._id, quizId: quiz._id, questionId: q._id, userId: user.id, selectedAnswer: evaluation.selected, submittedAt: new Date(), responseTimeMs: elapsed, isCorrect: evaluation.correct, scoreAwarded: evaluation.points }); }
      catch (error) { if (error?.code === 11000) throw new Error('Your answer is already locked in.'); throw error; }
      const updated = await Room.updateOne({ _id: room._id, roomStatus: 'IN_PROGRESS', questionClosed: false, 'participants.userId': user.id }, { $inc: { 'participants.$.score': evaluation.points } });
      if (!updated.matchedCount) { await Answer.deleteOne({ _id: answer._id }); throw new Error('The question closed before your answer could be scored.'); }
      const latestRoom = await Room.findById(room._id);
      socket.emit('answer:accepted', { questionId: String(q._id), scoreAwarded: evaluation.points });
      await broadcast(latestRoom); await emitProgress(latestRoom);
      const activePlayers = latestRoom.participants.filter(p => !p.isHost && p.connected);
      const received = await Answer.countDocuments({ roomId: room._id, questionId: q._id });
      if (activePlayers.length && received >= activePlayers.length) await closeQuestion(latestRoom._id);
      return { ok: true, scoreAwarded: evaluation.points, answerId: String(answer._id) };
    });
    on(socket, 'game:pause', async () => {
      const room = await requireMember(socket, { host: true }); if (room.roomStatus !== 'IN_PROGRESS') throw new Error('The game is not running.');
      room.pausedRemainingMs = Math.max(0, room.questionEndsAt.getTime() - Date.now()); room.roomStatus = 'PAUSED'; await room.save(); clearTimeout(timers.get(objectId(room._id))); await releaseTimerLease(room);
      io.to(roomChannel(room.roomCode)).emit('game:paused', { remainingMs: room.pausedRemainingMs }); await broadcast(room); return { ok: true };
    });
    on(socket, 'game:resume', async () => {
      const room = await requireMember(socket, { host: true }); if (room.roomStatus !== 'PAUSED') throw new Error('The game is not paused.');
      room.roomStatus = 'IN_PROGRESS'; room.questionStartedAt = new Date(Date.now() - ((await Quiz.findById(room.quizId)).questions[room.currentQuestionIndex].timeLimit * 1000 - room.pausedRemainingMs)); room.questionEndsAt = new Date(Date.now() + room.pausedRemainingMs); room.pausedRemainingMs = null; await room.save();
      io.to(roomChannel(room.roomCode)).emit('game:resumed', { endsAt: room.questionEndsAt.getTime() }); await scheduleQuestion(room); await broadcast(room); return { ok: true };
    });
    on(socket, 'game:next', async () => { const room = await requireMember(socket, { host: true }); if (room.roomStatus !== 'IN_PROGRESS' || !room.questionClosed) throw new Error('Close the current question first.'); await advance(room); return { ok: true }; });
    on(socket, 'game:skip', async () => { const room = await requireMember(socket, { host: true }); if (room.roomStatus !== 'IN_PROGRESS') throw new Error('The game is not running.'); room.questionClosed = true; await room.save(); io.to(roomChannel(room.roomCode)).emit('question:skipped', { questionIndex: room.currentQuestionIndex }); await advance(room); return { ok: true }; });
    on(socket, 'game:end', async () => { const room = await requireMember(socket, { host: true }); await finishRoom(room); return { ok: true }; });
    on(socket, 'participant:remove', async payload => {
      const room = await requireMember(socket, { host: true }); const target = String(payload.userId || '');
      if (target === objectId(room.hostId)) throw new Error('The host cannot remove themselves.');
      const updatedRoom = await Room.findByIdAndUpdate(room._id, { $pull: { participants: { userId: target } } }, { new: true });
      for (const s of io.sockets.sockets.values()) if (s.data.roomCode === room.roomCode && objectId(s.data.user.id) === target) { s.emit('participant:removed', { room: room.roomCode }); s.leave(roomChannel(room.roomCode)); s.data.roomCode = null; }
      await broadcast(updatedRoom); return { ok: true };
    });
    socket.on('disconnect', async () => {
      const code = socket.data.roomCode; if (!code) return;
      try {
        const anotherSocket = [...io.sockets.sockets.values()].some(other => other.id !== socket.id && other.connected && other.data.roomCode === code && objectId(other.data.user?.id) === objectId(user.id));
        if (anotherSocket) return;
        const room = await findRoom(code); const player = room?.participants.find(p => objectId(p.userId) === objectId(user.id));
        if (player) { await Room.updateOne({ _id: room._id, 'participants.userId': user.id }, { $set: { 'participants.$.connected': false, 'participants.$.lastSeen': new Date() } }); await broadcast(await Room.findById(room._id)); }
      } catch (error) { console.error('disconnect update:', error); }
    });
  });

  async function recoverTimers() {
    const rooms = await Room.find({ roomStatus: 'IN_PROGRESS', questionClosed: false, questionEndsAt: { $ne: null } });
    for (const room of rooms) await scheduleQuestion(room);
    return rooms.length;
  }
  return { recoverTimers };
}

module.exports = { createGameSocket };
