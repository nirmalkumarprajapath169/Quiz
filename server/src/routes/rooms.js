const { Router } = require('express');
const { requireAuth } = require('../middleware/auth');
const Room = require('../models/Room');
const QuizResult = require('../models/QuizResult');
const Answer = require('../models/Answer');

const router = Router();
router.get('/public', async (_req, res, next) => {
  try {
    const rooms = await Room.find({ visibility: 'public', roomStatus: { $in: ['WAITING', 'IN_PROGRESS', 'PAUSED'] } }).populate('quizId', 'title description').select('roomCode roomStatus participants maxParticipants quizId createdAt');
    return res.json({ rooms });
  } catch (error) { return next(error); }
});
router.use(requireAuth);
router.get('/history', async (req, res, next) => {
  try {
    const results = await QuizResult.find({ userId: req.user.sub }).populate('quizId', 'title').sort({ completedAt: -1 }).limit(100);
    return res.json({ results });
  } catch (error) { return next(error); }
});
router.get('/analytics', async (req, res, next) => {
  try {
    const [results, hosted, answers] = await Promise.all([
      QuizResult.find({ userId: req.user.sub }).sort({ completedAt: 1 }).populate('quizId', 'title'),
      Room.countDocuments({ hostId: req.user.sub, roomStatus: 'COMPLETED' }),
      Answer.find({ userId: req.user.sub })
    ]);
    const wins = results.filter(r => r.rank === 1).length;
    const total = results.reduce((sum, r) => sum + r.finalScore, 0);
    const accurate = answers.filter(a => a.isCorrect).length;
    const timeline = results.map(r => ({ date: r.completedAt.toISOString().slice(0, 10), score: r.finalScore, quiz: r.quizId?.title || 'Quiz' }));
    return res.json({ stats: { played: results.length, hosted, averageScore: results.length ? Math.round(total / results.length) : 0, highestScore: Math.max(0, ...results.map(r => r.finalScore)), winRate: results.length ? Math.round(wins * 100 / results.length) : 0, accuracy: answers.length ? Math.round(accurate * 100 / answers.length) : 0, averageResponseTime: answers.length ? Math.round(answers.reduce((s, a) => s + a.responseTimeMs, 0) / answers.length) : 0 }, timeline, results: [...results].reverse().slice(0, 10) });
  } catch (error) { return next(error); }
});

module.exports = router;
