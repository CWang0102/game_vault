import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import authRoutes from './routes/auth.js';
import gamesRoutes from './routes/games.js';
import usersRoutes from './routes/users.js';
import igdbRoutes from './routes/igdb.js';
import { initDatabase, getDb } from './db/database.js';
import { runMigrations } from './db/migrate.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, '.env') });

const app = express();

// Trust X-Forwarded-For only from a local reverse proxy (nginx), so req.ip is
// the real client address and rate limits apply per client
app.set('trust proxy', 'loopback');

const PORT = process.env.PORT || 3001;
// Listen on loopback only by default; nginx (or the Vite dev proxy) fronts the app
const HOST = process.env.LISTEN_HOST || '127.0.0.1';
const isProduction = process.env.NODE_ENV === 'production';

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https://images.igdb.com"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));

// CORS configuration
const corsOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map(o => o.trim())
  : isProduction
    ? []
    : ['http://localhost:5173', 'http://localhost:3000'];

app.use(cors({
  origin: corsOrigins.length > 0 ? corsOrigins : undefined,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Rate limiting for auth routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 attempts per window
  message: { error: 'Too many attempts, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Global rate limiting
const globalLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 100, // 100 requests per minute
  message: { error: 'Too many requests, please slow down' },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use(globalLimiter);
app.use(cookieParser());
app.use(express.json());
app.use(morgan(isProduction ? 'combined' : 'dev'));

// Health check
app.get('/api/health', (req, res) => {
  try {
    const db = getDb();
    const rootUser = db.prepare("SELECT id FROM users WHERE role = 'root' LIMIT 1").get();
    // Only require root account setup in production
    const needsSetup = isProduction && !rootUser;
    res.json({ status: 'ok', timestamp: new Date().toISOString(), needsSetup });
  } catch {
    res.json({ status: 'ok', timestamp: new Date().toISOString(), needsSetup: false });
  }
});

// Routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/games', gamesRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/igdb', igdbRoutes);

// Serve static files in production
if (isProduction) {
  app.use(express.static(join(__dirname, '../client/dist')));
  app.get('*', (req, res) => {
    res.sendFile(join(__dirname, '../client/dist/index.html'));
  });
}

// Error handling
app.use(notFoundHandler);
app.use(errorHandler);

async function start() {
  await initDatabase();
  await runMigrations();

  app.listen(PORT, HOST, () => {
    console.log(`Game Vault server running on http://${HOST}:${PORT}`);
  });
}

start();
