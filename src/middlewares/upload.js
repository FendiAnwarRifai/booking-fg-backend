const path = require('path');
const multer = require('multer');
const { AppError } = require('./error');
const { UPLOAD_ROOT, TYPE_TO_FOLDER } = require('../services/storage.service');

const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const ALLOWED_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function createUploader(fixedType = null) {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 5 * 1024 * 1024, // 5 MB
    },
    fileFilter(req, file, cb) {
      const rawType = fixedType || req.params.type;
      if (!TYPE_TO_FOLDER[rawType]) {
        return cb(
          new AppError('Tipe unggahan tidak valid (gunakan: qris, logo, poster, proof)', 400)
        );
      }

      const ext = path.extname(file.originalname || '').toLowerCase();
      if (!ALLOWED_MIMES.has(file.mimetype) || (ext && !ALLOWED_EXTS.has(ext))) {
        return cb(new AppError('Format file harus PNG, JPG, atau WEBP', 400));
      }
      return cb(null, true);
    },
  });
}

module.exports = {
  UPLOAD_ROOT,
  TYPE_TO_FOLDER,
  createUploader,
};
