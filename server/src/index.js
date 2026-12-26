require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const http = require('http');
const { Server } = require('socket.io');
const { createClient } = require('redis');
const { createAdapter } = require('@socket.io/redis-adapter');
const { createApp } = require('./app');
const { connectDatabase } = require('./config/db');
const { verifyToken } = require('./middleware/auth');
const { createGameSocket } = require('./socket/game');

async function start() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('Set a JWT_SECRET of at least 32 characters.');
  await connectDatabase();
  const clientDist = require('path').resolve(__dirname, '../../client/dist');
  const app = createApp({ clientDist: process.env.NODE_ENV === 'production' ? clientDist : null });
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(',').map(origin => origin.trim()) : true, credentials: true }, maxHttpBufferSize: 1e6, pingInterval: 25000, pingTimeout: 20000 });
  io.use((socket, next) => {
    try { socket.handshake.user = verifyToken(socket.handshake.auth?.token); next(); }
    catch { next(new Error('Authentication required. Please sign in again.')); }
  });
  let redis = null;
  if (process.env.REDIS_URL) {
    const pub = createClient({ url: process.env.REDIS_URL }); const sub = pub.duplicate();
    pub.on('error', e => console.error('Redis publisher:', e.message)); sub.on('error', e => console.error('Redis subscriber:', e.message));
    await Promise.all([pub.connect(), sub.connect()]);
    io.adapter(createAdapter(pub, sub)); redis = pub;
  }
  const game = createGameSocket(io, redis);
  await game.recoverTimers();
  const port = Number(process.env.PORT || 3000);
  await new Promise(resolve => server.listen(port, '0.0.0.0', resolve));
  console.log(`Quizclub API and Socket.IO listening on port ${port}`);
  const shutdown = async () => { await new Promise(resolve => io.close(resolve)); if (redis?.isReady) await redis.quit(); process.exit(0); };
  process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
}
if (require.main === module) start().catch(error => { console.error(error); process.exit(1); });
module.exports = { start };
