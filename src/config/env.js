const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const cloudinaryCloudName = process.env.CLOUDINARY_CLOUD_NAME || '';
const cloudinaryApiKey = process.env.CLOUDINARY_API_KEY || '';
const cloudinaryApiSecret = process.env.CLOUDINARY_API_SECRET || '';
const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();

function resolveAuthMode() {
  const raw = (process.env.AUTH_MODE || '').trim().toLowerCase();
  if (raw === 'password' || raw === 'google' || raw === 'both') {
    return raw;
  }
  if (!raw && process.env.ENABLE_GOOGLE_LOGIN === 'true') {
    return 'google';
  }
  return 'password';
}

const authMode = resolveAuthMode();

function resolveTimeZone() {
  const raw = (process.env.APP_TZ || process.env.TZ || '').trim();
  // Vercel/AWS Lambda sets TZ=":UTC" by default (POSIX format rejected by Intl/dayjs)
  if (!raw || raw.startsWith(':')) {
    return 'Asia/Jakarta';
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: raw });
    return raw;
  } catch (_err) {
    return 'Asia/Jakarta';
  }
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isVercel: Boolean(process.env.VERCEL),
  port: parseInt(process.env.PORT || '4000', 10),
  databaseUrl:
    process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/photo_booking',
  dbSsl:
    process.env.DB_SSL === 'true' ||
    (process.env.DATABASE_URL || '').includes('supabase.co') ||
    (process.env.DATABASE_URL || '').includes('supabase.com'),
  jwtSecret: process.env.JWT_SECRET || 'dev_fallback_secret_change_me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  auth: {
    mode: authMode, // 'password' | 'google' | 'both'
    googleClientId,
    googleEnabled: (authMode === 'google' || authMode === 'both') && Boolean(googleClientId),
  },
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  adminUrl: process.env.ADMIN_URL || 'http://localhost:5174',
  serverPublicUrl: process.env.SERVER_PUBLIC_URL || 'http://localhost:4000',
  cloudinary: {
    enabled: Boolean(cloudinaryCloudName && cloudinaryApiKey && cloudinaryApiSecret),
    cloudName: cloudinaryCloudName,
    apiKey: cloudinaryApiKey,
    apiSecret: cloudinaryApiSecret,
    folder: process.env.CLOUDINARY_FOLDER || 'photo-booking',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT || '1025', 10),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  },
  mailFrom: process.env.MAIL_FROM || 'Studio Foto <no-reply@studio.test>',
  tz: resolveTimeZone(),
  autoSyncSchema: process.env.AUTO_SYNC_SCHEMA !== 'false',
};

module.exports = env;
