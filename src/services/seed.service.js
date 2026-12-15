const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const {
  Op,
  withTransaction,
  User,
  Category,
  CategoryPackage,
  CategoryFormField,
  Event,
  EventDate,
  EventSlot,
  BlockedDate,
  Booking,
  Payment,
  Setting,
} = require('../models');
const slotService = require('./slot.service');
const { nowJakarta } = require('../utils/format');

const SAMPLE_CLIENT_EMAILS = ['rina@example.com', 'dika@example.com'];
const SAMPLE_ADMIN_EMAIL = 'admin@studio.test';
const SAMPLE_CATEGORY_SLUGS = [
  'cosplay-inside-event',
  'cosplay-outside-event',
  'engagement',
  'photo-call',
  'wedding',
];
const SAMPLE_EVENT_NAMES = ['Comifuro Surabaya 2027', 'Anime Fest Jatim'];
const SAMPLE_BLOCKED_REASONS = [
  'Libur Studio & Maintenance Peralatan',
  'Jadwal Wedding Penuh (Internal)',
];
const SAMPLE_BOOKING_SUFFIXES = ['CF01', 'CF02', 'AF01', 'CF03', 'OUT1', 'ENG1', 'PCL1', 'WED1'];

// ---- Pure-Node PNG generator for crisp placeholder QRIS & Logo images ----
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function buildPng(width, height, getPixelRgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = getPixelRgb(x, y);
      const offset = rowStart + 1 + x * 3;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function generatePlaceholderAssets() {
  // Vercel serverless filesystem is read-only; only write local placeholders outside Vercel
  if (env.isVercel) return false;

  try {
    const qrisDir = path.resolve(__dirname, '../../uploads/qris');
    const logoDir = path.resolve(__dirname, '../../uploads/logos');
    fs.mkdirSync(qrisDir, { recursive: true });
    fs.mkdirSync(logoDir, { recursive: true });

    const grid = 25;
    const cell = 8;
    const pad = 20;
    const qrisSize = grid * cell + pad * 2;

    const isFinder = (gx, gy, ox, oy) => {
      const dx = gx - ox;
      const dy = gy - oy;
      if (dx < 0 || dy < 0 || dx >= 7 || dy >= 7) return null;
      if (dx === 0 || dx === 6 || dy === 0 || dy === 6) return true;
      if (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4) return true;
      return false;
    };

    const qrisPng = buildPng(qrisSize, qrisSize, (x, y) => {
      if (x < pad || y < pad || x >= qrisSize - pad || y >= qrisSize - pad) {
        if (x < 4 || y < 4 || x >= qrisSize - 4 || y >= qrisSize - 4) return [17, 17, 17];
        return [255, 255, 255];
      }
      const gx = Math.floor((x - pad) / cell);
      const gy = Math.floor((y - pad) / cell);

      const f1 = isFinder(gx, gy, 0, 0);
      const f2 = isFinder(gx, gy, grid - 7, 0);
      const f3 = isFinder(gx, gy, 0, grid - 7);
      if (f1 !== null) return f1 ? [17, 17, 17] : [255, 255, 255];
      if (f2 !== null) return f2 ? [17, 17, 17] : [255, 255, 255];
      if (f3 !== null) return f3 ? [17, 17, 17] : [255, 255, 255];

      if (gx >= 10 && gx <= 14 && gy >= 10 && gy <= 14) {
        if (gx === 10 || gx === 14 || gy === 10 || gy === 14) return [201, 162, 75];
        return [17, 17, 17];
      }

      const hash = (gx * 37 + gy * 73 + gx * gy * 13) % 7;
      return hash < 3 ? [17, 17, 17] : [255, 255, 255];
    });

    fs.writeFileSync(path.join(qrisDir, 'placeholder-qris.png'), qrisPng);

    const logoPng = buildPng(120, 120, (x, y) => {
      if (x < 6 || y < 6 || x >= 114 || y >= 114) return [17, 17, 17];
      if (x === 14 || y === 14 || x === 105 || y === 105) return [201, 162, 75];
      const dx = x - 60;
      const dy = y - 60;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= 30 && dist >= 22) return [17, 17, 17];
      if (dist <= 11) return [201, 162, 75];
      return [255, 255, 255];
    });

    fs.writeFileSync(path.join(logoDir, 'studio-logo.png'), logoPng);
    return true;
  } catch (err) {
    console.warn('[SEED] Placeholder lokal dilewati:', err.message);
    return false;
  }
}

const CATEGORIES_SPEC = [
  {
    slug: 'cosplay-inside-event',
    name: 'Cosplay – Inside Event',
    description:
      'Sesi foto cosplay cepat & terarah di dalam area event/konvensi. Pilih paket, event, tanggal, dan jam slot yang tersedia.',
    booking_type: 'EVENT_SLOT',
    base_price: 65000,
    max_bookings_per_day: null,
    location_label: 'Venue Event',
    sort_order: 1,
    packages: [
      {
        name: 'Basic',
        price: 65000,
        features: [
          'Hingga 10 Foto yang Diedit',
          'Retouching Dasar',
          'Semua File Mentah (JPG)',
        ],
      },
      {
        name: 'Standard',
        price: 120000,
        is_popular: true,
        features: [
          '1 Spesial Foto Edit',
          'Semua File Mentah (JPG)',
          'Hingga 10 Foto yang Diedit',
          'Retouching Dasar',
        ],
      },
      {
        name: 'Premium',
        price: 150000,
        features: [
          '2 Spesial Foto Edit',
          'Hingga 15 Foto yang Diedit',
          'Semua File Mentah (JPG)',
          'Retouching Dasar',
        ],
      },
    ],
    fields: [
      {
        field_key: 'character_name',
        label: 'Nama Karakter',
        field_type: 'text',
        placeholder: 'Contoh: Frieren / Raiden Shogun',
        is_required: true,
      },
      {
        field_key: 'series_name',
        label: 'Asal Series (Anime / Game)',
        field_type: 'text',
        placeholder: 'Contoh: Sousou no Frieren / Genshin Impact',
        is_required: true,
      },
      {
        field_key: 'costume_notes',
        label: 'Catatan Kostum & Properti',
        field_type: 'textarea',
        placeholder: 'Misal: membawa senjata prop panjang, butuh lighting dramatis',
        is_required: false,
      },
    ],
  },
  {
    slug: 'cosplay-outside-event',
    name: 'Cosplay – Outside Event',
    description:
      'Pemotretan cosplay privat di lokasi pilihan Anda (outdoor, studio, atau bangunan tematik) dengan arahan konsep penuh.',
    booking_type: 'DATE_LOCATION',
    base_price: 75000,
    max_bookings_per_day: 2,
    location_label: 'Lokasi Pemotretan',
    sort_order: 2,
    packages: [
      {
        name: 'Basic',
        price: 75000,
        features: [
          'Hingga 10 Foto yang Diedit',
          'Retouching Dasar',
          'Semua File Mentah (JPG)',
          'Hanya berlaku untuk Area Plat AG',
        ],
      },
      {
        name: 'Standard',
        price: 150000,
        is_popular: true,
        features: [
          '1 Spesial Foto Edit',
          'Semua File Mentah (JPG)',
          'Hingga 10 Foto yang Diedit',
          'Retouching Dasar',
        ],
      },
      {
        name: 'Premium',
        price: 200000,
        features: [
          '2 Spesial Foto Edit',
          'Hingga 15 Foto yang Diedit',
          'Semua File Mentah (JPG)',
          'Retouching Dasar',
        ],
      },
    ],
    fields: [
      {
        field_key: 'character_name',
        label: 'Nama Karakter',
        field_type: 'text',
        placeholder: 'Contoh: Gojo Satoru',
        is_required: true,
      },
      {
        field_key: 'series_name',
        label: 'Asal Series (Anime / Game)',
        field_type: 'text',
        placeholder: 'Contoh: Jujutsu Kaisen',
        is_required: true,
      },
      {
        field_key: 'outfit_count',
        label: 'Jumlah Kostum',
        field_type: 'number',
        placeholder: '1',
        is_required: false,
      },
      {
        field_key: 'concept_notes',
        label: 'Catatan Konsep & Referensi',
        field_type: 'textarea',
        placeholder: 'Ceritakan mood, warna, atau link board referensi Anda',
        is_required: false,
      },
    ],
  },
  {
    slug: 'engagement',
    name: 'Engagement',
    description:
      'Dokumentasi momen lamaran dan sesi potret pasangan dengan sentuhan editorial yang hangat dan abadi.',
    booking_type: 'DATE_LOCATION',
    base_price: 500000,
    max_bookings_per_day: 1,
    location_label: 'Alamat Lokasi Acara',
    sort_order: 3,
    packages: [
      {
        name: 'Couple Session',
        price: 500000,
        features: [
          'Foto pasangan',
          'Digital JPG',
          'Basic retouching',
          '15–20 foto edited',
          'Durasi ±1,5 jam',
        ],
      },
      {
        name: 'Dokumentasi Lamaran',
        price: 800000,
        original_price: 1000000,
        is_popular: true,
        features: [
          '25–30 foto edited',
          'Dokumentasi prosesi utama',
          'Foto pasangan',
          'Candid moments',
          'Basic retouching',
        ],
      },
    ],
    fields: [
      {
        field_key: 'partner_name',
        label: 'Nama Pasangan',
        field_type: 'text',
        placeholder: 'Contoh: Dika & Nadia',
        is_required: true,
      },
      {
        field_key: 'concept',
        label: 'Konsep Sesi',
        field_type: 'select',
        options: ['Outdoor', 'Indoor', 'Studio'],
        is_required: true,
      },
    ],
  },
  {
    slug: 'photo-call',
    name: 'Photo Call — Personal / Casual',
    description:
      'Foto sesi singkat & casual untuk personal. Cocok untuk foto santai, outfit, atau profile photo.',
    booking_type: 'DATE_LOCATION',
    base_price: 25000,
    max_bookings_per_day: 3,
    location_label: 'Lokasi Pemotretan',
    sort_order: 4,
    packages: [
      {
        name: 'Mini',
        price: 25000,
        features: [
          'Hingga 5 Foto yang Diedit',
          'Retouching Dasar',
          'File Digital JPG',
          'Durasi sesi ±15–20 menit',
        ],
      },
      {
        name: 'Standard',
        price: 50000,
        is_popular: true,
        features: [
          'Hingga 10 Foto yang Diedit',
          'Retouching Dasar',
          'File Digital JPG',
          'Durasi sesi ±30 menit',
        ],
      },
      {
        name: 'Plus',
        price: 75000,
        features: [
          'Hingga 15 Foto yang Diedit',
          'Retouching Dasar',
          'File Digital JPG',
          'Durasi sesi ±45 menit',
        ],
      },
    ],
    fields: [
      {
        field_key: 'session_goal',
        label: 'Jenis Sesi',
        field_type: 'select',
        options: ['Portrait', 'Casual', 'Couple'],
        is_required: true,
      },
      {
        field_key: 'notes',
        label: 'Catatan Gaya / Outfit',
        field_type: 'textarea',
        placeholder: 'Misal: gaya editorial hitam-putih, golden hour',
        is_required: false,
      },
    ],
  },
  {
    slug: 'wedding',
    name: 'Wedding',
    description:
      'Liputan pernikahan lengkap mulai dari persiapan, akad/pemberkatan, hingga resepsi dengan hasil warna natural & timeless.',
    booking_type: 'DATE_LOCATION',
    base_price: 1500000,
    max_bookings_per_day: 1,
    location_label: 'Alamat Venue Pernikahan',
    sort_order: 5,
    packages: [
      {
        name: 'Ekonomis',
        price: 1500000,
        features: [
          'Semua file mentah foto (unlimited)',
          'Sampai 30 foto pilihan yang diedit',
          '1 Cetak foto ukuran besar + Bingkai',
        ],
      },
      {
        name: 'Standard',
        price: 4000000,
        is_popular: true,
        features: [
          'Full Day Service',
          'Semua file mentah + file video asli',
          '1 Menit Teaser / Highlight Video',
        ],
      },
      {
        name: 'Premium',
        price: 8500000,
        features: [
          '1 atau 2 Cetak foto ukuran besar',
          'Semua fasilitas di Paket Standard',
          '3–5 Menit Cinematic Wedding Film',
        ],
      },
    ],
    fields: [
      {
        field_key: 'groom_name',
        label: 'Nama Mempelai Pria',
        field_type: 'text',
        placeholder: 'Nama lengkap mempelai pria',
        is_required: true,
      },
      {
        field_key: 'bride_name',
        label: 'Nama Mempelai Wanita',
        field_type: 'text',
        placeholder: 'Nama lengkap mempelai wanita',
        is_required: true,
      },
      {
        field_key: 'ceremony_time',
        label: 'Jam Akad / Pemberkatan',
        field_type: 'text',
        placeholder: 'Contoh: 08:00 WIB',
        is_required: false,
      },
      {
        field_key: 'guest_count',
        label: 'Perkiraan Jumlah Tamu',
        field_type: 'number',
        placeholder: '300',
        is_required: false,
      },
    ],
  },
];

const DEFAULT_SETTINGS_SPEC = [
  {
    key: 'business',
    value: {
      name: 'LUMIÈRE ATELIER STUDIO',
      address: 'Jl. Tunjungan No. 88, Genteng, Surabaya',
      phone: '+62 811-2233-4455',
      email: 'hello@lumiereatelier.test',
      instagram: '@lumiere.atelier.id',
    },
  },
  {
    key: 'qris',
    value: {
      image_url: '/uploads/qris/placeholder-qris.png',
      account_name: 'LUMIERE ATELIER STUDIO',
      note: 'Scan kode QRIS di atas sesuai nominal tagihan, lalu unggah bukti transfer di halaman booking Anda.',
    },
  },
  {
    key: 'invoice_template',
    value: {
      logo_url: '/uploads/logos/studio-logo.png',
      brand_color: '#111111',
      accent_color: '#C9A24B',
      title: 'INVOICE',
      header_text:
        'Jl. Tunjungan No. 88, Surabaya • +62 811-2233-4455 • hello@lumiereatelier.test',
      footer_text: 'Terima kasih telah mempercayakan momen Anda kepada kami.',
      terms: [
        'Booking dianggap sah setelah pembayaran terverifikasi oleh tim studio.',
        'Perubahan jadwal (reschedule) maksimal dilakukan H-3 sebelum tanggal sesi.',
        'Untuk sesi Cosplay Inside Event, harap hadir 10 menit sebelum jam slot dimulai.',
      ],
      show_qris: true,
      show_signature: true,
      signature_name: 'Reza Mahendra — Lead Photographer',
      paper: 'A4',
      language: 'id',
    },
  },
  {
    key: 'booking_rules',
    value: {
      min_days_before: 1,
      max_days_ahead: 180,
    },
  },
];

/**
 * Seed sample dataset.
 * - mode: 'reset' wipes existing rows first (CLI fresh seed).
 * - mode: 'merge' is non-destructive (Admin UI): inserts missing sample items and skips existing rows.
 */
async function seedSampleData({ mode = 'merge' } = {}) {
  generatePlaceholderAssets();
  const today = nowJakarta().startOf('day');

  const logs = [];
  const counts = {
    users_created: 0,
    categories_created: 0,
    packages_created: 0,
    fields_created: 0,
    events_created: 0,
    blocked_dates_created: 0,
    bookings_created: 0,
    settings_created: 0,
    skipped: 0,
  };

  await withTransaction(async (transaction) => {
    if (mode === 'reset') {
      await Payment.destroy({ where: {}, transaction });
      await Booking.destroy({ where: {}, transaction });
      await BlockedDate.destroy({ where: {}, transaction });
      await EventSlot.destroy({ where: {}, transaction });
      await EventDate.destroy({ where: {}, transaction });
      await Event.destroy({ where: {}, transaction });
      await CategoryPackage.destroy({ where: {}, transaction });
      await CategoryFormField.destroy({ where: {}, transaction });
      await Category.destroy({ where: {}, transaction });
      await User.destroy({ where: {}, transaction });
      await Setting.destroy({ where: {}, transaction });
      logs.push({
        level: 'info',
        action: 'RESET',
        target: 'all_tables',
        detail: 'Data lama dibersihkan sebelum seeding ulang.',
      });
    }

    // 1. Users (admin@studio.test + rina & dika demo clients)
    const adminHash = await bcrypt.hash('Admin123!', 10);
    const clientHash = await bcrypt.hash('Client123!', 10);

    const userSpecs = [
      {
        name: 'Admin Studio',
        email: SAMPLE_ADMIN_EMAIL,
        phone: '0811-2233-4455',
        password_hash: adminHash,
        role: 'admin',
      },
      {
        name: 'Rina Kusuma',
        email: 'rina@example.com',
        phone: '0812-3456-7890',
        password_hash: clientHash,
        role: 'client',
      },
      {
        name: 'Dika Pratama',
        email: 'dika@example.com',
        phone: '0813-9876-5432',
        password_hash: clientHash,
        role: 'client',
      },
    ];

    const userByEmail = {};
    for (const uSpec of userSpecs) {
      let existing = await User.findOne({ where: { email: uSpec.email }, transaction });
      if (!existing) {
        existing = await User.create(uSpec, { transaction });
        counts.users_created += 1;
        logs.push({
          level: 'success',
          action: 'CREATED',
          target: `users:${uSpec.email}`,
          detail: `Akun sample ${uSpec.role} berhasil dibuat.`,
        });
      } else {
        counts.skipped += 1;
        logs.push({
          level: 'muted',
          action: 'SKIPPED',
          target: `users:${uSpec.email}`,
          detail: 'Akun sudah ada.',
        });
      }
      userByEmail[uSpec.email] = existing;
    }

    const adminUser =
      userByEmail[SAMPLE_ADMIN_EMAIL] ||
      (await User.findOne({ where: { role: 'admin' }, transaction }));
    const rinaUser = userByEmail['rina@example.com'];
    const dikaUser = userByEmail['dika@example.com'];

    // 2. Categories, Packages & Dynamic Form Fields
    const categoryMap = {};
    const packagesBySlug = {};

    for (const cat of CATEGORIES_SPEC) {
      let catRecord = await Category.findOne({ where: { slug: cat.slug }, transaction });
      if (!catRecord) {
        catRecord = await Category.create(
          {
            slug: cat.slug,
            name: cat.name,
            description: cat.description,
            booking_type: cat.booking_type,
            base_price: cat.base_price,
            max_bookings_per_day: cat.max_bookings_per_day,
            location_label: cat.location_label,
            sort_order: cat.sort_order,
            is_active: true,
          },
          { transaction }
        );
        counts.categories_created += 1;
        logs.push({
          level: 'success',
          action: 'CREATED',
          target: `categories:${cat.slug}`,
          detail: `Kategori "${cat.name}" ditambahkan.`,
        });
      } else {
        counts.skipped += 1;
      }
      categoryMap[cat.slug] = catRecord;

      const pkgs = [];
      for (let idx = 0; idx < (cat.packages || []).length; idx += 1) {
        const p = cat.packages[idx];
        let pkgRecord = await CategoryPackage.findOne({
          where: { category_id: catRecord.id, name: p.name },
          transaction,
        });
        if (!pkgRecord) {
          pkgRecord = await CategoryPackage.create(
            {
              category_id: catRecord.id,
              name: p.name,
              description: p.description || null,
              price: p.price,
              original_price: p.original_price || null,
              features: p.features || [],
              is_popular: Boolean(p.is_popular),
              is_active: true,
              sort_order: idx,
            },
            { transaction }
          );
          counts.packages_created += 1;
        } else {
          counts.skipped += 1;
        }
        pkgs.push(pkgRecord);
      }
      packagesBySlug[cat.slug] = pkgs;

      for (let idx = 0; idx < (cat.fields || []).length; idx += 1) {
        const f = cat.fields[idx];
        const existingField = await CategoryFormField.findOne({
          where: { category_id: catRecord.id, field_key: f.field_key },
          transaction,
        });
        if (!existingField) {
          await CategoryFormField.create(
            {
              category_id: catRecord.id,
              field_key: f.field_key,
              label: f.label,
              field_type: f.field_type,
              placeholder: f.placeholder || null,
              options: f.options || null,
              is_required: Boolean(f.is_required),
              is_active: true,
              sort_order: idx,
            },
            { transaction }
          );
          counts.fields_created += 1;
        } else {
          counts.skipped += 1;
        }
      }
    }

    // 3. Events + Event Dates + Auto-Generated Slots
    const insideCat = categoryMap['cosplay-inside-event'];
    const cfDay1Date = today.add(14, 'day').format('YYYY-MM-DD');
    const cfDay2Date = today.add(15, 'day').format('YYYY-MM-DD');
    const afDay1Date = today.add(30, 'day').format('YYYY-MM-DD');

    async function ensureEventWithDates(eventSpec, dateSpecs) {
      let ev = await Event.findOne({
        where: { name: eventSpec.name, category_id: insideCat.id },
        transaction,
      });
      if (!ev) {
        ev = await Event.create(
          {
            category_id: insideCat.id,
            ...eventSpec,
            is_active: true,
          },
          { transaction }
        );
        counts.events_created += 1;
        logs.push({
          level: 'success',
          action: 'CREATED',
          target: `events:${eventSpec.name}`,
          detail: 'Event sample dan slotnya berhasil dibuat.',
        });
      } else {
        counts.skipped += 1;
        logs.push({
          level: 'muted',
          action: 'SKIPPED',
          target: `events:${eventSpec.name}`,
          detail: 'Event sudah ada.',
        });
      }

      const slotGroups = [];
      for (const dSpec of dateSpecs) {
        let ed = await EventDate.findOne({
          where: { event_id: ev.id, event_date: dSpec.event_date },
          transaction,
        });
        let slots = [];
        if (!ed) {
          // If event already existed with other dates in merge mode, still add this missing date or reuse first
          ed = await EventDate.create(
            {
              event_id: ev.id,
              ...dSpec,
              is_active: true,
            },
            { transaction }
          );
          slots = await slotService.generateSlots(ed.id, transaction);
        } else {
          slots = await EventSlot.findAll({
            where: { event_date_id: ed.id },
            order: [['start_time', 'ASC']],
            transaction,
          });
        }
        slotGroups.push({ eventDate: ed, slots });
      }
      return { event: ev, slotGroups };
    }

    const cfBundle = await ensureEventWithDates(
      {
        name: 'Comifuro Surabaya 2027',
        venue: 'Grand City Convention Hall',
        city: 'Surabaya',
        description:
          'Event kreator komik & cosplay terbesar di Jawa Timur. Titik temu fotografer di lobi utara dekat area photowall.',
      },
      [
        {
          event_date: cfDay1Date,
          start_time: '10:00:00',
          end_time: '15:00:00',
          slot_duration_min: 30,
          capacity_per_slot: 3,
          price: 150000,
        },
        {
          event_date: cfDay2Date,
          start_time: '10:00:00',
          end_time: '15:00:00',
          slot_duration_min: 30,
          capacity_per_slot: 3,
          price: 150000,
        },
      ]
    );

    const afBundle = await ensureEventWithDates(
      {
        name: 'Anime Fest Jatim',
        venue: 'Jatim Expo International',
        city: 'Surabaya',
        description:
          'Festival budaya pop Jepang & kompetisi cosplay. Sesi kilat 20 menit per slot dengan lighting portable.',
      },
      [
        {
          event_date: afDay1Date,
          start_time: '11:00:00',
          end_time: '14:00:00',
          slot_duration_min: 20,
          capacity_per_slot: 2,
          price: 125000,
        },
      ]
    );

    const comifuro = cfBundle.event;
    const animeFest = afBundle.event;
    const cfDate1Slots = cfBundle.slotGroups[0]?.slots || [];
    const cfDate2Slots = cfBundle.slotGroups[1]?.slots || [];
    const afDate1Slots = afBundle.slotGroups[0]?.slots || [];

    // 4. Blocked Dates
    const blockedSpecs = [
      {
        category_id: null,
        blocked_date: today.add(7, 'day').format('YYYY-MM-DD'),
        reason: SAMPLE_BLOCKED_REASONS[0],
      },
      {
        category_id: categoryMap.wedding.id,
        blocked_date: today.add(21, 'day').format('YYYY-MM-DD'),
        reason: SAMPLE_BLOCKED_REASONS[1],
      },
    ];

    for (const bSpec of blockedSpecs) {
      const existingBlock = await BlockedDate.findOne({
        where: {
          [Op.or]: [
            { reason: bSpec.reason },
            { category_id: bSpec.category_id, blocked_date: bSpec.blocked_date },
          ],
        },
        transaction,
      });
      if (!existingBlock) {
        await BlockedDate.create(bSpec, { transaction });
        counts.blocked_dates_created += 1;
      } else {
        counts.skipped += 1;
      }
    }

    // 5. Sample Bookings (8 bookings)
    const codePrefix = today.format('YYYYMMDD');

    const sampleBookingsSpec = [
      {
        suffix: 'CF01',
        user: rinaUser,
        category: insideCat,
        pkg: packagesBySlug['cosplay-inside-event']?.[2],
        event: comifuro,
        slot: cfDate1Slots[0],
        bookingDate: cfDay1Date,
        participants: 3,
        formData: {
          character_name: 'Frieren, Fern & Stark',
          series_name: 'Sousou no Frieren',
          costume_notes: 'Grup 3 orang dengan staff Frieren',
        },
        notes: 'Ketemu di pintu lobi utara 10 menit sebelum slot.',
        totalPrice: 450000,
        status: 'CONFIRMED',
        paymentMethod: 'QRIS',
        paymentStatus: 'PAID',
        adminNote: 'Lunas via QRIS BCA',
      },
      {
        suffix: 'CF02',
        user: dikaUser,
        category: insideCat,
        pkg: packagesBySlug['cosplay-inside-event']?.[1],
        event: comifuro,
        slot: cfDate1Slots[1],
        bookingDate: cfDay1Date,
        participants: 2,
        formData: {
          character_name: 'Gojo Satoru & Geto Suguru',
          series_name: 'Jujutsu Kaisen',
          costume_notes: 'Versi seragam Jujutsu High',
        },
        totalPrice: 240000,
        status: 'PENDING',
        paymentMethod: 'QRIS',
        paymentStatus: 'WAITING_VERIFICATION',
      },
      {
        suffix: 'AF01',
        user: rinaUser,
        category: insideCat,
        pkg: packagesBySlug['cosplay-inside-event']?.[0],
        event: animeFest,
        slot: afDate1Slots[0],
        bookingDate: afDay1Date,
        participants: 2,
        formData: {
          character_name: 'Kafka & Blade',
          series_name: 'Honkai: Star Rail',
        },
        totalPrice: 130000,
        status: 'CONFIRMED',
        paymentMethod: 'OTS',
        paymentStatus: 'UNPAID',
      },
      {
        suffix: 'CF03',
        user: dikaUser,
        category: insideCat,
        pkg: packagesBySlug['cosplay-inside-event']?.[1],
        event: comifuro,
        slot: cfDate2Slots[2],
        bookingDate: cfDay2Date,
        participants: 1,
        formData: {
          character_name: 'Denji',
          series_name: 'Chainsaw Man',
        },
        notes: 'Jadwal bentrok, dibatalkan.',
        totalPrice: 120000,
        status: 'CANCELLED',
        paymentMethod: 'OTS',
        paymentStatus: 'UNPAID',
      },
      {
        suffix: 'OUT1',
        user: rinaUser,
        category: categoryMap['cosplay-outside-event'],
        pkg: packagesBySlug['cosplay-outside-event']?.[1],
        bookingDate: today.add(10, 'day').format('YYYY-MM-DD'),
        locationText: 'Kota Lama Surabaya — Kawasan Gedung Internatio',
        locationUrl: 'https://maps.google.com/?q=Kota+Lama+Surabaya',
        participants: 1,
        formData: {
          character_name: 'Violet Evergarden',
          series_name: 'Violet Evergarden',
          outfit_count: 1,
          concept_notes: 'Nuansa klasik Eropa saat sore golden hour',
        },
        totalPrice: 150000,
        status: 'PENDING',
        paymentMethod: 'QRIS',
        paymentStatus: 'WAITING_VERIFICATION',
      },
      {
        suffix: 'ENG1',
        user: dikaUser,
        category: categoryMap.engagement,
        pkg: packagesBySlug.engagement?.[1],
        bookingDate: today.add(25, 'day').format('YYYY-MM-DD'),
        locationText: 'Plataran Heritage, Jl. Embong Malang No. 45, Surabaya',
        participants: 2,
        formData: {
          partner_name: 'Dika & Nadia',
          concept: 'Indoor',
        },
        notes: 'Acara dimulai pukul 10.00 WIB, mohon hadir 30 menit sebelumnya.',
        totalPrice: 800000,
        status: 'CONFIRMED',
        paymentMethod: 'QRIS',
        paymentStatus: 'PAID',
        adminNote: 'Terverifikasi lunas',
      },
      {
        suffix: 'PCL1',
        user: rinaUser,
        category: categoryMap['photo-call'],
        pkg: packagesBySlug['photo-call']?.[1],
        bookingDate: today.subtract(4, 'day').format('YYYY-MM-DD'),
        locationText: 'Taman Bungkul & Area Kafe Darmo, Surabaya',
        participants: 1,
        formData: {
          session_goal: 'Portrait',
          notes: 'Monokrom & street portrait',
        },
        totalPrice: 50000,
        status: 'COMPLETED',
        paymentMethod: 'OTS',
        paymentStatus: 'PAID',
        adminNote: 'Bayar tunai di lokasi',
      },
      {
        suffix: 'WED1',
        user: dikaUser,
        category: categoryMap.wedding,
        pkg: packagesBySlug.wedding?.[1],
        bookingDate: today.add(45, 'day').format('YYYY-MM-DD'),
        locationText: 'Shangri-La Hotel Ballroom, Jl. Mayjen Sungkono, Surabaya',
        participants: 2,
        formData: {
          groom_name: 'Dika Pratama',
          bride_name: 'Nadia Larasati',
          ceremony_time: '08:00 WIB',
          guest_count: 350,
        },
        notes: 'Butuh 2 fotografer untuk akad dan resepsi siang.',
        totalPrice: 4000000,
        status: 'PENDING',
        paymentMethod: 'OTS',
        paymentStatus: 'UNPAID',
      },
    ];

    for (const item of sampleBookingsSpec) {
      const existingBooking = await Booking.findOne({
        where: { booking_code: { [Op.like]: `BK-%-${item.suffix}` } },
        transaction,
      });

      if (existingBooking) {
        counts.skipped += 1;
        continue;
      }

      if (item.slot && item.status !== 'CANCELLED') {
        const freshSlot = await EventSlot.findByPk(item.slot.id, { transaction });
        if (!freshSlot || freshSlot.booked_count + item.participants > freshSlot.capacity) {
          counts.skipped += 1;
          logs.push({
            level: 'warning',
            action: 'SKIPPED',
            target: `booking:${item.suffix}`,
            detail: 'Slot sudah terisi oleh data lain; booking sample dilewati.',
          });
          continue;
        }
        await EventSlot.increment(
          { booked_count: item.participants },
          { where: { id: freshSlot.id }, transaction }
        );
      }

      const booking = await Booking.create(
        {
          booking_code: `BK-${codePrefix}-${item.suffix}`,
          user_id: item.user.id,
          category_id: item.category.id,
          package_id: item.pkg ? item.pkg.id : null,
          package_name: item.pkg ? item.pkg.name : null,
          event_id: item.event ? item.event.id : null,
          event_slot_id: item.slot ? item.slot.id : null,
          booking_date: item.bookingDate,
          start_time: item.slot ? item.slot.start_time : null,
          end_time: item.slot ? item.slot.end_time : null,
          location_text: item.locationText || null,
          location_url: item.locationUrl || null,
          participants: item.participants,
          form_data: item.formData,
          notes: item.notes || null,
          total_price: item.totalPrice,
          status: item.status,
          invoice_email_sent: true,
        },
        { transaction }
      );

      await Payment.create(
        {
          booking_id: booking.id,
          method: item.paymentMethod,
          status: item.paymentStatus,
          amount: item.totalPrice,
          paid_at: item.paymentStatus === 'PAID' ? new Date() : null,
          verified_by: item.paymentStatus === 'PAID' && adminUser ? adminUser.id : null,
          admin_note: item.adminNote || null,
        },
        { transaction }
      );

      counts.bookings_created += 1;
    }

    if (counts.bookings_created > 0) {
      logs.push({
        level: 'success',
        action: 'CREATED',
        target: 'bookings',
        detail: `${counts.bookings_created} booking sample beserta pembayaran berhasil ditambahkan.`,
      });
    }

    // 6. Settings (only insert missing keys; preserve customized studio settings)
    for (const sSpec of DEFAULT_SETTINGS_SPEC) {
      const existingSetting = await Setting.findByPk(sSpec.key, { transaction });
      if (!existingSetting) {
        await Setting.create(sSpec, { transaction });
        counts.settings_created += 1;
        logs.push({
          level: 'success',
          action: 'CREATED',
          target: `settings:${sSpec.key}`,
          detail: 'Pengaturan default ditambahkan.',
        });
      } else {
        counts.skipped += 1;
      }
    }
  });

  return { mode, counts, logs };
}

/**
 * Safely delete ONLY sample records (sample bookings, sample events with 0 remaining bookings,
 * sample blocked dates, demo client accounts with 0 remaining bookings, and optionally sample
 * categories that have 0 bookings & 0 events). Never deletes admin accounts, real bookings,
 * real clients, or customized settings.
 */
async function cleanSampleData({ includeCategories = false } = {}) {
  const logs = [];
  const counts = {
    bookings_deleted: 0,
    payments_deleted: 0,
    events_deleted: 0,
    blocked_dates_deleted: 0,
    users_deleted: 0,
    categories_deleted: 0,
    preserved: 0,
  };

  await withTransaction(async (transaction) => {
    // 1. Delete sample bookings (matching sample booking code suffixes) & restore slot capacity
    const bookingWhere = {
      [Op.or]: SAMPLE_BOOKING_SUFFIXES.map((sfx) => ({
        booking_code: { [Op.like]: `BK-%-${sfx}` },
      })),
    };

    const sampleBookings = await Booking.findAll({
      where: bookingWhere,
      include: [{ model: EventSlot, as: 'slot' }],
      transaction,
    });

    for (const bk of sampleBookings) {
      if (bk.event_slot_id && bk.status !== 'CANCELLED' && bk.slot) {
        const decremented = Math.max(0, (bk.slot.booked_count || 0) - (bk.participants || 1));
        await bk.slot.update({ booked_count: decremented }, { transaction });
      }
      const paidDeleted = await Payment.destroy({
        where: { booking_id: bk.id },
        transaction,
      });
      counts.payments_deleted += paidDeleted;
      await bk.destroy({ transaction });
      counts.bookings_deleted += 1;
    }

    if (counts.bookings_deleted > 0) {
      logs.push({
        level: 'success',
        action: 'DELETED',
        target: 'bookings',
        detail: `${counts.bookings_deleted} booking sample (${counts.payments_deleted} pembayaran) dihapus & slot dipulihkan.`,
      });
    }

    // 2. Delete sample events if they have 0 remaining bookings
    const sampleEvents = await Event.findAll({
      where: { name: { [Op.in]: SAMPLE_EVENT_NAMES } },
      transaction,
    });

    for (const ev of sampleEvents) {
      const remainingBookings = await Booking.count({
        where: { event_id: ev.id },
        transaction,
      });
      if (remainingBookings > 0) {
        counts.preserved += 1;
        logs.push({
          level: 'warning',
          action: 'PRESERVED',
          target: `events:${ev.name}`,
          detail: `Dipertahankan karena masih ada ${remainingBookings} booking asli terkait.`,
        });
        continue;
      }

      const dates = await EventDate.findAll({
        where: { event_id: ev.id },
        attributes: ['id'],
        transaction,
      });
      const dateIds = dates.map((d) => d.id);
      if (dateIds.length > 0) {
        await EventSlot.destroy({ where: { event_date_id: { [Op.in]: dateIds } }, transaction });
        await EventDate.destroy({ where: { id: { [Op.in]: dateIds } }, transaction });
      }
      await ev.destroy({ transaction });
      counts.events_deleted += 1;
      logs.push({
        level: 'success',
        action: 'DELETED',
        target: `events:${ev.name}`,
        detail: 'Event sample dan jadwal slotnya dihapus.',
      });
    }

    // 3. Delete sample blocked dates
    const blockedDeleted = await BlockedDate.destroy({
      where: { reason: { [Op.in]: SAMPLE_BLOCKED_REASONS } },
      transaction,
    });
    counts.blocked_dates_deleted += blockedDeleted;
    if (blockedDeleted > 0) {
      logs.push({
        level: 'success',
        action: 'DELETED',
        target: 'blocked_dates',
        detail: `${blockedDeleted} tanggal blokir sample dihapus.`,
      });
    }

    // 4. Delete sample client accounts ONLY if 0 remaining bookings (never touch admin!)
    const sampleClients = await User.findAll({
      where: {
        email: { [Op.in]: SAMPLE_CLIENT_EMAILS },
        role: 'client',
      },
      transaction,
    });

    for (const u of sampleClients) {
      const remaining = await Booking.count({ where: { user_id: u.id }, transaction });
      if (remaining > 0) {
        counts.preserved += 1;
        logs.push({
          level: 'warning',
          action: 'PRESERVED',
          target: `users:${u.email}`,
          detail: `Akun demo dipertahankan karena masih memiliki ${remaining} booking asli.`,
        });
        continue;
      }
      await u.destroy({ transaction });
      counts.users_deleted += 1;
      logs.push({
        level: 'success',
        action: 'DELETED',
        target: `users:${u.email}`,
        detail: 'Akun klien demo dihapus.',
      });
    }

    // 5. Optionally delete sample categories if 0 bookings & 0 events depend on them
    if (includeCategories) {
      const sampleCategories = await Category.findAll({
        where: { slug: { [Op.in]: SAMPLE_CATEGORY_SLUGS } },
        transaction,
      });

      for (const cat of sampleCategories) {
        const bkCount = await Booking.count({ where: { category_id: cat.id }, transaction });
        const evCount = await Event.count({ where: { category_id: cat.id }, transaction });
        if (bkCount > 0 || evCount > 0) {
          counts.preserved += 1;
          logs.push({
            level: 'warning',
            action: 'PRESERVED',
            target: `categories:${cat.slug}`,
            detail: `Kategori dipertahankan (terkait ${bkCount} booking, ${evCount} event).`,
          });
          continue;
        }
        await CategoryPackage.destroy({ where: { category_id: cat.id }, transaction });
        await CategoryFormField.destroy({ where: { category_id: cat.id }, transaction });
        await BlockedDate.destroy({ where: { category_id: cat.id }, transaction });
        await cat.destroy({ transaction });
        counts.categories_deleted += 1;
        logs.push({
          level: 'success',
          action: 'DELETED',
          target: `categories:${cat.slug}`,
          detail: 'Kategori sample beserta paket & form dinamisnya dihapus.',
        });
      }
    }
  });

  if (logs.length === 0) {
    logs.push({
      level: 'muted',
      action: 'INFO',
      target: 'sample_data',
      detail: 'Tidak ada data sample tersisa untuk dibersihkan.',
    });
  }

  return { counts, logs };
}

module.exports = {
  SAMPLE_CLIENT_EMAILS,
  SAMPLE_ADMIN_EMAIL,
  SAMPLE_CATEGORY_SLUGS,
  generatePlaceholderAssets,
  seedSampleData,
  cleanSampleData,
};
