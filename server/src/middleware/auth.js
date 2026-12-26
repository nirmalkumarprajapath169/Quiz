const jwt = require('jsonwebtoken');

function tokenFromHeader(header = '') { return header.startsWith('Bearer ') ? header.slice(7) : null; }
function verifyToken(token) {
  if (!token || !process.env.JWT_SECRET) throw new Error('Authentication required');
  return jwt.verify(token, process.env.JWT_SECRET, { issuer: 'quizclub' });
}
function requireAuth(req, res, next) {
  try { req.user = verifyToken(tokenFromHeader(req.headers.authorization)); next(); }
  catch { res.status(401).json({ error: 'Please log in to continue.' }); }
}

module.exports = { requireAuth, verifyToken, tokenFromHeader };
