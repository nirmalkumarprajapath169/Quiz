const mongoose = require('mongoose');

const resultSchema = new mongoose.Schema({
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', required: true },
  quizId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quiz', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  finalScore: { type: Number, required: true }, rank: { type: Number, required: true },
  accuracy: { type: Number, default: 0 }, averageResponseTime: { type: Number, default: 0 },
  completedAt: { type: Date, default: Date.now }
}, { timestamps: true });
resultSchema.index({ roomId: 1, userId: 1 }, { unique: true });
resultSchema.index({ userId: 1, completedAt: -1 });

module.exports = mongoose.model('QuizResult', resultSchema);
