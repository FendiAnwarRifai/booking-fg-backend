const rateLimit = require('express-rate-limit');

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    message: 'Terlalu banyak percobaan login/registrasi. Coba lagi dalam 15 menit.',
  },
});

const apiRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    message: 'Terlalu banyak permintaan. Mohon tunggu sebentar.',
  },
});

module.exports = {
  authRateLimiter,
  apiRateLimiter,
};
