const nodemailer = require('nodemailer');
const env = require('../config/env');
const { Booking } = require('../models');
const { formatIDR, formatDateID, formatTimeShort } = require('../utils/format');

let cachedTransporter = null;

function getTransporter() {
  if (cachedTransporter) return cachedTransporter;

  if (env.smtp.host) {
    const config = {
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
    };
    if (env.smtp.user || env.smtp.pass) {
      config.auth = {
        user: env.smtp.user,
        pass: env.smtp.pass,
      };
    }
    cachedTransporter = nodemailer.createTransport(config);
  } else {
    cachedTransporter = nodemailer.createTransport({
      jsonTransport: true,
    });
  }

  return cachedTransporter;
}

function buildBookingEmailHtml(booking, business = {}) {
  const isEventSlot = booking.category?.booking_type === 'EVENT_SLOT';
  const sessionInfo = isEventSlot
    ? `<tr><td style="padding:6px 0;color:#666;">Event</td><td style="padding:6px 0;font-weight:600;">${booking.event?.name || '-'}</td></tr>
       <tr><td style="padding:6px 0;color:#666;">Jam Slot</td><td style="padding:6px 0;font-weight:600;">${formatTimeShort(booking.start_time)} – ${formatTimeShort(booking.end_time)} WIB</td></tr>`
    : `<tr><td style="padding:6px 0;color:#666;">${booking.category?.location_label || 'Lokasi'}</td><td style="padding:6px 0;font-weight:600;">${booking.location_text || '-'}</td></tr>`;

  return `
    <div style="font-family:'DM Sans',Helvetica,Arial,sans-serif;max-width:580px;margin:0 auto;border:1px solid #e5e5e5;color:#111111;">
      <div style="background:#111111;color:#ffffff;padding:24px 28px;border-bottom:3px solid #C9A24B;">
        <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#C9A24B;">${business.name || 'Photography Studio'}</div>
        <h1 style="margin:6px 0 0;font-size:20px;font-weight:600;letter-spacing:1px;">KONFIRMASI & INVOICE BOOKING</h1>
      </div>
      <div style="padding:24px 28px;">
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;">Halo <strong>${booking.user?.name || 'Client'}</strong>,<br/>Terima kasih telah melakukan pemesanan sesi foto. Berikut ringkasan booking Anda:</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;border-top:1px solid #eee;border-bottom:1px solid #eee;">
          <tr><td style="padding:6px 0;color:#666;width:40%;">Kode Booking</td><td style="padding:6px 0;font-weight:700;">${booking.booking_code}</td></tr>
          <tr><td style="padding:6px 0;color:#666;">Kategori</td><td style="padding:6px 0;font-weight:600;">${booking.category?.name || '-'}</td></tr>
          <tr><td style="padding:6px 0;color:#666;">Tanggal</td><td style="padding:6px 0;font-weight:600;">${formatDateID(booking.booking_date)}</td></tr>
          ${sessionInfo}
          <tr><td style="padding:6px 0;color:#666;">Metode Bayar</td><td style="padding:6px 0;font-weight:600;">${booking.payment?.method || '-'} (${booking.payment?.status || 'UNPAID'})</td></tr>
          <tr><td style="padding:6px 0;color:#666;">Total</td><td style="padding:6px 0;font-weight:700;font-size:15px;">${formatIDR(booking.total_price)}</td></tr>
        </table>
        <p style="margin:16px 0 0;font-size:13px;color:#555;line-height:1.6;">
          Invoice PDF terlampir pada email ini. Anda juga dapat melihat status booking, mengunggah bukti pembayaran QRIS, dan mengunduh ulang invoice melalui halaman <strong>Riwayat Booking</strong>.
        </p>
      </div>
      <div style="background:#fafafa;padding:14px 28px;font-size:11px;color:#777;border-top:1px solid #eee;">
        ${business.name || 'Photography Studio'} • ${business.phone || ''} ${business.email ? `• ${business.email}` : ''}
      </div>
    </div>
  `;
}

async function sendBookingInvoice(booking, pdfBuffer, business = {}) {
  try {
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: env.mailFrom,
      to: booking.user.email,
      subject: `Invoice Booking ${booking.booking_code} — ${business.name || 'Studio Foto'}`,
      html: buildBookingEmailHtml(booking, business),
      attachments: [
        {
          filename: `Invoice-${booking.booking_code}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
    });

    if (info.message) {
      console.log(
        '[MAIL][DEV-CONSOLE] Email simulated for:',
        booking.user.email,
        booking.booking_code
      );
    }

    await Booking.update(
      { invoice_email_sent: true, invoice_email_error: null },
      { where: { id: booking.id } }
    );
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[MAIL] Failed to send invoice for ${booking.booking_code}:`, err.message);
    await Booking.update(
      { invoice_email_sent: false, invoice_email_error: err.message.slice(0, 500) },
      { where: { id: booking.id } }
    );
    return { sent: false, error: err.message };
  }
}

module.exports = {
  sendBookingInvoice,
};
