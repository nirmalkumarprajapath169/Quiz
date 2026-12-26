const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema({
  questionText: { type: String, required: true, trim: true, maxlength: 500 },
  questionType: { type: String, enum: ['single', 'multiple', 'boolean', 'image'], default: 'single' },
  options: { type: [String], default: [] },
  correctAnswers: { type: [Number], required: true },
  timeLimit: { type: Number, min: 5, max: 180, default: 20 },
  marks: { type: Number, min: 1, max: 10000, default: 1000 },
  negativeMarks: { type: Number, min: 0, max: 10000, default: 0 },
  imageUrl: { type: String, default: '' }
}, { _id: true });

const quizSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, trim: true, maxlength: 500, default: '' },
  hostId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  questions: { type: [questionSchema], validate: v => v.length > 0 },
  settings: { negativeMarking: { type: Boolean, default: false }, speedBonus: { type: Boolean, default: true } },
  visibility: { type: String, enum: ['public', 'private'], default: 'private' },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.model('Quiz', quizSchema);
