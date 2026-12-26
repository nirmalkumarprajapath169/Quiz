const mongoose = require('mongoose');

const playerSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true }, score: { type: Number, default: 0 },
  connected: { type: Boolean, default: false }, lastSeen: { type: Date, default: Date.now },
  isHost: { type: Boolean, default: false }
}, { _id: false });
const roomSchema = new mongoose.Schema({
  roomCode: { type: String, required: true, unique: true, index: true, uppercase: true },
  quizId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quiz', required: true, index: true },
  hostId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  participants: { type: [playerSchema], default: [] },
  spectators: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  roomStatus: { type: String, enum: ['WAITING', 'IN_PROGRESS', 'PAUSED', 'COMPLETED'], default: 'WAITING', index: true },
  visibility: { type: String, enum: ['public', 'private'], default: 'private' },
  passwordHash: { type: String, select: false, default: null },
  maxParticipants: { type: Number, min: 2, max: 100, default: 32 },
  currentQuestionIndex: { type: Number, default: -1 },
  questionClosed: { type: Boolean, default: false },
  questionStartedAt: { type: Date, default: null }, questionEndsAt: { type: Date, default: null },
  pausedRemainingMs: { type: Number, default: null },
  createdAt: { type: Date, default: Date.now }, completedAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('Room', roomSchema);
