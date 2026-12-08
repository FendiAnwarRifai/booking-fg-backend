const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { v2: cloudinary } = require('cloudinary');
const env = require('../config/env');
const { AppError } = require('../middlewares/error');

const UPLOAD_ROOT = path.resolve(__dirname, '../../uploads');

const TYPE_TO_FOLDER = {
  qris: 'qris',
  logo: 'logos',
  logos: 'logos',
  proof: 'proofs',
  proofs: 'proofs',
  poster: 'posters',
  posters: 'posters',
};

const OPTIMIZE_PRESETS = {
  qris: { maxWidth: 1000, webpOptions: { lossless: true } },
  logos: { maxWidth: 800, webpOptions: { quality: 90, alphaQuality: 100 } },
  proofs: { maxWidth: 1400, webpOptions: { quality: 82 } },
  posters: { maxWidth: 1600, webpOptions: { quality: 82 } },
};

if (env.cloudinary.enabled) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
}

function resolveFolder(rawType) {
  const folder = TYPE_TO_FOLDER[rawType];
  if (!folder) {
    throw new AppError('Tipe unggahan tidak valid (gunakan: qris, logo, poster, proof)', 400);
  }
  return folder;
}

async function convertToWebp(buffer, folder) {
  const preset = OPTIMIZE_PRESETS[folder] || { maxWidth: 1400, webpOptions: { quality: 82 } };
  return sharp(buffer)
    .rotate() // auto-orient EXIF from mobile camera photos
    .resize({ width: preset.maxWidth, withoutEnlargement: true })
    .webp(preset.webpOptions)
    .toBuffer();
}

function uploadBufferToCloudinary(buffer, folder, publicId) {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: `${env.cloudinary.folder}/${folder}`,
        public_id: publicId,
        resource_type: 'image',
        format: 'webp',
      },
      (err, result) => {
        if (err) return reject(err);
        return resolve(result);
      }
    );
    uploadStream.end(buffer);
  });
}

/**
 * Converts an uploaded image to WebP and saves it to Cloudinary (when configured)
 * or to local server/uploads/<folder>/ during local development.
 */
async function saveImage({ buffer, type }) {
  const folder = resolveFolder(type);
  const baseId = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;

  let processedBuffer;
  try {
    processedBuffer = await convertToWebp(buffer, folder);
  } catch (err) {
    // If Cloudinary is enabled, let Cloudinary convert to WebP as a fallback
    if (env.cloudinary.enabled) {
      processedBuffer = buffer;
    } else {
      throw new AppError(`Gagal memproses gambar ke WebP: ${err.message}`, 400);
    }
  }

  if (env.cloudinary.enabled) {
    const uploaded = await uploadBufferToCloudinary(processedBuffer, folder, baseId);
    return {
      url: uploaded.secure_url,
      filename: `${baseId}.webp`,
      size: uploaded.bytes || processedBuffer.length,
      mimetype: 'image/webp',
      provider: 'cloudinary',
    };
  }

  if (env.isVercel) {
    throw new AppError(
      'Penyimpanan Cloudinary belum dikonfigurasi. Isi CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, dan CLOUDINARY_API_SECRET di Environment Variables Vercel.',
      500
    );
  }

  const targetDir = path.join(UPLOAD_ROOT, folder);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const filename = `${baseId}.webp`;
  const fullPath = path.join(targetDir, filename);
  await fs.promises.writeFile(fullPath, processedBuffer);

  return {
    url: `/uploads/${folder}/${filename}`,
    filename,
    size: processedBuffer.length,
    mimetype: 'image/webp',
    provider: 'local',
  };
}

module.exports = {
  UPLOAD_ROOT,
  TYPE_TO_FOLDER,
  resolveFolder,
  convertToWebp,
  saveImage,
};
