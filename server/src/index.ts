import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';

import authRoutes from './routes/auth';
import vehiclesRoutes from './routes/vehicles';
import availabilityRoutes from './routes/availability';
import bookingsRoutes from './routes/bookings';
import blockedDatesRoutes from './routes/blockedDates';
import maintenanceRoutes from './routes/maintenance';
import holidaysRoutes from './routes/holidays';
import usersRoutes from './routes/users';
import reportsRoutes from './routes/reports';
import notificationsRoutes from './routes/notifications';
import activityLogsRoutes from './routes/activityLogs';
import settingsRoutes from './routes/settings';
import campusRoutes from './routes/campusRoutes';
import driversRoutes from './routes/drivers';

import helmet from 'helmet';
import uploadRoutes, { handleAuthorizedFileDownload } from './routes/upload';
import { getJwtSecret } from './utils/jwt';
import { globalApiRateLimiter } from './middleware/rateLimiter';
import { ensureDatabaseInitialized } from './utils/initDb';
import { getAllowedEmailDomains } from './utils/emailDomainPolicy';
import { startApprovalReminderScheduler, runDueApprovalReminders } from './utils/reminderService';
import { isLiveEmailConfigured } from './utils/emailService';

// Validate JWT configuration
getJwtSecret();

const app = express();
const PORT = process.env.PORT || 5000;

// Reverse-Proxy support for accurate IP detection behind Nginx, Render, Cloudflare
app.set('trust proxy', 1);

// Security Layer: Helmet headers & disable tech stack leakage
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: false,
  })
);

// Production CORS origin restriction based on CLIENT_URL & host matching
const allowedOrigins = process.env.CLIENT_URL
  ? process.env.CLIENT_URL.split(',').map((url) => url.trim().replace(/\/$/, ''))
  : [];

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const normalizedOrigin = origin.replace(/\/$/, '');
    try {
      const { hostname } = new URL(origin);
      if (
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname.endsWith('.onrender.com') ||
        hostname.endsWith('.trycloudflare.com')
      ) {
        return callback(null, true);
      }
    } catch {
      return callback(new Error('Invalid CORS origin'));
    }
    if (allowedOrigins.length === 0 || allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${normalizedOrigin} is not allowed by CORS policy`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
};

app.use(cors(corsOptions));

// Input & Payload size limits
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Global API rate limiting
app.use('/api', globalApiRateLimiter);

// Protected file access for uploads
app.get('/uploads/:filename', handleAuthorizedFileDownload);
app.use('/api/upload', uploadRoutes);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/vehicles', vehiclesRoutes);
app.use('/api/halls', vehiclesRoutes); // Alias for backwards compatibility with hall queries
app.use('/api/availability', availabilityRoutes);
app.use('/api/bookings', bookingsRoutes);
app.use('/api/blocked-dates', blockedDatesRoutes);
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/holidays', holidaysRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/activity-logs', activityLogsRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/routes', campusRoutes);
app.use('/api/drivers', driversRoutes);

let lastPublicReminderTickMs = 0;

// Health Check & Free Cron Keep-Alive Reminder Tick
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'online',
    portal: 'Sri Sairam College of Engineering - Central Transport & Vehicle Reservation Portal',
    demoLoginEnabled: process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEMO_LOGIN === 'true',
    databasePersistent: /^postgres(ql)?:\/\//i.test(process.env.DATABASE_URL || ''),
    uploadsPersistent: true,
    allowedEmailDomains: getAllowedEmailDomains(),
    ...isLiveEmailConfigured(),
    timestamp: new Date().toISOString(),
    version: '2.0.0-PROD',
  });
});

// Lightweight endpoint for free cron services (e.g. cron-job.org) to wake Render & run due 24h/12h reminders
app.get('/api/reminders/tick', async (_req, res) => {
  const now = Date.now();
  if (now - lastPublicReminderTickMs < 2 * 60 * 1000) {
    res.json({ ok: true, throttled: true });
    return;
  }
  lastPublicReminderTickMs = now;
  const summary = await runDueApprovalReminders(now);
  res.json({ ok: true, ...summary });
});

// Serve React Client in Single-Host Production Mode
const possibleClientDistPaths = [
  path.join(__dirname, 'public'),
  path.resolve(__dirname, '../../client/dist'),
  path.resolve(process.cwd(), 'client/dist'),
  path.resolve(process.cwd(), '../client/dist'),
  path.resolve(__dirname, '../client/dist'),
];
const clientDistPath = possibleClientDistPaths.find((p) => fs.existsSync(p));

if (clientDistPath) {
  console.log(`[PRODUCTION] Serving React client static build from: ${clientDistPath}`);
  app.use(
    express.static(clientDistPath, {
      setHeaders: (res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      return next();
    }
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
} else {
  console.warn('[PRODUCTION WARNING] Client static build directory was not found. Please verify client build output.');
}

// Global Safe Error Boundary
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[SERVER UNHANDLED ERROR]:', err);
  const isDev = process.env.NODE_ENV !== 'production';
  res.status(err.status || 500).json({
    error: isDev
      ? (err.message || 'An unexpected internal error occurred.')
      : 'An unexpected institutional service error occurred. Please contact the campus transport desk.',
  });
});

const isTestEnv = process.env.NODE_ENV === 'test' || process.argv.some(arg => arg.includes('test'));
if (!isTestEnv) {
  app.listen(PORT, async () => {
    console.log(`[SSCE-FLEET] Central Transport Backend running on http://localhost:${PORT}`);
    await ensureDatabaseInitialized();
    startApprovalReminderScheduler();
  });
}

export { app };
export default app;
