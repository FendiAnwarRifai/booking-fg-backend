const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const env = require('../config/env');
const { User, Op } = require('../models');
const { AppError } = require('../middlewares/error');
const { sanitizeUser, sendSuccess } = require('../utils/format');

let cachedOAuthClient = null;
function getOAuthClient() {
  if (!cachedOAuthClient && env.auth.googleClientId) {
    cachedOAuthClient = new OAuth2Client(env.auth.googleClientId);
  }
  return cachedOAuthClient;
}

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

async function getAuthConfig(req, res) {
  return sendSuccess(res, {
    auth_mode: env.auth.mode,
    google_enabled: env.auth.googleEnabled,
    google_client_id: env.auth.googleEnabled ? env.auth.googleClientId : null,
  });
}

async function register(req, res, next) {
  try {
    if (env.auth.mode === 'google') {
      throw new AppError('Pendaftaran akun client hanya menggunakan Google Sign-In.', 403);
    }

    const { name, email, phone, password } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const existing = await User.findOne({
      where: { email: { [Op.iLike]: normalizedEmail } },
      attributes: ['id'],
    });
    if (existing) {
      throw new AppError('Email sudah terdaftar. Silakan gunakan email lain atau login.', 409);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      phone: phone ? phone.trim() : null,
      password_hash: passwordHash,
      auth_provider: 'local',
      role: 'client',
    });

    const user = sanitizeUser(created.get({ plain: true }));
    const token = signToken(user);

    return sendSuccess(res, { user, token }, 'Registrasi berhasil', 201);
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password, role } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    if (env.auth.mode === 'google' && role === 'client') {
      throw new AppError('Login client hanya tersedia melalui Google Sign-In.', 403);
    }

    const userRecord = await User.findOne({
      where: { email: { [Op.iLike]: normalizedEmail } },
    });

    if (!userRecord) {
      throw new AppError('Email atau password salah.', 401);
    }

    if (env.auth.mode === 'google' && userRecord.role !== 'admin') {
      throw new AppError('Login client hanya tersedia melalui Google Sign-In.', 403);
    }

    if (!userRecord.is_active) {
      throw new AppError('Akun Anda telah dinonaktifkan. Hubungi administrator.', 403);
    }

    if (!userRecord.password_hash) {
      throw new AppError(
        'Akun ini terdaftar melalui Google. Silakan masuk menggunakan tombol Google.',
        400
      );
    }

    const valid = await bcrypt.compare(password, userRecord.password_hash);
    if (!valid) {
      throw new AppError('Email atau password salah.', 401);
    }

    if (role && userRecord.role !== role) {
      const msg =
        role === 'admin'
          ? 'Akun ini tidak memiliki akses ke panel Admin.'
          : 'Silakan gunakan akun client untuk login di halaman ini.';
      throw new AppError(msg, 403);
    }

    const safeUser = sanitizeUser(userRecord.get({ plain: true }));
    const token = signToken(safeUser);

    return sendSuccess(res, { user: safeUser, token }, 'Login berhasil');
  } catch (err) {
    return next(err);
  }
}

async function googleLogin(req, res, next) {
  try {
    if (!env.auth.googleEnabled) {
      throw new AppError('Login dengan Google tidak diaktifkan.', 403);
    }

    const oauthClient = getOAuthClient();
    let payload;
    try {
      const ticket = await oauthClient.verifyIdToken({
        idToken: req.body.credential,
        audience: env.auth.googleClientId,
      });
      payload = ticket.getPayload();
    } catch (_err) {
      throw new AppError('Token Google tidak valid atau kedaluwarsa. Silakan coba lagi.', 401);
    }

    if (!payload || !payload.email || payload.email_verified !== true) {
      throw new AppError('Email akun Google Anda belum terverifikasi.', 400);
    }

    const googleId = payload.sub;
    const normalizedEmail = payload.email.trim().toLowerCase();
    const displayName = (payload.name || '').trim() || normalizedEmail.split('@')[0];
    const avatarUrl = payload.picture || null;

    let userRecord = await User.findOne({
      where: {
        [Op.or]: [{ google_id: googleId }, { email: { [Op.iLike]: normalizedEmail } }],
      },
    });

    if (userRecord) {
      if (userRecord.role === 'admin') {
        throw new AppError('Akun administrator hanya dapat login melalui panel Admin.', 403);
      }
      if (!userRecord.is_active) {
        throw new AppError('Akun Anda telah dinonaktifkan. Hubungi administrator.', 403);
      }

      const updates = {};
      if (!userRecord.google_id) updates.google_id = googleId;
      if (avatarUrl && userRecord.avatar_url !== avatarUrl) updates.avatar_url = avatarUrl;
      if (Object.keys(updates).length > 0) {
        await userRecord.update(updates);
      }
    } else {
      userRecord = await User.create({
        name: displayName.slice(0, 120),
        email: normalizedEmail,
        google_id: googleId,
        auth_provider: 'google',
        avatar_url: avatarUrl,
        password_hash: null,
        role: 'client',
        is_active: true,
      });
    }

    const safeUser = sanitizeUser(userRecord.get({ plain: true }));
    const token = signToken(safeUser);

    return sendSuccess(res, { user: safeUser, token }, 'Login dengan Google berhasil');
  } catch (err) {
    return next(err);
  }
}

async function me(req, res) {
  return sendSuccess(res, { user: req.user }, 'OK');
}

async function updateProfile(req, res, next) {
  try {
    const { name, phone, current_password, new_password } = req.body;
    const userRecord = await User.findByPk(req.user.id);
    if (!userRecord) {
      throw new AppError('Akun tidak ditemukan.', 404);
    }

    const updates = {};
    if (name !== undefined) updates.name = name.trim();
    if (phone !== undefined) updates.phone = phone ? phone.trim() : null;

    if (new_password) {
      if (!userRecord.password_hash) {
        throw new AppError('Akun Google tidak menggunakan password lokal.', 400);
      }
      const match = await bcrypt.compare(current_password || '', userRecord.password_hash);
      if (!match) {
        throw new AppError('Password saat ini tidak sesuai.', 400);
      }
      updates.password_hash = await bcrypt.hash(new_password, 10);
    }

    if (Object.keys(updates).length === 0) {
      return sendSuccess(res, { user: req.user }, 'Tidak ada perubahan');
    }

    await userRecord.update(updates);
    return sendSuccess(
      res,
      { user: sanitizeUser(userRecord.get({ plain: true })) },
      'Profil berhasil diperbarui'
    );
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAuthConfig,
  register,
  login,
  googleLogin,
  me,
  updateProfile,
};
