const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const env = require('./config/env');
const { apiRateLimiter } = require('./middlewares/rateLimit');
const { notFoundHandler, errorHandler } = require('./middlewares/error');
const databaseService = require('./services/database.service');

const authRoutes = require('./routes/auth.routes');
const publicRoutes = require('./routes/public.routes');
const clientRoutes = require('./routes/client.routes');
const adminRoutes = require('./routes/admin.routes');

const app = express();

const allowedOrigins = [env.clientUrl, env.adminUrl]
  .filter(Boolean)
  .flatMap((u) => u.split(',').map((s) => s.trim().replace(/\/+$/, '')));

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

app.use(
  cors({
    origin(origin, callback) {
      // Allow tools like curl/Postman (no origin) and configured frontend URLs
      const normalized = origin ? origin.replace(/\/+$/, '') : '';
      if (!origin || allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin tidak diizinkan oleh CORS: ${origin}`));
    },
    credentials: true,
    exposedHeaders: ['Content-Disposition', 'X-Filename'],
  })
);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Static uploads folder
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    data: { status: 'ok', time: new Date().toISOString() },
    message: 'API berjalan normal',
  });
});

// Rate limit on API routes
app.use('/api', apiRateLimiter);

// Auto-sync schema guard on cold start (non-destructive; skipped if AUTO_SYNC_SCHEMA=false)
app.use('/api', async (req, res, next) => {
  try {
    await databaseService.ensureSchemaReady();
    return next();
  } catch (err) {
    return next(err);
  }
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/bookings', clientRoutes);
app.use('/api/admin', adminRoutes);

// 404 & centralized error handler
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
