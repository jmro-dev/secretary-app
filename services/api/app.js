const path = require('path');
const dotenv = require('dotenv');
dotenv.config({ path: path.join(__dirname, '../.env') });
dotenv.config({ path: path.join(__dirname, '.env') });

const Sentry = require('@sentry/node');
if (process.env.SENTRY_DSN) {
    try {
        Sentry.init({
            dsn: process.env.SENTRY_DSN,
            environment: process.env.NODE_ENV || 'development',
            tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.2 : 1.0,
        });
    } catch (err) {
        console.warn('[Sentry] Initialization skipped:', err.message);
    }
}

const express = require('express');
const cors = require('cors');
const logger = require('./utils/core/logger');
const db = require('./db');
const systemSettingsRepository = require('./repositories/system/systemSettingsRepository');
const { safeJsonReplacer } = require('./utils/system/safeJson');

const authRoutes = require('./routes/user/authRoutes');
const institutionRoutes = require('./routes/core/institutionRoutes');

const morgan = require('morgan');
const { rateLimit } = require('express-rate-limit');

// Define Global Rate Limiter (satisfies CodeQL js/missing-rate-limiting)
const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 5000, // Increased to 5000 to avoid blocking during development/intense use
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again later.' }
});

// Register Event Listeners
require('./listeners/appointmentListeners');

const { initScheduler } = require('./utils/system/scheduler');
const backgroundJobsEnabled = process.env.ENABLE_BACKGROUND_JOBS !== 'false';

const app = express();
app.set('trust proxy', 1);
app.set('json replacer', safeJsonReplacer);

// Apply Security Middlewares
app.use(globalLimiter);
// Professional HTTP Logging
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// Run background jobs in one backend only when multiple versions share a database.
if (backgroundJobsEnabled) {
    initScheduler();
} else {
    logger.info('Background jobs disabled by ENABLE_BACKGROUND_JOBS=false');
}

const PORT = process.env.PORT || 5000;

const { buildCorsOptions } = require('./utils/core/corsOptions');
app.use(cors(buildCorsOptions()));
app.use(express.json());

// Health Check Endpoint for Monitoring/Docker
app.get('/api/health', (req, res) => {
    res.status(200).json({ status: 'OK', timestamp: new Date(), uptime: process.uptime() });
});

// Add bypass header for Cloudflare Tunnel and Auto-detect Staff IP
// Self-learning: Detect if staff is accessing via a LAN IP and update staff_base_url
let lastDetectedStaffIp = null;
app.use(async (req, res, next) => {
    res.setHeader('Bypass-Tunnel-Reminder', 'true');

    // Self-learning: Detect if staff is accessing via a LAN IP and update staff_base_url
    try {
        const host = req.get('host'); // e.g. "192.168.1.50:5000"
        if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1') && !host.endsWith('.trycloudflare.com')) {
            const ipPart = host.split(':')[0];
            // Check if it's a private IPv4 (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
            const isPrivate = /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/.test(ipPart);

            if (isPrivate) {
                const staffUrl = `http://${host}`;

                // Only update if different to avoid constant DB writes
                if (lastDetectedStaffIp !== staffUrl) {
                    lastDetectedStaffIp = staffUrl;
                    await systemSettingsRepository.upsert('staff_base_url', staffUrl);
                    logger.info(`🤖 Auto-detected Staff LAN IP: ${staffUrl}`);
                }
            }
        }
    } catch (err) {
        // Log and continue — IP detection must never block the request
        logger.error('Staff IP detection failed:', err);
    }

    next();
});

// SPA Fallback: Redirect common frontend routes to root for HashRouter compatibility
const frontendRoutes = ['/login', '/register', '/dashboard', '/patients', '/appointments', '/finances', '/p/register'];
app.get(frontendRoutes, (req, res) => {
    res.redirect('/#' + req.path);
});

// Extract Doctor Context from Headers
app.use((req, res, next) => {
    const doctorId = req.headers['x-doctor-id'];
    if (doctorId && doctorId !== 'undefined' && doctorId !== 'null' && doctorId !== '') {
        req.doctorId = doctorId;
    }
    next();
});

app.use('/api/auth', authRoutes);
app.use('/api/users', require('./routes/user/userRoutes'));
app.use('/api/appointments', require('./routes/appointments/appointmentRoutes'));
app.use('/api/consultorios', require('./routes/core/consultorioRoutes'));
app.use('/api/medical', require('./routes/medical/medicalRoutes'));
app.use('/api/whatsapp', require('./routes/communication/whatsappRoutes'));

const transactionRepository = require('./repositories/finance/transactionRepository');
const FinanceController = require('./controllers/finance/financeController');
const financeController = new FinanceController(transactionRepository);
const financeRoutes = require('./routes/finance/financeRoutes')(financeController);
app.use('/api/finances', financeRoutes);
app.use('/api/logs', require('./routes/system/logRoutes'));
app.use('/api/google', require('./routes/integrations/googleRoutes'));
app.use('/api/import', require('./routes/system/importRoutes'));
app.use('/api/settings', require('./routes/system/settingsRoutes'));
app.use('/api/knowledge', require('./routes/system/knowledgeRoutes'));
app.use('/api/insurances', require('./routes/core/insuranceRoutes'));
app.use('/api/holidays', require('./routes/appointments/holidayRoutes'));
app.use('/api/messages', require('./routes/communication/messageRoutes'));
app.use('/api/outreach', require('./routes/communication/outreachRoutes'));
app.use('/api/temp-access', require('./routes/system/tempAccessRoutes'));
app.use('/api/institutions', institutionRoutes);
app.use('/api/schedules', require('./routes/appointments/scheduleRoutes'));
app.use('/api/billing', require('./routes/finance/billingRoutes'));
app.use('/uploads', express.static('uploads'));

// Sentry Error Handler for Express
if (process.env.SENTRY_DSN) {
    Sentry.setupExpressErrorHandler(app);
}

// Centralized Global Error Handler (Linus Torvalds Architectural Invariant)
app.use(require('./utils/core/errorHandler'));

// Start server
const server = app.listen(PORT, '0.0.0.0', async () => {
    logger.info(`Server running on port ${PORT}`);
    try {
        await db.dbReady;
        const conn = await db.pool.getConnection();
        logger.info('Connected to MariaDB');

        // Identify and log connected database
        const dbInfo = await conn.query("SELECT DATABASE() as db, @@hostname as host");
        logger.info("!!! CONNECTED TO DB:", dbInfo[0]?.db);

        conn.release();


        // Start Google Sync Worker only in the backend designated to process shared jobs.
        if (backgroundJobsEnabled) {
            const { startSyncWorker } = require('./services/integrations/googleSyncService');
            startSyncWorker();
        }

        // AI Microservice Health Check (OpenAPI: GET /health)
        const { checkHealth } = require('./services/communication/aiMicroserviceClient');
        checkHealth().then(health => {
            if (health) {
                logger.info(`🤖 AI Microservice connected (status: ${health.status}, uptime: ${health.uptime}s)`);
            } else {
                logger.warn('⚠️ AI Microservice not reachable at startup. Fallback degraded mode active.');
            }
        }).catch(() => {
            logger.warn('⚠️ AI Microservice health check failed at startup.');
        });

        // Start WhatsApp Bridge (Go)
        // The bridge is now managed by docker-compose
        // const whatsappBridgeService = require('./services/communication/whatsappBridgeService');
        // whatsappBridgeService.init();



    } catch (err) {
        logger.error('Failed to connect to MariaDB:', err);
    }
});

// Graceful Shutdown Logic
const gracefulShutdown = async (signal) => {
    logger.info(`\n🛑 Received ${signal}. Shutting down gracefully...`);
    server.close(() => {
        logger.info('👋 HTTP server closed.');
        db.pool.end().then(() => {
            logger.info('💾 Database connections closed.');
            process.exit(0);
        }).catch((err) => {
            logger.error('Failed to close database connections:', err);
            process.exit(1);
        });
    });

    // Force shutdown after 10s
    setTimeout(() => {
        logger.error('⚠️ Could not close connections in time, forceful shutdown.');
        process.exit(1);
    }, 10000);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
