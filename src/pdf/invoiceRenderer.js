const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const PDFDocument = require('pdfkit');
const { formatIDR, formatDateID, formatShortDateID, formatTimeShort } = require('../utils/format');

const SERVER_ROOT = path.resolve(__dirname, '../..');

function isWebpBuffer(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length >= 12 &&
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP'
  );
}

function toCloudinaryPngUrl(url) {
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/') && !url.includes('/f_png')) {
    return url.replace('/image/upload/', '/image/upload/f_png/');
  }
  return url;
}

/**
 * Loads a local (/uploads/...) or remote (https://...) image as a PNG/JPEG Buffer
 * compatible with PDFKit (automatically converting WebP to PNG).
 */
async function loadImageBufferForPdf(urlPath) {
  if (!urlPath || typeof urlPath !== 'string') return null;

  try {
    let rawBuffer = null;

    if (urlPath.startsWith('http://') || urlPath.startsWith('https://')) {
      const fetchUrl = toCloudinaryPngUrl(urlPath);
      const res = await fetch(fetchUrl);
      if (!res.ok) return null;
      rawBuffer = Buffer.from(await res.arrayBuffer());
    } else if (urlPath.startsWith('/uploads/')) {
      const fullPath = path.join(SERVER_ROOT, urlPath.replace(/^\/+/, ''));
      if (!fs.existsSync(fullPath)) return null;
      rawBuffer = await fs.promises.readFile(fullPath);
    } else {
      return null;
    }

    if (!rawBuffer || rawBuffer.length === 0) return null;

    if (isWebpBuffer(rawBuffer) || urlPath.toLowerCase().endsWith('.webp')) {
      return sharp(rawBuffer).png().toBuffer();
    }

    return rawBuffer;
  } catch (err) {
    console.warn('[PDF] Gagal memuat gambar untuk invoice:', urlPath, err.message);
    return null;
  }
}

function getPaymentBadge(status, lang = 'id') {
  const isEn = lang === 'en';
  switch (status) {
    case 'PAID':
      return { text: isEn ? 'PAID' : 'LUNAS', bg: '#166534', fg: '#FFFFFF' };
    case 'WAITING_VERIFICATION':
      return {
        text: isEn ? 'PENDING VERIFICATION' : 'MENUNGGU VERIFIKASI',
        bg: '#92400E',
        fg: '#FFFFFF',
      };
    case 'REJECTED':
      return { text: isEn ? 'REJECTED' : 'DITOLAK', bg: '#991B1B', fg: '#FFFFFF' };
    default:
      return { text: isEn ? 'UNPAID' : 'BELUM BAYAR', bg: '#111111', fg: '#FFFFFF' };
  }
}

async function renderInvoicePdf({ booking, business = {}, qris = {}, template = {} }) {
  const paymentStatus = booking.payment?.status || 'UNPAID';
  const shouldShowQris =
    template.show_qris !== false &&
    booking.payment?.method === 'QRIS' &&
    paymentStatus !== 'PAID';

  const [logoBuffer, qrisBuffer] = await Promise.all([
    loadImageBufferForPdf(template.logo_url),
    shouldShowQris ? loadImageBufferForPdf(qris.image_url) : Promise.resolve(null),
  ]);

  return new Promise((resolve, reject) => {
    const brandColor = template.brand_color || '#111111';
    const accentColor = template.accent_color || '#C9A24B';
    const paper = template.paper === 'LETTER' ? 'LETTER' : 'A4';
    const lang = template.language === 'en' ? 'en' : 'id';
    const isEn = lang === 'en';

    const doc = new PDFDocument({
      size: paper,
      margins: { top: 44, bottom: 20, left: 44, right: 44 },
      info: {
        Title: `${template.title || 'INVOICE'} ${booking.booking_code}`,
        Author: business.name || 'Photography Studio',
      },
    });

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const margin = 44;
    const contentWidth = pageWidth - margin * 2;

    // Top accent bar
    doc.rect(0, 0, pageWidth, 8).fill(brandColor);
    doc.rect(0, 8, pageWidth, 3).fill(accentColor);

    let y = 36;

    // Header: Logo + Business info on left, INVOICE title & metadata on right
    let leftTextX = margin;
    if (logoBuffer) {
      try {
        doc.image(logoBuffer, margin, y, { fit: [54, 54] });
        leftTextX = margin + 66;
      } catch (_err) {
        // Ignore broken logo file gracefully
      }
    }

    doc
      .fillColor(brandColor)
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(business.name || 'Photography Studio', leftTextX, y, { width: 250 });

    const headerSub =
      template.header_text ||
      [business.address, business.phone, business.email].filter(Boolean).join(' • ');

    doc
      .fillColor('#555555')
      .font('Helvetica')
      .fontSize(8.5)
      .text(headerSub || '', leftTextX, y + 20, { width: 255, lineGap: 2 });

    if (business.instagram) {
      doc
        .fillColor('#777777')
        .fontSize(8)
        .text(`IG: ${business.instagram}`, leftTextX, doc.y + 2, { width: 255 });
    }

    // Right column: Title + Invoice number
    doc
      .fillColor(brandColor)
      .font('Helvetica-Bold')
      .fontSize(22)
      .text(template.title || 'INVOICE', pageWidth - margin - 200, y - 2, {
        width: 200,
        align: 'right',
        characterSpacing: 2,
      });

    doc
      .fillColor(accentColor)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(booking.booking_code, pageWidth - margin - 200, y + 25, {
        width: 200,
        align: 'right',
      });

    doc
      .fillColor('#555555')
      .font('Helvetica')
      .fontSize(8.5)
      .text(
        `${isEn ? 'Issued' : 'Tanggal Terbit'}: ${formatShortDateID(booking.created_at || new Date())}`,
        pageWidth - margin - 200,
        y + 40,
        { width: 200, align: 'right' }
      );

    // Payment Status Badge
    const badge = getPaymentBadge(paymentStatus, lang);
    const badgeWidth = Math.max(96, badge.text.length * 6.5 + 22);
    const badgeX = pageWidth - margin - badgeWidth;
    const badgeY = y + 56;
    doc.rect(badgeX, badgeY, badgeWidth, 18).fill(badge.bg);
    doc
      .fillColor(badge.fg)
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(badge.text, badgeX, badgeY + 5, { width: badgeWidth, align: 'center' });

    y = Math.max(doc.y, badgeY + 28) + 12;

    // Hairline divider
    doc.moveTo(margin, y).lineTo(pageWidth - margin, y).lineWidth(0.75).stroke('#E5E5E5');
    y += 16;

    // Two-column info: Client details & Booking summary
    const colWidth = (contentWidth - 20) / 2;
    const leftColX = margin;
    const rightColX = margin + colWidth + 20;

    doc
      .fillColor('#888888')
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(isEn ? 'BILLED TO' : 'DITAGIHKAN KEPADA', leftColX, y, { characterSpacing: 1.2 });

    doc
      .fillColor(brandColor)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(booking.user?.name || '-', leftColX, y + 14, { width: colWidth });

    doc
      .fillColor('#444444')
      .font('Helvetica')
      .fontSize(9)
      .text(booking.user?.email || '-', leftColX, y + 30, { width: colWidth });

    if (booking.user?.phone) {
      doc.text(booking.user.phone, leftColX, y + 43, { width: colWidth });
    }

    // Right column: Session Details
    doc
      .fillColor('#888888')
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(isEn ? 'SESSION DETAILS' : 'DETAIL SESI', rightColX, y, { characterSpacing: 1.2 });

    const detailLines = [
      `${isEn ? 'Category' : 'Kategori'}: ${booking.category?.name || '-'}`,
      ...(booking.package_name ? [`${isEn ? 'Package' : 'Paket'}: ${booking.package_name}`] : []),
      `${isEn ? 'Date' : 'Tanggal'}: ${formatDateID(booking.booking_date)}`,
    ];

    if (booking.category?.booking_type === 'EVENT_SLOT') {
      if (booking.event?.name) {
        detailLines.push(`Event: ${booking.event.name}`);
      }
      if (booking.event?.venue) {
        detailLines.push(`Venue: ${booking.event.venue}`);
      }
      if (booking.start_time && booking.end_time) {
        detailLines.push(
          `${isEn ? 'Time Slot' : 'Jam Slot'}: ${formatTimeShort(booking.start_time)} – ${formatTimeShort(booking.end_time)} WIB`
        );
      }
    } else {
      const locLabel = booking.category?.location_label || (isEn ? 'Location' : 'Lokasi');
      detailLines.push(`${locLabel}: ${booking.location_text || '-'}`);
    }

    doc
      .fillColor('#333333')
      .font('Helvetica')
      .fontSize(9)
      .text(detailLines.join('\n'), rightColX, y + 14, { width: colWidth, lineGap: 3 });

    y = Math.max(y + 68, doc.y + 12);

    // Dynamic Form Fields Section (if any)
    const formData = booking.form_data || {};
    const fieldLabelMap = {};
    for (const f of booking.form_fields || []) {
      fieldLabelMap[f.field_key] = f.label;
    }
    const dynamicEntries = Object.entries(formData).filter(
      ([, v]) => v !== null && v !== undefined && String(v).trim() !== ''
    );

    if (dynamicEntries.length > 0 || booking.notes) {
      const boxStartY = y;
      let innerY = y + 10;

      doc
        .fillColor('#888888')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text(isEn ? 'ADDITIONAL INFORMATION' : 'INFORMASI TAMBAHAN', margin + 12, innerY, {
          characterSpacing: 1,
        });
      innerY += 14;

      for (const [key, val] of dynamicEntries) {
        const label = fieldLabelMap[key] || key.replace(/_/g, ' ');
        const displayVal = typeof val === 'boolean' ? (val ? 'Ya' : 'Tidak') : String(val);
        doc
          .fillColor('#444444')
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .text(`${label}: `, margin + 12, innerY, { continued: true, width: contentWidth - 24 })
          .font('Helvetica')
          .fillColor('#222222')
          .text(displayVal);
        innerY = doc.y + 3;
      }

      if (booking.notes) {
        doc
          .fillColor('#444444')
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .text(`${isEn ? 'Notes' : 'Catatan'}: `, margin + 12, innerY, {
            continued: true,
            width: contentWidth - 24,
          })
          .font('Helvetica')
          .fillColor('#222222')
          .text(booking.notes);
        innerY = doc.y + 3;
      }

      const boxHeight = innerY - boxStartY + 8;
      doc
        .rect(margin, boxStartY, contentWidth, boxHeight)
        .lineWidth(0.75)
        .stroke('#E5E5E5');

      y = boxStartY + boxHeight + 16;
    }

    // Pricing Table Header
    doc.rect(margin, y, contentWidth, 24).fill(brandColor);
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(isEn ? 'DESCRIPTION' : 'LAYANAN', margin + 12, y + 8, { width: 260 })
      .text(isEn ? 'QTY' : 'JML', margin + 280, y + 8, { width: 50, align: 'center' })
      .text(isEn ? 'UNIT PRICE' : 'HARGA SATUAN', margin + 335, y + 8, {
        width: 85,
        align: 'right',
      })
      .text('TOTAL', margin + 425, y + 8, { width: contentWidth - 437, align: 'right' });

    y += 24;

    const participants = Number(booking.participants || 1);
    const totalPrice = Number(booking.total_price || 0);
    const isEventSlot = booking.category?.booking_type === 'EVENT_SLOT';
    const qty = isEventSlot ? participants : 1;
    const unitPrice = qty > 0 ? totalPrice / qty : totalPrice;

    const itemTitle = booking.package_name
      ? `${booking.category?.name || 'Sesi Fotografi'} — Paket ${booking.package_name}`
      : booking.category?.name || 'Sesi Fotografi';
    const itemSubtitle = isEventSlot
      ? `${booking.event?.name || ''} • ${formatShortDateID(booking.booking_date)} (${formatTimeShort(booking.start_time)}–${formatTimeShort(booking.end_time)})`
      : `${formatShortDateID(booking.booking_date)} • ${booking.location_text || ''}`;

    const rowHeight = 42;
    doc.rect(margin, y, contentWidth, rowHeight).lineWidth(0.5).stroke('#E5E5E5');

    doc
      .fillColor(brandColor)
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(itemTitle, margin + 12, y + 8, { width: 260 });

    doc
      .fillColor('#666666')
      .font('Helvetica')
      .fontSize(8)
      .text(itemSubtitle, margin + 12, y + 22, { width: 260, ellipsis: true, height: 14 });

    doc
      .fillColor('#222222')
      .font('Helvetica')
      .fontSize(9)
      .text(`${qty}${isEventSlot ? ' org' : ' sesi'}`, margin + 280, y + 14, {
        width: 50,
        align: 'center',
      })
      .text(formatIDR(unitPrice), margin + 335, y + 14, { width: 85, align: 'right' })
      .font('Helvetica-Bold')
      .text(formatIDR(totalPrice), margin + 425, y + 14, {
        width: contentWidth - 437,
        align: 'right',
      });

    y += rowHeight + 12;

    // Total Summary Row
    const summaryX = pageWidth - margin - 230;
    doc
      .fillColor('#555555')
      .font('Helvetica')
      .fontSize(9)
      .text(isEn ? 'Payment Method' : 'Metode Pembayaran', summaryX, y, { width: 120 })
      .fillColor(brandColor)
      .font('Helvetica-Bold')
      .text(
        booking.payment?.method === 'QRIS'
          ? 'QRIS'
          : isEn
            ? 'On The Spot (OTS)'
            : 'Bayar di Tempat (OTS)',
        summaryX + 120,
        y,
        { width: 110, align: 'right' }
      );

    y += 18;
    doc
      .moveTo(summaryX, y)
      .lineTo(pageWidth - margin, y)
      .lineWidth(1)
      .stroke(accentColor);
    y += 8;

    doc
      .fillColor(brandColor)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(isEn ? 'TOTAL DUE' : 'TOTAL TAGIHAN', summaryX, y, { width: 115 })
      .fillColor(brandColor)
      .fontSize(12)
      .text(formatIDR(totalPrice), summaryX + 115, y - 1, { width: 115, align: 'right' });

    y += 28;

    const footerText =
      template.footer_text || 'Terima kasih telah mempercayakan momen Anda kepada kami.';
    doc.font('Helvetica').fontSize(8);
    const footerTextHeight = Math.ceil(
      doc.heightOfString(footerText, { width: contentWidth, align: 'center' })
    );
    const footerY = doc.page.height - Math.max(44, footerTextHeight + 28);
    const footerDividerY = footerY - 10;

    // QRIS Payment Block (when method is QRIS, unpaid/waiting, and show_qris is true)
    if (shouldShowQris) {
      const qrisBoxHeight = qrisBuffer ? 128 : 58;

      if (y + qrisBoxHeight > footerDividerY - 16) {
        doc.addPage();
        y = margin;
      }

      doc
        .rect(margin, y, contentWidth, qrisBoxHeight)
        .fillAndStroke('#FAFAFA', '#E5E5E5');

      let qrisTextX = margin + 14;
      if (qrisBuffer) {
        try {
          doc.image(qrisBuffer, margin + 14, y + 12, { fit: [104, 104] });
          qrisTextX = margin + 132;
        } catch (_err) {
          // ignore invalid image
        }
      }

      doc
        .fillColor(brandColor)
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(isEn ? 'SCAN QRIS TO PAY' : 'PEMBAYARAN VIA QRIS', qrisTextX, y + 14);

      doc
        .fillColor('#444444')
        .font('Helvetica')
        .fontSize(8.5)
        .text(
          `${isEn ? 'Account Name' : 'Atas Nama'}: ${qris.account_name || business.name || '-'}\n${isEn ? 'Amount' : 'Nominal'}: ${formatIDR(totalPrice)}`,
          qrisTextX,
          y + 32,
          { lineGap: 3 }
        );

      if (qris.note) {
        doc
          .fillColor('#666666')
          .fontSize(8)
          .text(qris.note, qrisTextX, doc.y + 6, { width: contentWidth - (qrisTextX - margin) - 14 });
      }

      y += qrisBoxHeight + 16;
    }

    // Terms & Conditions + Optional Signature
    const terms = Array.isArray(template.terms) ? template.terms.filter(Boolean) : [];
    if (terms.length > 0 || template.show_signature) {
      const termsWidth = template.show_signature ? contentWidth - 180 : contentWidth;
      let termsHeight = 0;
      if (terms.length > 0) {
        doc.font('Helvetica').fontSize(8);
        termsHeight = 14;
        terms.forEach((term, idx) => {
          termsHeight +=
            doc.heightOfString(`${idx + 1}. ${term}`, { width: termsWidth, lineGap: 2 }) + 3;
        });
      }
      const bottomBlockHeight = Math.max(termsHeight, template.show_signature ? 82 : 0);

      if (y + bottomBlockHeight > footerDividerY - 12) {
        doc.addPage();
        y = margin;
      }

      if (terms.length > 0) {
        doc
          .fillColor('#888888')
          .font('Helvetica-Bold')
          .fontSize(8)
          .text(isEn ? 'TERMS & CONDITIONS' : 'SYARAT & KETENTUAN', margin, y, {
            characterSpacing: 1,
          });

        let ty = y + 14;
        doc.fillColor('#555555').font('Helvetica').fontSize(8);
        terms.forEach((term, idx) => {
          doc.text(`${idx + 1}. ${term}`, margin, ty, { width: termsWidth, lineGap: 2 });
          ty = doc.y + 3;
        });
      }

      if (template.show_signature) {
        const sigX = pageWidth - margin - 150;
        doc
          .fillColor('#666666')
          .font('Helvetica')
          .fontSize(8.5)
          .text(isEn ? 'Authorized Signature' : 'Hormat Kami,', sigX, y, {
            width: 150,
            align: 'center',
          });

        doc
          .moveTo(sigX + 15, y + 54)
          .lineTo(sigX + 135, y + 54)
          .lineWidth(0.75)
          .stroke('#999999');

        doc
          .fillColor(brandColor)
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(template.signature_name || business.name || 'Fotografer', sigX, y + 60, {
            width: 150,
            align: 'center',
          });
      }
    }

    // Footer at bottom of page
    doc
      .moveTo(margin, footerDividerY)
      .lineTo(pageWidth - margin, footerDividerY)
      .lineWidth(0.5)
      .stroke('#E5E5E5');

    doc
      .fillColor('#777777')
      .font('Helvetica')
      .fontSize(8)
      .text(footerText, margin, footerY, {
        width: contentWidth,
        align: 'center',
        height: footerTextHeight + 4,
      });

    doc.end();
  });
}

module.exports = {
  renderInvoicePdf,
};
