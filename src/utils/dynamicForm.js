const { isEmpty, isNil } = require('lodash');
const { AppError } = require('../middlewares/error');

/**
 * Validates and normalizes client form_data against active category_form_fields.
 */
function validateDynamicFormData(fields, rawData = {}) {
  const input = rawData && typeof rawData === 'object' && !Array.isArray(rawData) ? rawData : {};
  const sanitized = {};
  const errors = [];

  for (const field of fields) {
    if (!field.is_active) continue;
    const key = field.field_key;
    const val = input[key];

    const isBlank =
      isNil(val) ||
      (typeof val === 'string' && val.trim() === '') ||
      (Array.isArray(val) && isEmpty(val));

    if (field.is_required) {
      if (field.field_type === 'checkbox') {
        if (val !== true) {
          errors.push(`${field.label} wajib dicentang`);
          continue;
        }
      } else if (isBlank) {
        errors.push(`${field.label} wajib diisi`);
        continue;
      }
    }

    if (isBlank && field.field_type !== 'checkbox') {
      continue;
    }

    switch (field.field_type) {
      case 'text':
      case 'textarea':
      case 'tel': {
        sanitized[key] = String(val).trim();
        break;
      }
      case 'email': {
        const str = String(val).trim().toLowerCase();
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(str)) {
          errors.push(`${field.label} harus berupa alamat email yang valid`);
        } else {
          sanitized[key] = str;
        }
        break;
      }
      case 'url': {
        const str = String(val).trim();
        try {
          const parsed = new URL(str);
          if (!['http:', 'https:'].includes(parsed.protocol)) {
            errors.push(`${field.label} harus berupa URL http/https yang valid`);
          } else {
            sanitized[key] = str;
          }
        } catch (_err) {
          errors.push(`${field.label} harus berupa URL yang valid`);
        }
        break;
      }
      case 'number': {
        const num = Number(val);
        if (Number.isNaN(num)) {
          errors.push(`${field.label} harus berupa angka`);
        } else {
          sanitized[key] = num;
        }
        break;
      }
      case 'select': {
        const str = String(val).trim();
        const opts = Array.isArray(field.options) ? field.options : [];
        if (opts.length > 0 && !opts.includes(str)) {
          errors.push(`${field.label} harus memilih salah satu opsi yang tersedia`);
        } else {
          sanitized[key] = str;
        }
        break;
      }
      case 'checkbox': {
        sanitized[key] = Boolean(val);
        break;
      }
      default: {
        sanitized[key] = val;
      }
    }
  }

  if (errors.length > 0) {
    throw new AppError(errors[0], 422, { errors });
  }

  return sanitized;
}

module.exports = {
  validateDynamicFormData,
};
