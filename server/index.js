import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { Server as SocketIOServer } from 'socket.io';
import { config, getCurfewStatus } from './config.js';
import { initDb, getDbMode } from './db/index.js';
import { runMigrations } from './db/schema.js';
import { initEphemeralStore, getStoreMode } from './store/ephemeralStore.js';
import authRoutes from './routes/auth.js';
import chatRoutes from './routes/chat.js';
import cabRoutes from './routes/cab.js';
import connectRoutes from './routes/connect.js';
import foodRoutes from './routes/food.js';
import adminRoutes from './routes/admin.js';
import { requireAuth } from './middleware/auth.js';
import { queryOne } from './db/index.js';
import { attachChatSocket } from './socket/chatSocket.js';
import { startCleanupScheduler } from './jobs/cleanup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

async function bootstrap() {
  await initDb();
  await runMigrations();
  await initEphemeralStore();

  const app = express();
  const server = http.createServer(app);

  const corsOrigin = config.isDev ? config.clientOrigin : (process.env.CLIENT_ORIGIN || true);

  app.set('trust proxy', 1);
  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());

  const io = new SocketIOServer(server, {
    cors: {
      origin: corsOrigin,
      credentials: true,
    },
  });
  app.set('io', io);

  attachChatSocket(io, app);
  startCleanupScheduler(io);

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      db: getDbMode(),
      store: getStoreMode(),
      curfew: getCurfewStatus(),
    });
  });

  // Feature API routes
  app.use('/api/auth', authRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/cab', cabRoutes);
  app.use('/api/connect', connectRoutes);
  app.use('/api/food', foodRoutes);
  app.use('/api/admin', adminRoutes);

  // Pending action badge counts for Cab & Food tabs
  app.get('/api/badges', requireAuth, async (req, res, next) => {
    try {
      const uid = req.user.id;
      const [cabPending, foodPending] = await Promise.all([
        queryOne(
          `SELECT COUNT(*) AS cnt FROM cab_requests cr
           JOIN cab_cards c ON c.id = cr.cab_id
           WHERE c.creator_id = $1 AND c.status = 'open' AND cr.status = 'pending'`,
          [uid]
        ),
        queryOne(
          `SELECT COUNT(*) AS cnt FROM food_orders fo
           JOIN food_stalls fs ON fs.id = fo.stall_id
           WHERE fs.seller_id = $1 AND fo.status = 'pending'`,
          [uid]
        ),
      ]);
      res.json({
        cab: Number(cabPending?.cnt || 0),
        food: Number(foodPending?.cnt || 0),
      });
    } catch (err) {
      next(err);
    }
  });

  // Serve production Vite build from the same server if dist/ exists (unified single-deploy ready!)
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Centralized error handler
  app.use((err, req, res, _next) => {
    console.error('[API Error]', err);
    res.status(err.status || 500).json({
      error: err.message || 'Something went wrong on the server.',
    });
  });

  server.listen(config.port, () => {
    console.log(`\n🌙 Curfew server running on http://localhost:${config.port}`);
    console.log(`   DB: ${getDbMode()} | Ephemeral Store: ${getStoreMode()} | Domain: ${config.allowedEmailDomain}\n`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Curfew server:', err);
  process.exit(1);
});
