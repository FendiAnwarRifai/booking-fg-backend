const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
require('dayjs/locale/id');
const { omit } = require('lodash');
const env = require('../config/env');

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.locale('id');

function nowJakarta() {
  try {
    return dayjs().tz(env.tz);
  } catch (_err) {
    return dayjs().tz('Asia/Jakarta');
  }
}

function formatIDR(amount) {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(num);
}

function formatDateID(dateStr) {
  if (!dateStr) return '-';
  return dayjs(dateStr).locale('id').format('dddd, D MMMM YYYY');
}

function formatShortDateID(dateStr) {
  if (!dateStr) return '-';
  return dayjs(dateStr).locale('id').format('D MMM YYYY');
}

function formatTimeShort(timeStr) {
  if (!timeStr) return '';
  return String(timeStr).slice(0, 5);
}

function sanitizeUser(user) {
  if (!user) return null;
  return omit(user, ['password_hash']);
}

function sendSuccess(res, data = null, message = 'OK', statusCode = 200) {
  return res.status(statusCode).json({
    success: true,
    data,
    message,
  });
}

module.exports = {
  dayjs,
  nowJakarta,
  formatIDR,
  formatDateID,
  formatShortDateID,
  formatTimeShort,
  sanitizeUser,
  sendSuccess,
};
