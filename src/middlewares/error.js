const { ZodError } = require('zod');
const multer = require('multer');

class AppError extends Error {
  constructor(message, statusCode = 400, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;
  }
}

function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    data: null,
    message: `Endpoint tidak ditemukan: ${req.method} ${req.originalUrl}`,
  });
}

function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      data: err.details || null,
      message: err.message,
    });
  }

  if (err instanceof ZodError) {
    const issues = err.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    }));
    return res.status(422).json({
      success: false,
      data: { errors: issues },
      message: issues[0]?.message || 'Data yang dikirim tidak valid',
    });
  }

  if (err instanceof multer.MulterError) {
    let message = 'Gagal mengunggah file';
    if (err.code === 'LIMIT_FILE_SIZE') {
      message = 'Ukuran file terlalu besar (maksimal 5 MB)';
    }
    return res.status(400).json({
      success: false,
      data: null,
      message,
    });
  }

  // Sequelize specific errors
  if (err && err.name === 'SequelizeUniqueConstraintError') {
    return res.status(409).json({
      success: false,
      data: null,
      message: 'Data sudah terdaftar (duplikat)',
    });
  }

  if (err && err.name === 'SequelizeForeignKeyConstraintError') {
    return res.status(400).json({
      success: false,
      data: null,
      message: 'Referensi data tidak valid atau masih digunakan',
    });
  }

  if (err && err.name === 'SequelizeValidationError') {
    const firstMsg = err.errors?.[0]?.message || 'Validasi data gagal';
    return res.status(422).json({
      success: false,
      data: null,
      message: firstMsg,
    });
  }

  // Underlying PostgreSQL error codes (via SequelizeDatabaseError.parent or direct pg error)
  const pgCode = err?.parent?.code || err?.original?.code || err?.code;
  if (pgCode) {
    if (pgCode === '23505') {
      return res.status(409).json({
        success: false,
        data: null,
        message: 'Data sudah terdaftar (duplikat)',
      });
    }
    if (pgCode === '23503') {
      return res.status(400).json({
        success: false,
        data: null,
        message: 'Referensi data tidak valid atau masih digunakan',
      });
    }
    if (pgCode === '23514') {
      return res.status(400).json({
        success: false,
        data: null,
        message: 'Data melanggar batasan sistem (mis. kuota slot penuh)',
      });
    }
    if (pgCode === '22P02') {
      return res.status(400).json({
        success: false,
        data: null,
        message: 'Format ID atau parameter tidak valid',
      });
    }
  }

  console.error('[ERROR]', err);
  return res.status(500).json({
    success: false,
    data: null,
    message: 'Terjadi kesalahan pada server. Silakan coba lagi.',
  });
}

module.exports = {
  AppError,
  notFoundHandler,
  errorHandler,
};
