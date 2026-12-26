const { Router } = require('express');
const { z } = require('zod');
const Quiz = require('../models/Quiz');
const { requireAuth } = require('../middleware/auth');

const router = Router();
const questionSchema = z.object({
  questionText: z.string().trim().min(1).max(500), questionType: z.enum(['single', 'multiple', 'boolean', 'image']).default('single'),
  options: z.array(z.string().trim().min(1).max(160)).min(2).max(8), correctAnswers: z.array(z.number().int().min(0)).min(1),
  timeLimit: z.number().int().min(5).max(180).default(20), marks: z.number().int().min(1).max(10000).default(1000),
  negativeMarks: z.number().int().min(0).max(10000).default(0), imageUrl: z.string().url().or(z.literal('')).default('')
}).superRefine((q, ctx) => {
  if (q.correctAnswers.some(i => i >= q.options.length)) ctx.addIssue({ code: 'custom', message: 'Correct answer is outside the options.', path: ['correctAnswers'] });
  if (q.questionType === 'single' && q.correctAnswers.length !== 1) ctx.addIssue({ code: 'custom', message: 'Single choice needs one correct answer.', path: ['correctAnswers'] });
  if (q.questionType === 'boolean' && q.options.length !== 2) ctx.addIssue({ code: 'custom', message: 'True/false questions need two options.', path: ['options'] });
});
const quizSchema = z.object({ title: z.string().trim().min(2).max(100), description: z.string().trim().max(500).default(''), questions: z.array(questionSchema).min(1), visibility: z.enum(['public', 'private']).default('private'), settings: z.object({ negativeMarking: z.boolean().default(false), speedBonus: z.boolean().default(true) }).default({}) });

router.use(requireAuth);
router.get('/', async (req, res, next) => { try { const items = await Quiz.find({ hostId: req.user.sub }).sort({ updatedAt: -1 }); return res.json({ quizzes: items }); } catch (e) { return next(e); } });
router.post('/', async (req, res, next) => {
  try { const input = quizSchema.parse(req.body); const quiz = await Quiz.create({ ...input, hostId: req.user.sub }); return res.status(201).json({ quiz }); }
  catch (e) { return next(e); }
});
router.get('/:id', async (req, res, next) => {
  try { const quiz = await Quiz.findOne({ _id: req.params.id, hostId: req.user.sub }); if (!quiz) return res.status(404).json({ error: 'Quiz not found.' }); return res.json({ quiz }); }
  catch (e) { return next(e); }
});
router.put('/:id', async (req, res, next) => {
  try { const input = quizSchema.parse(req.body); const quiz = await Quiz.findOneAndUpdate({ _id: req.params.id, hostId: req.user.sub }, input, { new: true, runValidators: true }); if (!quiz) return res.status(404).json({ error: 'Quiz not found.' }); return res.json({ quiz }); }
  catch (e) { return next(e); }
});
router.delete('/:id', async (req, res, next) => { try { const result = await Quiz.deleteOne({ _id: req.params.id, hostId: req.user.sub }); if (!result.deletedCount) return res.status(404).json({ error: 'Quiz not found.' }); return res.status(204).end(); } catch (e) { return next(e); } });

module.exports = router;
