const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const expressStatic = express.static;
const { ZodError } = require('zod');
const authRoutes = require('./routes/auth');
const quizRoutes = require('./routes/quizzes');
const roomRoutes = require('./routes/rooms');

function createApp({ clientDist } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'], imgSrc: ["'self'", 'https:', 'data:'], connectSrc: ["'self'", 'https:', 'wss:', 'ws:'], objectSrc: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"] } }
  }));
  app.use(cors({ origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(',').map(origin => origin.trim()) : true, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use('/api/auth', rateLimit({ windowMs: 15 * 60_000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes);
  app.use('/api/quizzes', quizRoutes);
  app.use('/api/rooms', roomRoutes);
  if (clientDist) app.use(expressStatic(clientDist));
  app.get(/.*/, (req, res) => {
    if (clientDist && !req.path.startsWith('/api/')) return res.sendFile(require('path').join(clientDist, 'index.html'));
    return res.status(404).json({ error: `Route ${req.path} not found.` });
  });
  app.use((error, _req, res, _next) => {
    if (error instanceof ZodError) return res.status(400).json({ error: error.issues[0]?.message || 'Invalid request.' });
    if (error?.name === 'ValidationError') return res.status(400).json({ error: error.message });
    if (error?.name === 'CastError') return res.status(400).json({ error: 'Invalid resource id.' });
    if (error?.code === 11000) return res.status(409).json({ error: 'That value is already in use.' });
    console.error(error);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}

module.exports = { createApp };
