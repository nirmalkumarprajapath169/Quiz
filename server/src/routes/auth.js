const { Router } = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');

const router = Router();
const registerSchema = z.object({ name: z.string().trim().min(2).max(40), email: z.email().max(254), password: z.string().min(8).max(72) });
const loginSchema = z.object({ email: z.email(), password: z.string().min(1).max(72) });
function issueToken(user) {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not configured');
  return jwt.sign({ sub: user.id, name: user.name }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d', issuer: 'quizclub' });
}
const safeUser = user => ({ id: String(user._id), name: user.name, email: user.email, avatarColor: user.avatarColor });

router.post('/register', async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const email = input.email.toLowerCase();
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with that email already exists.' });
    const user = await User.create({ name: input.name, email, passwordHash: await bcrypt.hash(input.password, 12) });
    return res.status(201).json({ token: issueToken(user), user: safeUser(user) });
  } catch (error) { return next(error); }
});
router.post('/login', async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const user = await User.findOne({ email: input.email.toLowerCase() }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) return res.status(401).json({ error: 'Email or password is incorrect.' });
    return res.json({ token: issueToken(user), user: safeUser(user) });
  } catch (error) { return next(error); }
});
router.get('/me', requireAuth, async (req, res, next) => {
  try { const user = await User.findById(req.user.sub); if (!user) return res.status(401).json({ error: 'Account not found.' }); return res.json({ user: safeUser(user) }); }
  catch (error) { return next(error); }
});
router.patch('/me', requireAuth, async (req, res, next) => {
  try {
    const input = z.object({ name: z.string().trim().min(2).max(40).optional(), avatarColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional() }).parse(req.body);
    const user = await User.findByIdAndUpdate(req.user.sub, input, { new: true, runValidators: true });
    return res.json({ user: safeUser(user), token: issueToken(user) });
  } catch (error) { return next(error); }
});

module.exports = router;
