const crypto = require('crypto');
const { nowJakarta } = require('./format');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateBookingCode(date = nowJakarta()) {
  const datePart = date.format('YYYYMMDD');
  let randomPart = '';
  const bytes = crypto.randomBytes(4);
  for (let i = 0; i < 4; i += 1) {
    randomPart += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `BK-${datePart}-${randomPart}`;
}

module.exports = {
  generateBookingCode,
};
