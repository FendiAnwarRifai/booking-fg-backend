const jwt = require('jsonwebtoken');
const { omit } = require('lodash');
const env = require('../config/env');
const { User } = require('../models');
const { AppError } = require('./error');

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      return next(new AppError('Sesi tidak ditemukan. Silakan login terlebih dahulu.', 401));
    }

    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch (_err) {
      return next(
        new AppError('Token tidak valid atau telah kedaluwarsa. Silakan login ulang.', 401)
      );
    }

    const userRecord = await User.findByPk(payload.sub, {
      attributes: { exclude: ['password_hash'] },
    });

    if (!userRecord || !userRecord.is_active) {
      return next(new AppError('Akun tidak ditemukan atau telah dinonaktifkan.', 401));
    }

    req.user = omit(userRecord.get({ plain: true }), ['password_hash']);
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Akses ditolak. Silakan login terlebih dahulu.', 401));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError('Anda tidak memiliki izin untuk mengakses fitur ini.', 403));
    }
    return next();
  };
}

function signDownloadToken({ userId, role, bookingId, purpose }) {
  return jwt.sign({ sub: userId, role, bookingId, purpose }, env.jwtSecret, {
    expiresIn: '60s',
  });
}

/**
 * Allows either standard Bearer JWT OR a short-lived signed ?dl_token= query token
 * scoped to a specific booking & purpose (so direct browser / IDM downloads work cleanly).
 */
function requireAuthOrDownloadToken({ role, purpose }) {
  return async (req, res, next) => {
    const dlToken = typeof req.query.dl_token === 'string' ? req.query.dl_token.trim() : '';
    if (dlToken) {
      try {
        const payload = jwt.verify(dlToken, env.jwtSecret);
        if (
          payload.purpose !== purpose ||
          payload.role !== role ||
          payload.bookingId !== req.params.id
        ) {
          return next(new AppError('Token unduhan tidak valid untuk invoice ini.', 403));
        }
        const userRecord = await User.findByPk(payload.sub, {
          attributes: { exclude: ['password_hash'] },
        });
        if (!userRecord || !userRecord.is_active || userRecord.role !== role) {
          return next(new AppError('Akun tidak ditemukan atau tidak memiliki akses.', 401));
        }
        req.user = omit(userRecord.get({ plain: true }), ['password_hash']);
        return next();
      } catch (_err) {
        return next(new AppError('Tautan unduhan sudah kedaluwarsa. Silakan klik ulang.', 401));
      }
    }

    return requireAuth(req, res, (err) => {
      if (err) return next(err);
      return requireRole(role)(req, res, next);
    });
  };
}

module.exports = {
  requireAuth,
  requireRole,
  signDownloadToken,
  requireAuthOrDownloadToken,
};
