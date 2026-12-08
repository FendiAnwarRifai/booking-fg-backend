const { Booking, Category, Event, Payment } = require('../models');
const { AppError } = require('../middlewares/error');
const { signDownloadToken } = require('../middlewares/auth');
const storageService = require('../services/storage.service');
const bookingService = require('../services/booking.service');
const invoiceService = require('../services/invoice.service');
const mailService = require('../services/mail.service');
const { sendSuccess } = require('../utils/format');

async function createBooking(req, res, next) {
  try {
    const booking = await bookingService.createBooking({
      userId: req.user.id,
      payload: req.body,
    });

    // Generate PDF & send email (email failure must NOT fail the booking)
    let emailResult = { sent: false };
    try {
      const settings = await invoiceService.getSettingsMap();
      const { pdfBuffer } = await invoiceService.generate(booking.id);
      emailResult = await mailService.sendBookingInvoice(
        booking,
        pdfBuffer,
        settings.business || {}
      );
    } catch (err) {
      console.error('[BOOKING] Invoice email dispatch error:', err.message);
      emailResult = { sent: false, error: err.message };
    }

    const refreshed = await bookingService.getFullBookingById(booking.id);
    return sendSuccess(
      res,
      {
        ...refreshed,
        email_result: emailResult,
      },
      'Booking berhasil dibuat! Invoice PDF telah disiapkan.',
      201
    );
  } catch (err) {
    return next(err);
  }
}

async function listMyBookings(req, res, next) {
  try {
    const where = { user_id: req.user.id };
    if (req.query.status) {
      where.status = req.query.status;
    }

    const rows = await Booking.findAll({
      where,
      include: [
        {
          model: Category,
          as: 'category',
          attributes: ['slug', 'name', 'booking_type', 'location_label'],
        },
        { model: Event, as: 'event', attributes: ['name', 'venue'], required: false },
        { model: Payment, as: 'payment', required: false },
      ],
      order: [['created_at', 'DESC']],
    });

    const mapped = rows.map((row) => {
      const b = row.get({ plain: true });
      return {
        ...b,
        category_slug: b.category?.slug || null,
        category_name: b.category?.name || null,
        category_booking_type: b.category?.booking_type || null,
        category_location_label: b.category?.location_label || null,
        event_name: b.event?.name || null,
        event_venue: b.event?.venue || null,
        payment_id: b.payment?.id || null,
        payment_method: b.payment?.method || null,
        payment_status: b.payment?.status || null,
        payment_amount: b.payment?.amount ?? null,
        payment_proof_url: b.payment?.proof_url || null,
        payment_paid_at: b.payment?.paid_at || null,
        payment_admin_note: b.payment?.admin_note || null,
      };
    });

    return sendSuccess(res, mapped);
  } catch (err) {
    return next(err);
  }
}

async function getMyBookingDetail(req, res, next) {
  try {
    const booking = await bookingService.getFullBookingById(req.params.id);
    if (!booking) throw new AppError('Booking tidak ditemukan.', 404);
    if (booking.user_id !== req.user.id) {
      throw new AppError('Anda tidak berhak melihat booking ini.', 403);
    }
    return sendSuccess(res, booking);
  } catch (err) {
    return next(err);
  }
}

async function createMyInvoiceToken(req, res, next) {
  try {
    const booking = await Booking.findByPk(req.params.id, {
      attributes: ['id', 'user_id', 'booking_code'],
    });
    if (!booking) throw new AppError('Booking tidak ditemukan.', 404);
    if (booking.user_id !== req.user.id) {
      throw new AppError('Anda tidak berhak mengunduh invoice ini.', 403);
    }

    const token = signDownloadToken({
      userId: req.user.id,
      role: 'client',
      bookingId: booking.id,
      purpose: 'client_invoice_download',
    });

    return sendSuccess(res, {
      token,
      filename: `Invoice-${booking.booking_code}.pdf`,
    });
  } catch (err) {
    return next(err);
  }
}

async function downloadMyInvoice(req, res, next) {
  try {
    const { booking, pdfBuffer } = await invoiceService.generate(req.params.id);
    if (booking.user_id !== req.user.id) {
      throw new AppError('Anda tidak berhak mengunduh invoice ini.', 403);
    }

    const filename = `Invoice-${booking.booking_code}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Filename', filename);
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
}

async function resendMyInvoice(req, res, next) {
  try {
    const { booking, pdfBuffer } = await invoiceService.generate(req.params.id);
    if (booking.user_id !== req.user.id) {
      throw new AppError('Anda tidak berhak mengakses booking ini.', 403);
    }

    const settings = await invoiceService.getSettingsMap();
    const result = await mailService.sendBookingInvoice(
      booking,
      pdfBuffer,
      settings.business || {}
    );

    if (!result.sent) {
      throw new AppError(`Gagal mengirim email invoice: ${result.error || 'SMTP error'}`, 502);
    }

    return sendSuccess(res, result, `Invoice berhasil dikirim ulang ke ${booking.user.email}`);
  } catch (err) {
    return next(err);
  }
}

async function uploadPaymentProof(req, res, next) {
  try {
    if (!req.file) {
      throw new AppError('File bukti pembayaran wajib diunggah.', 400);
    }

    const booking = await bookingService.getFullBookingById(req.params.id);
    if (!booking) throw new AppError('Booking tidak ditemukan.', 404);
    if (booking.user_id !== req.user.id) {
      throw new AppError('Anda tidak berhak mengakses booking ini.', 403);
    }
    if (booking.status === 'CANCELLED') {
      throw new AppError('Booking yang dibatalkan tidak dapat mengunggah bukti bayar.', 400);
    }
    if (!booking.payment) {
      throw new AppError('Data pembayaran tidak ditemukan.', 404);
    }
    if (booking.payment.status === 'PAID') {
      throw new AppError('Pembayaran untuk booking ini sudah lunas.', 400);
    }

    const saved = await storageService.saveImage({
      buffer: req.file.buffer,
      type: 'proof',
    });
    await Payment.update(
      { proof_url: saved.url, status: 'WAITING_VERIFICATION' },
      { where: { booking_id: booking.id } }
    );

    const updated = await bookingService.getFullBookingById(booking.id);
    return sendSuccess(
      res,
      updated,
      'Bukti pembayaran berhasil diunggah. Menunggu verifikasi admin.'
    );
  } catch (err) {
    return next(err);
  }
}

async function cancelMyBooking(req, res, next) {
  try {
    const updated = await bookingService.cancelBooking({
      bookingId: req.params.id,
      userId: req.user.id,
      isAdmin: false,
    });
    return sendSuccess(
      res,
      updated,
      'Booking berhasil dibatalkan dan kuota slot telah dikembalikan.'
    );
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  createBooking,
  listMyBookings,
  getMyBookingDetail,
  createMyInvoiceToken,
  downloadMyInvoice,
  resendMyInvoice,
  uploadPaymentProof,
  cancelMyBooking,
};
