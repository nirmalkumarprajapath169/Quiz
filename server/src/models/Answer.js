const mongoose = require('mongoose');

const answerSchema = new mongoose.Schema({
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', required: true },
  quizId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quiz', required: true },
  questionId: { type: mongoose.Schema.Types.ObjectId, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  selectedAnswer: { type: [Number], required: true }, submittedAt: { type: Date, required: true },
  responseTimeMs: { type: Number, required: true }, isCorrect: { type: Boolean, required: true }, scoreAwarded: { type: Number, required: true }
}, { timestamps: true });
answerSchema.index({ roomId: 1, questionId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('Answer', answerSchema);
