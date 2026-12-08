const { Setting } = require('../models');
const { AppError } = require('../middlewares/error');
const { getFullBookingById } = require('./booking.service');
const { renderInvoicePdf } = require('../pdf/invoiceRenderer');
const { nowJakarta } = require('../utils/format');

async function getSettingsMap(transaction = null) {
  const opts = transaction ? { transaction } : {};
  const rows = await Setting.findAll(opts);
  const map = {};
  for (const row of rows) {
    map[row.key] = row.value;
  }
  return map;
}

async function generate(bookingId) {
  const booking = await getFullBookingById(bookingId);
  if (!booking) {
    throw new AppError('Booking tidak ditemukan.', 404);
  }
  const settings = await getSettingsMap();
  const pdfBuffer = await renderInvoicePdf({
    booking,
    business: settings.business || {},
    qris: settings.qris || {},
    template: settings.invoice_template || {},
  });

  return { booking, pdfBuffer };
}

async function generatePreview(templateOverride = null) {
  const settings = await getSettingsMap();
  const template = {
    ...(settings.invoice_template || {}),
    ...(templateOverride || {}),
  };

  const today = nowJakarta();
  const dummyBooking = {
    booking_code: `BK-${today.format('YYYYMMDD')}-DEMO`,
    booking_date: today.add(14, 'day').format('YYYY-MM-DD'),
    start_time: '10:30:00',
    end_time: '11:00:00',
    participants: 2,
    total_price: 300000,
    status: 'PENDING',
    notes: 'Mohon membawa reflector tambahan untuk sesi outdoor.',
    created_at: today.toISOString(),
    user: {
      name: 'Rina Kusuma (Preview)',
      email: 'rina@example.com',
      phone: '0812-3456-7890',
    },
    category: {
      name: 'Cosplay – Inside Event',
      booking_type: 'EVENT_SLOT',
      location_label: 'Lokasi',
    },
    event: {
      name: 'Comifuro Surabaya 2027',
      venue: 'Grand City Convention Hall',
      city: 'Surabaya',
    },
    payment: {
      method: 'QRIS',
      status: 'UNPAID',
      amount: 300000,
    },
    form_data: {
      character_name: 'Frieren',
      series_name: 'Sousou no Frieren',
    },
    form_fields: [
      { field_key: 'character_name', label: 'Nama Karakter' },
      { field_key: 'series_name', label: 'Asal Series / Anime / Game' },
    ],
  };

  return renderInvoicePdf({
    booking: dummyBooking,
    business: settings.business || {},
    qris: settings.qris || {},
    template,
  });
}

module.exports = {
  getSettingsMap,
  generate,
  generatePreview,
};
