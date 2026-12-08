const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User, Op } = require('../models');
const { AppError } = require('../middlewares/error');
const { sanitizeUser, sendSuccess } = require('../utils/format');

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

async function register(req, res, next) {
  try {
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

    const userRecord = await User.findOne({
      where: { email: { [Op.iLike]: normalizedEmail } },
    });

    if (!userRecord) {
      throw new AppError('Email atau password salah.', 401);
    }

    if (!userRecord.is_active) {
      throw new AppError('Akun Anda telah dinonaktifkan. Hubungi administrator.', 403);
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
  register,
  login,
  me,
  updateProfile,
};
