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
const { AppError } = require('../middlewares/error');
const { generateBookingCode } = require('../utils/bookingCode');
const { validateDynamicFormData } = require('../utils/dynamicForm');
const { dayjs, nowJakarta, sanitizeUser } = require('../utils/format');

async function getFullBookingById(bookingId, transaction = null) {
  const opts = transaction ? { transaction } : {};

  const booking = await Booking.findByPk(bookingId, {
    include: [
      { model: User, as: 'user', attributes: ['id', 'name', 'email', 'phone'] },
      {
        model: Category,
        as: 'category',
        attributes: ['id', 'slug', 'name', 'booking_type', 'location_label', 'base_price'],
      },
      {
        model: CategoryPackage,
        as: 'package',
        attributes: ['id', 'name', 'price', 'original_price', 'features'],
        required: false,
      },
      { model: Event, as: 'event', attributes: ['id', 'name', 'venue', 'city'], required: false },
      { model: Payment, as: 'payment', required: false },
    ],
    ...opts,
  });

  if (!booking) return null;

  const formFields = await CategoryFormField.findAll({
    where: { category_id: booking.category_id },
    attributes: ['field_key', 'label', 'field_type', 'sort_order'],
    order: [
      ['sort_order', 'ASC'],
      ['created_at', 'ASC'],
    ],
    ...opts,
  });

  const plain = booking.get({ plain: true });

  return {
    id: plain.id,
    booking_code: plain.booking_code,
    user_id: plain.user_id,
    category_id: plain.category_id,
    package_id: plain.package_id,
    package_name: plain.package_name || plain.package?.name || null,
    event_id: plain.event_id,
    event_slot_id: plain.event_slot_id,
    booking_date: plain.booking_date,
    start_time: plain.start_time,
    end_time: plain.end_time,
    location_text: plain.location_text,
    location_url: plain.location_url,
    participants: plain.participants,
    form_data: plain.form_data || {},
    notes: plain.notes,
    total_price: plain.total_price,
    status: plain.status,
    invoice_email_sent: plain.invoice_email_sent,
    invoice_email_error: plain.invoice_email_error,
    created_at: plain.created_at,
    updated_at: plain.updated_at,
    user: sanitizeUser(plain.user),
    category: plain.category,
    package: plain.package || null,
    event: plain.event || null,
    payment: plain.payment || null,
    form_fields: formFields.map((f) => f.get({ plain: true })),
  };
}

async function createBooking({ userId, payload }) {
  return withTransaction(async (transaction) => {
    // 1. Load active category
    const categoryWhere = payload.category_id
      ? { id: payload.category_id, is_active: true }
      : payload.category_slug
        ? { slug: payload.category_slug, is_active: true }
        : null;

    if (!categoryWhere) {
      throw new AppError('Kategori layanan wajib dipilih.', 400);
    }

    const category = await Category.findOne({ where: categoryWhere, transaction });
    if (!category) {
      throw new AppError('Kategori layanan tidak ditemukan atau tidak aktif.', 404);
    }

    // 1b. Resolve selected package (if category has active packages)
    const activePackages = await CategoryPackage.findAll({
      where: { category_id: category.id, is_active: true },
      order: [
        ['sort_order', 'ASC'],
        ['price', 'ASC'],
      ],
      transaction,
    });

    let selectedPackage = null;
    if (activePackages.length > 0) {
      if (!payload.package_id) {
        throw new AppError('Silakan pilih paket harga terlebih dahulu.', 400);
      }
      selectedPackage = activePackages.find((p) => p.id === payload.package_id);
      if (!selectedPackage) {
        throw new AppError('Paket yang dipilih tidak valid atau sudah tidak aktif.', 400);
      }
    } else if (payload.package_id) {
      selectedPackage = await CategoryPackage.findOne({
        where: { id: payload.package_id, category_id: category.id, is_active: true },
        transaction,
      });
    }

    // 2. Load active form fields and validate form_data
    const formFields = await CategoryFormField.findAll({
      where: { category_id: category.id, is_active: true },
      order: [
        ['sort_order', 'ASC'],
        ['created_at', 'ASC'],
      ],
      transaction,
    });

    const validatedFormData = validateDynamicFormData(
      formFields.map((f) => f.get({ plain: true })),
      payload.form_data
    );

    // 3. Load booking rules
    const ruleSetting = await Setting.findByPk('booking_rules', { transaction });
    const rules = ruleSetting?.value || { min_days_before: 0, max_days_ahead: 365 };

    const participants = Math.max(1, parseInt(payload.participants || 1, 10));
    let bookingDate = null;
    let startTime = null;
    let endTime = null;
    let eventId = null;
    let eventSlotId = null;
    let locationText = null;
    let locationUrl = null;
    let totalPrice = 0;

    if (category.booking_type === 'EVENT_SLOT') {
      if (!payload.event_slot_id) {
        throw new AppError('Slot jam event wajib dipilih.', 400);
      }

      // Row-level lock on event_slots to guarantee anti double-booking
      const slot = await EventSlot.findByPk(payload.event_slot_id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!slot) {
        throw new AppError('Slot waktu tidak ditemukan.', 404);
      }

      const eventDate = await EventDate.findByPk(slot.event_date_id, { transaction });
      const event = eventDate ? await Event.findByPk(eventDate.event_id, { transaction }) : null;

      if (!eventDate || !event) {
        throw new AppError('Data event atau tanggal tidak ditemukan.', 404);
      }
      if (event.category_id !== category.id) {
        throw new AppError('Slot tidak sesuai dengan kategori yang dipilih.', 400);
      }
      if (!event.is_active || !eventDate.is_active || !slot.is_active) {
        throw new AppError('Event, tanggal, atau slot ini sudah tidak aktif.', 400);
      }

      const remaining = slot.capacity - slot.booked_count;
      if (participants > remaining) {
        throw new AppError(
          remaining <= 0
            ? 'Slot jam yang dipilih sudah penuh. Silakan pilih jam lain.'
            : `Sisa kuota slot ini hanya ${remaining} orang.`,
          409
        );
      }

      await slot.update({ booked_count: slot.booked_count + participants }, { transaction });

      bookingDate = eventDate.event_date;
      startTime = slot.start_time;
      endTime = slot.end_time;
      eventId = event.id;
      eventSlotId = slot.id;

      const unitPrice = selectedPackage
        ? Number(selectedPackage.price)
        : eventDate.price !== null
          ? Number(eventDate.price)
          : Number(category.base_price);
      totalPrice = unitPrice * participants;
    } else {
      // DATE_LOCATION
      if (!payload.booking_date) {
        throw new AppError('Tanggal booking wajib dipilih.', 400);
      }
      if (!payload.location_text || !payload.location_text.trim()) {
        throw new AppError(`${category.location_label || 'Lokasi'} wajib diisi.`, 400);
      }

      const targetDate = dayjs(payload.booking_date);
      if (!targetDate.isValid()) {
        throw new AppError('Format tanggal tidak valid.', 400);
      }

      const today = nowJakarta().startOf('day');
      const minDays = Number(rules.min_days_before ?? 0);
      const maxDays = Number(rules.max_days_ahead ?? 365);
      const diffDays = targetDate.startOf('day').diff(today, 'day');

      if (diffDays < minDays) {
        throw new AppError(
          minDays <= 0
            ? 'Tanggal booking tidak boleh di masa lalu.'
            : `Booking harus dilakukan minimal H-${minDays} sebelum tanggal sesi.`,
          400
        );
      }
      if (diffDays > maxDays) {
        throw new AppError(`Tanggal booking maksimal ${maxDays} hari ke depan.`, 400);
      }

      bookingDate = targetDate.format('YYYY-MM-DD');
      locationText = payload.location_text.trim();
      locationUrl = payload.location_url ? payload.location_url.trim() : null;

      // Lock category row to serialize concurrent DATE_LOCATION quota checks
      await Category.findByPk(category.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const blocked = await BlockedDate.findOne({
        where: {
          blocked_date: bookingDate,
          [Op.or]: [{ category_id: null }, { category_id: category.id }],
        },
        transaction,
      });

      if (blocked) {
        const reason = blocked.reason ? ` (${blocked.reason})` : '';
        throw new AppError(`Tanggal ${bookingDate} tidak tersedia${reason}.`, 409);
      }

      if (category.max_bookings_per_day !== null && category.max_bookings_per_day > 0) {
        const existingCount = await Booking.count({
          where: {
            category_id: category.id,
            booking_date: bookingDate,
            status: { [Op.ne]: 'CANCELLED' },
          },
          transaction,
        });

        if (existingCount >= category.max_bookings_per_day) {
          throw new AppError(
            `Kuota booking untuk tanggal ${bookingDate} sudah penuh. Silakan pilih tanggal lain.`,
            409
          );
        }
      }

      totalPrice = selectedPackage ? Number(selectedPackage.price) : Number(category.base_price);
    }

    // 4. Insert booking with unique booking_code retry
    let createdBooking = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateBookingCode();
      try {
        createdBooking = await Booking.create(
          {
            booking_code: code,
            user_id: userId,
            category_id: category.id,
            package_id: selectedPackage ? selectedPackage.id : null,
            package_name: selectedPackage ? selectedPackage.name : null,
            event_id: eventId,
            event_slot_id: eventSlotId,
            booking_date: bookingDate,
            start_time: startTime,
            end_time: endTime,
            location_text: locationText,
            location_url: locationUrl,
            participants,
            form_data: validatedFormData,
            notes: payload.notes ? payload.notes.trim() : null,
            total_price: totalPrice,
            status: 'PENDING',
          },
          { transaction }
        );
        break;
      } catch (err) {
        const isUnique =
          err.name === 'SequelizeUniqueConstraintError' || err?.parent?.code === '23505';
        if (isUnique && attempt < 4) {
          continue;
        }
        throw err;
      }
    }

    // 5. Insert payment record
    await Payment.create(
      {
        booking_id: createdBooking.id,
        method: payload.payment_method,
        status: 'UNPAID',
        amount: totalPrice,
      },
      { transaction }
    );

    return getFullBookingById(createdBooking.id, transaction);
  });
}

async function cancelBooking({ bookingId, userId, isAdmin = false }) {
  return withTransaction(async (transaction) => {
    const booking = await Booking.findByPk(bookingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!booking) {
      throw new AppError('Booking tidak ditemukan.', 404);
    }
    if (!isAdmin && booking.user_id !== userId) {
      throw new AppError('Anda tidak berhak mengakses booking ini.', 403);
    }
    if (booking.status === 'CANCELLED') {
      throw new AppError('Booking ini sudah dibatalkan.', 400);
    }
    if (!isAdmin && booking.status !== 'PENDING') {
      throw new AppError(
        'Booking hanya dapat dibatalkan sendiri saat status masih PENDING. Hubungi admin untuk perubahan.',
        400
      );
    }

    if (booking.event_slot_id) {
      const slot = await EventSlot.findByPk(booking.event_slot_id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (slot) {
        await slot.update(
          { booked_count: Math.max(slot.booked_count - booking.participants, 0) },
          { transaction }
        );
      }
    }

    await booking.update({ status: 'CANCELLED' }, { transaction });
    return getFullBookingById(booking.id, transaction);
  });
}

async function updateBookingStatus({ bookingId, status, totalPrice }) {
  return withTransaction(async (transaction) => {
    const booking = await Booking.findByPk(bookingId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!booking) {
      throw new AppError('Booking tidak ditemukan.', 404);
    }

    const prevStatus = booking.status;
    const nextStatus = status || prevStatus;

    if (booking.event_slot_id) {
      if (prevStatus !== 'CANCELLED' && nextStatus === 'CANCELLED') {
        const slot = await EventSlot.findByPk(booking.event_slot_id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (slot) {
          await slot.update(
            { booked_count: Math.max(slot.booked_count - booking.participants, 0) },
            { transaction }
          );
        }
      } else if (prevStatus === 'CANCELLED' && nextStatus !== 'CANCELLED') {
        const slot = await EventSlot.findByPk(booking.event_slot_id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!slot || slot.booked_count + booking.participants > slot.capacity) {
          throw new AppError(
            'Tidak dapat mengaktifkan kembali booking karena kuota slot sudah penuh.',
            409
          );
        }
        await slot.update(
          { booked_count: slot.booked_count + booking.participants },
          { transaction }
        );
      }
    }

    const nextPrice = totalPrice !== undefined ? Number(totalPrice) : booking.total_price;
    await booking.update({ status: nextStatus, total_price: nextPrice }, { transaction });

    if (totalPrice !== undefined) {
      await Payment.update(
        { amount: nextPrice },
        { where: { booking_id: booking.id }, transaction }
      );
    }

    return getFullBookingById(booking.id, transaction);
  });
}

async function updatePayment({ paymentId, status, adminNote, adminUserId, confirmBooking = false }) {
  return withTransaction(async (transaction) => {
    const payment = await Payment.findByPk(paymentId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!payment) {
      throw new AppError('Data pembayaran tidak ditemukan.', 404);
    }

    let paidAt = payment.paid_at;
    if (status === 'PAID') {
      paidAt = new Date();
    } else if (status === 'UNPAID' || status === 'REJECTED') {
      paidAt = null;
    }

    await payment.update(
      {
        status,
        admin_note: adminNote !== undefined ? adminNote : payment.admin_note,
        verified_by: adminUserId,
        paid_at: paidAt,
      },
      { transaction }
    );

    if (status === 'PAID' && confirmBooking) {
      await Booking.update(
        { status: 'CONFIRMED' },
        { where: { id: payment.booking_id, status: 'PENDING' }, transaction }
      );
    }

    return getFullBookingById(payment.booking_id, transaction);
  });
}

module.exports = {
  getFullBookingById,
  createBooking,
  cancelBooking,
  updateBookingStatus,
  updatePayment,
};
