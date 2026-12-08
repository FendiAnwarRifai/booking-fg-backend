const ExcelJS = require('exceljs');
const { groupBy, sumBy } = require('lodash');
const {
  Op,
  Booking,
  User,
  Category,
  CategoryFormField,
  Event,
  EventDate,
  EventSlot,
  Payment,
  Setting,
} = require('../models');
const { dayjs, nowJakarta, formatTimeShort } = require('../utils/format');

const PERIOD_LABELS = {
  all: 'Semua Waktu',
  today: 'Hari Ini',
  week: 'Minggu Ini',
  month: 'Bulan Ini',
  half_year: '6 Bulan (Tengah Tahun)',
  year: '1 Tahun',
  custom: 'Rentang Kustom',
};

function resolveDateRange({ period = 'all', date_from, date_to }) {
  const now = nowJakarta();
  switch (period) {
    case 'today': {
      const d = now.format('YYYY-MM-DD');
      return { from: d, to: d, label: `Hari Ini (${d})` };
    }
    case 'week': {
      // Monday to Sunday of current week
      const dayOfWeek = now.day(); // 0=Sun..6=Sat
      const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const start = now.add(diffToMonday, 'day').format('YYYY-MM-DD');
      const end = now.add(diffToMonday + 6, 'day').format('YYYY-MM-DD');
      return { from: start, to: end, label: `Minggu Ini (${start} s/d ${end})` };
    }
    case 'month': {
      const start = now.startOf('month').format('YYYY-MM-DD');
      const end = now.endOf('month').format('YYYY-MM-DD');
      return { from: start, to: end, label: `Bulan ${now.format('MMMM YYYY')}` };
    }
    case 'half_year': {
      const isFirstHalf = now.month() < 6;
      const start = (isFirstHalf ? now.month(0) : now.month(6)).startOf('month').format('YYYY-MM-DD');
      const end = (isFirstHalf ? now.month(5) : now.month(11)).endOf('month').format('YYYY-MM-DD');
      const semLabel = isFirstHalf ? 'Semester 1' : 'Semester 2';
      return { from: start, to: end, label: `${semLabel} ${now.year()} (${start} s/d ${end})` };
    }
    case 'year': {
      const start = now.startOf('year').format('YYYY-MM-DD');
      const end = now.endOf('year').format('YYYY-MM-DD');
      return { from: start, to: end, label: `Tahun ${now.year()} (${start} s/d ${end})` };
    }
    case 'custom': {
      const from = date_from || null;
      const to = date_to || null;
      const label =
        from && to
          ? `${from} s/d ${to}`
          : from
            ? `Mulai ${from}`
            : to
              ? `Sampai ${to}`
              : 'Semua Waktu';
      return { from, to, label };
    }
    default: {
      if (date_from || date_to) {
        return resolveDateRange({ period: 'custom', date_from, date_to });
      }
      return { from: null, to: null, label: PERIOD_LABELS.all };
    }
  }
}

function formatFormDataSummary(formData, fieldsMap) {
  if (!formData || typeof formData !== 'object') return '-';
  const parts = Object.entries(formData)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .map(([key, val]) => {
      const label = fieldsMap[key] || key.replace(/_/g, ' ');
      const textVal = typeof val === 'boolean' ? (val ? 'Ya' : 'Tidak') : String(val);
      return `${label}: ${textVal}`;
    });
  return parts.length > 0 ? parts.join(' | ') : '-';
}

function styleHeaderRow(row) {
  row.height = 26;
  row.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111111' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF111111' } },
      bottom: { style: 'medium', color: { argb: 'FFC9A24B' } },
      left: { style: 'thin', color: { argb: 'FF333333' } },
      right: { style: 'thin', color: { argb: 'FF333333' } },
    };
  });
}

async function generateBookingsExcel(filters = {}) {
  const { period = 'all', date_from, date_to, category_id, event_id, status, payment_status, search } =
    filters;

  const range = resolveDateRange({ period, date_from, date_to });

  const where = {};
  if (status) where.status = status;
  if (category_id) where.category_id = category_id;
  if (event_id) where.event_id = event_id;
  if (range.from || range.to) {
    where.booking_date = {};
    if (range.from) where.booking_date[Op.gte] = range.from;
    if (range.to) where.booking_date[Op.lte] = range.to;
  }

  const paymentInclude = {
    model: Payment,
    as: 'payment',
    required: Boolean(payment_status),
  };
  if (payment_status) {
    paymentInclude.where = { status: payment_status };
  }

  const [bookingRows, allFields, businessSetting, selectedCategory] = await Promise.all([
    Booking.findAll({
      where,
      include: [
        { model: User, as: 'user', attributes: ['name', 'email', 'phone'] },
        { model: Category, as: 'category', attributes: ['id', 'name', 'booking_type'] },
        { model: Event, as: 'event', attributes: ['id', 'name', 'venue'], required: false },
        paymentInclude,
      ],
      order: [
        ['booking_date', 'ASC'],
        ['start_time', 'ASC'],
        ['created_at', 'DESC'],
      ],
    }),
    CategoryFormField.findAll({ attributes: ['category_id', 'field_key', 'label'] }),
    Setting.findByPk('business'),
    category_id ? Category.findByPk(category_id, { attributes: ['name', 'slug'] }) : null,
  ]);

  let bookings = bookingRows.map((r) => r.get({ plain: true }));
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    bookings = bookings.filter(
      (b) =>
        (b.booking_code || '').toLowerCase().includes(q) ||
        (b.user?.name || '').toLowerCase().includes(q) ||
        (b.user?.email || '').toLowerCase().includes(q) ||
        (b.event?.name || '').toLowerCase().includes(q)
    );
  }

  // Build per-category field_key -> label lookup
  const fieldsByCat = {};
  for (const f of allFields) {
    if (!fieldsByCat[f.category_id]) fieldsByCat[f.category_id] = {};
    fieldsByCat[f.category_id][f.field_key] = f.label;
  }

  // Load Event Slots for Sheet 2 (matching date range / category / event)
  const eventWhere = {};
  if (category_id) eventWhere.category_id = category_id;
  if (event_id) eventWhere.id = event_id;

  const eventDateWhere = {};
  if (range.from || range.to) {
    eventDateWhere.event_date = {};
    if (range.from) eventDateWhere.event_date[Op.gte] = range.from;
    if (range.to) eventDateWhere.event_date[Op.lte] = range.to;
  }

  const eventsWithSlots = await Event.findAll({
    where: eventWhere,
    include: [
      { model: Category, as: 'category', attributes: ['name'] },
      {
        model: EventDate,
        as: 'dates',
        where: Object.keys(eventDateWhere).length ? eventDateWhere : undefined,
        required: true,
        include: [
          {
            model: EventSlot,
            as: 'slots',
            required: false,
            include: [
              {
                model: Booking,
                as: 'bookings',
                where: { status: { [Op.ne]: 'CANCELLED' } },
                required: false,
                include: [{ model: User, as: 'user', attributes: ['name'] }],
              },
            ],
          },
        ],
      },
    ],
    order: [
      ['name', 'ASC'],
      [{ model: EventDate, as: 'dates' }, 'event_date', 'ASC'],
      [{ model: EventDate, as: 'dates' }, { model: EventSlot, as: 'slots' }, 'start_time', 'ASC'],
    ],
  });

  const studioName = businessSetting?.value?.name || 'Photography Studio';
  const exportedAt = nowJakarta().format('DD MMM YYYY HH:mm') + ' WIB';

  const workbook = new ExcelJS.Workbook();
  workbook.creator = studioName;
  workbook.created = new Date();

  // ===================== SHEET 1: DATA BOOKING =====================
  const sheet = workbook.addWorksheet('Data Booking', {
    views: [{ state: 'frozen', ySplit: 5 }],
  });

  sheet.mergeCells('A1:S1');
  sheet.getCell('A1').value = `${studioName} — LAPORAN DATA BOOKING`;
  sheet.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF111111' } };
  sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(1).height = 26;

  sheet.mergeCells('A2:S2');
  const filterMeta = [
    `Periode: ${range.label}`,
    `Kategori: ${selectedCategory ? selectedCategory.name : 'Semua Kategori'}`,
    status ? `Status: ${status}` : null,
    payment_status ? `Pembayaran: ${payment_status}` : null,
    `Diekspor: ${exportedAt}`,
  ]
    .filter(Boolean)
    .join('   •   ');
  sheet.getCell('A2').value = filterMeta;
  sheet.getCell('A2').font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF555555' } };

  sheet.mergeCells('A3:S3');
  sheet.getCell('A3').value = `Total Data: ${bookings.length} booking`;
  sheet.getCell('A3').font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFA88232' } };

  sheet.addRow([]); // row 4 spacer

  const headers = [
    'No',
    'Kode Booking',
    'Tanggal Sesi',
    'Jam Slot',
    'Kategori',
    'Paket',
    'Tipe',
    'Event / Lokasi',
    'Nama Klien',
    'Email',
    'Telepon',
    'Peserta',
    'Detail Form Dinamis',
    'Catatan',
    'Metode Bayar',
    'Status Bayar',
    'Status Booking',
    'Total Harga (Rp)',
    'Dibuat Pada',
  ];

  const headerRow = sheet.addRow(headers); // row 5
  styleHeaderRow(headerRow);

  const colWidths = [6, 20, 14, 15, 24, 20, 15, 32, 22, 26, 16, 10, 38, 28, 14, 20, 15, 18, 18];
  colWidths.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });

  bookings.forEach((b, idx) => {
    const slotLabel =
      b.start_time && b.end_time
        ? `${formatTimeShort(b.start_time)} - ${formatTimeShort(b.end_time)}`
        : '-';
    const eventOrLoc =
      b.category?.booking_type === 'EVENT_SLOT'
        ? [b.event?.name, b.event?.venue].filter(Boolean).join(' — ')
        : b.location_text || '-';

    const row = sheet.addRow([
      idx + 1,
      b.booking_code,
      b.booking_date,
      slotLabel,
      b.category?.name || '-',
      b.package_name || '-',
      b.category?.booking_type || '-',
      eventOrLoc,
      b.user?.name || '-',
      b.user?.email || '-',
      b.user?.phone || '-',
      Number(b.participants || 1),
      formatFormDataSummary(b.form_data, fieldsByCat[b.category_id] || {}),
      b.notes || '-',
      b.payment?.method || '-',
      b.payment?.status || 'UNPAID',
      b.status,
      Number(b.total_price || 0),
      b.created_at ? dayjs(b.created_at).format('YYYY-MM-DD HH:mm') : '-',
    ]);

    row.alignment = { vertical: 'top', wrapText: true };
    row.getCell(1).alignment = { horizontal: 'center', vertical: 'top' };
    row.getCell(12).alignment = { horizontal: 'center', vertical: 'top' };
    row.getCell(18).numFmt = '"Rp "#,##0';
    row.getCell(18).alignment = { horizontal: 'right', vertical: 'top' };

    if (idx % 2 === 1) {
      row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
      });
    }
    row.eachCell((cell) => {
      cell.border = {
        bottom: { style: 'hair', color: { argb: 'FFE5E5E5' } },
      };
    });
  });

  // Summary Total Row
  const totalParticipants = sumBy(
    bookings.filter((b) => b.status !== 'CANCELLED'),
    (b) => Number(b.participants || 1)
  );
  const totalNonCancelledPrice = sumBy(
    bookings.filter((b) => b.status !== 'CANCELLED'),
    (b) => Number(b.total_price || 0)
  );
  const totalPaidPrice = sumBy(
    bookings.filter((b) => b.payment?.status === 'PAID'),
    (b) => Number(b.total_price || 0)
  );

  const summaryRow = sheet.addRow([
    '',
    'TOTAL (NON-CANCELLED)',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    totalParticipants,
    '',
    '',
    '',
    `Lunas: Rp ${totalPaidPrice.toLocaleString('id-ID')}`,
    `${bookings.length} booking`,
    totalNonCancelledPrice,
    '',
  ]);
  summaryRow.height = 24;
  summaryRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF111111' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5EFE0' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FFC9A24B' } },
      bottom: { style: 'medium', color: { argb: 'FF111111' } },
    };
  });
  summaryRow.getCell(12).alignment = { horizontal: 'center', vertical: 'middle' };
  summaryRow.getCell(18).numFmt = '"Rp "#,##0';
  summaryRow.getCell(18).alignment = { horizontal: 'right', vertical: 'middle' };

  // ===================== SHEET 2: RINGKASAN & SLOT EVENT =====================
  const summarySheet = workbook.addWorksheet('Ringkasan & Slot');

  summarySheet.mergeCells('A1:H1');
  summarySheet.getCell('A1').value = `${studioName} — RINGKASAN KATEGORI & REKAP SLOT EVENT`;
  summarySheet.getCell('A1').font = { name: 'Calibri', size: 13, bold: true };
  summarySheet.getRow(1).height = 24;

  summarySheet.mergeCells('A2:H2');
  summarySheet.getCell('A2').value = filterMeta;
  summarySheet.getCell('A2').font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF555555' } };

  summarySheet.addRow([]);

  // Table A: Category Summary
  const catTitleRow = summarySheet.addRow(['RINGKASAN PER KATEGORI']);
  catTitleRow.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFA88232' } };

  const catHead = summarySheet.addRow([
    'Kategori',
    'Total Booking',
    'Aktif (Non-Cancel)',
    'Dibatalkan',
    'Total Peserta',
    'Total Nilai (Non-Cancel)',
    'Total Lunas (PAID)',
    'Belum Lunas',
  ]);
  styleHeaderRow(catHead);

  const byCat = groupBy(bookings, (b) => b.category?.name || 'Lainnya');
  Object.entries(byCat).forEach(([catName, items]) => {
    const active = items.filter((b) => b.status !== 'CANCELLED');
    const cancelled = items.filter((b) => b.status === 'CANCELLED');
    const paidSum = sumBy(
      items.filter((b) => b.payment?.status === 'PAID'),
      (b) => Number(b.total_price || 0)
    );
    const activeSum = sumBy(active, (b) => Number(b.total_price || 0));

    const r = summarySheet.addRow([
      catName,
      items.length,
      active.length,
      cancelled.length,
      sumBy(active, (b) => Number(b.participants || 1)),
      activeSum,
      paidSum,
      Math.max(activeSum - paidSum, 0),
    ]);
    [6, 7, 8].forEach((colIdx) => {
      r.getCell(colIdx).numFmt = '"Rp "#,##0';
      r.getCell(colIdx).alignment = { horizontal: 'right' };
    });
  });

  summarySheet.addRow([]);
  summarySheet.addRow([]);

  // Table B: Event Slot Occupancy Recap
  const slotTitleRow = summarySheet.addRow(['REKAP KUOTA & PEMESAN SLOT EVENT']);
  slotTitleRow.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFA88232' } };

  const slotHead = summarySheet.addRow([
    'Event',
    'Tanggal',
    'Jam Slot',
    'Kapasitas',
    'Terisi',
    'Sisa Kuota',
    'Status Slot',
    'Pemesan Aktif (Kode — Nama)',
  ]);
  styleHeaderRow(slotHead);

  let slotCount = 0;
  for (const ev of eventsWithSlots) {
    const evPlain = ev.get({ plain: true });
    for (const d of evPlain.dates || []) {
      for (const s of d.slots || []) {
        slotCount += 1;
        const remaining = Math.max(s.capacity - s.booked_count, 0);
        const slotStatus = !s.is_active ? 'NONAKTIF' : remaining === 0 ? 'PENUH' : 'Tersedia';
        const bookerList = (s.bookings || [])
          .map((bk) => `${bk.booking_code} (${bk.user?.name || '-'}, ${bk.participants} org)`)
          .join('; ');

        const sr = summarySheet.addRow([
          evPlain.name,
          d.event_date,
          `${formatTimeShort(s.start_time)} - ${formatTimeShort(s.end_time)}`,
          s.capacity,
          s.booked_count,
          remaining,
          slotStatus,
          bookerList || '-',
        ]);
        sr.alignment = { vertical: 'top', wrapText: true };
        [4, 5, 6].forEach((c) => {
          sr.getCell(c).alignment = { horizontal: 'center', vertical: 'top' };
        });
      }
    }
  }

  if (slotCount === 0) {
    summarySheet.addRow(['Tidak ada jadwal slot event pada rentang/filter ini.']);
  }

  [28, 14, 16, 14, 14, 22, 22, 42].forEach((w, idx) => {
    summarySheet.getColumn(idx + 1).width = w;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const slugPart = selectedCategory ? `-${selectedCategory.slug}` : '';
  const periodPart = period === 'custom' && range.from ? `${range.from}_${range.to || 'now'}` : period;
  const filename = `Laporan-Booking-${periodPart}${slugPart}-${nowJakarta().format('YYYYMMDD')}.xlsx`;

  return { buffer: Buffer.from(buffer), filename };
}

module.exports = {
  resolveDateRange,
  generateBookingsExcel,
};
