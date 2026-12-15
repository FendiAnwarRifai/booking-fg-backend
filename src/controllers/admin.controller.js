const { groupBy, sumBy, orderBy, omit } = require('lodash');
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
const { signDownloadToken } = require('../middlewares/auth');
const storageService = require('../services/storage.service');
const slotService = require('../services/slot.service');
const bookingService = require('../services/booking.service');
const invoiceService = require('../services/invoice.service');
const exportService = require('../services/export.service');
const databaseService = require('../services/database.service');
const seedService = require('../services/seed.service');
const { dayjs, nowJakarta, sendSuccess } = require('../utils/format');

// ======================== DASHBOARD ========================
async function getDashboard(req, res, next) {
  try {
    const today = nowJakarta().format('YYYY-MM-DD');
    const monthStart = nowJakarta().startOf('month');
    const monthEnd = nowJakarta().endOf('month');

    const [
      todayCount,
      allBookings,
      paidPayments,
      clientsCount,
      recentRows,
      waitingVerifyCount,
    ] = await Promise.all([
      Booking.count({
        where: { booking_date: today, status: { [Op.ne]: 'CANCELLED' } },
      }),
      Booking.findAll({ attributes: ['id', 'status', 'total_price', 'booking_date'] }),
      Payment.findAll({
        where: { status: 'PAID' },
        include: [{ model: Booking, as: 'booking', attributes: ['created_at'] }],
      }),
      User.count({ where: { role: 'client' } }),
      Booking.findAll({
        include: [
          { model: User, as: 'user', attributes: ['name', 'email'] },
          { model: Category, as: 'category', attributes: ['name', 'booking_type'] },
          { model: Payment, as: 'payment', attributes: ['method', 'status'], required: false },
        ],
        order: [['created_at', 'DESC']],
        limit: 8,
      }),
      Payment.count({ where: { status: 'WAITING_VERIFICATION' } }),
    ]);

    const groupedByStatus = groupBy(allBookings, 'status');
    const statusCounts = {
      PENDING: (groupedByStatus.PENDING || []).length,
      CONFIRMED: (groupedByStatus.CONFIRMED || []).length,
      COMPLETED: (groupedByStatus.COMPLETED || []).length,
      CANCELLED: (groupedByStatus.CANCELLED || []).length,
    };

    const monthlyPaid = paidPayments.filter((p) => {
      const refDate = dayjs(p.paid_at || p.booking?.created_at || p.created_at);
      return !refDate.isBefore(monthStart) && !refDate.isAfter(monthEnd);
    });
    const monthlyRevenue = sumBy(monthlyPaid, (p) => Number(p.amount || 0));

    const recentBookings = recentRows.map((row) => {
      const b = row.get({ plain: true });
      return {
        id: b.id,
        booking_code: b.booking_code,
        booking_date: b.booking_date,
        start_time: b.start_time,
        end_time: b.end_time,
        total_price: b.total_price,
        status: b.status,
        created_at: b.created_at,
        user_name: b.user?.name || null,
        user_email: b.user?.email || null,
        category_name: b.category?.name || null,
        booking_type: b.category?.booking_type || null,
        payment_method: b.payment?.method || null,
        payment_status: b.payment?.status || null,
      };
    });

    return sendSuccess(res, {
      today_bookings: todayCount,
      pending_bookings: statusCounts.PENDING,
      waiting_verification: waitingVerifyCount,
      monthly_revenue: monthlyRevenue,
      total_bookings: allBookings.length,
      total_clients: clientsCount,
      status_counts: statusCounts,
      recent_bookings: recentBookings,
    });
  } catch (err) {
    return next(err);
  }
}

// ======================== CATEGORIES ========================
async function listCategories(req, res, next) {
  try {
    const categories = await Category.findAll({
      include: [
        {
          model: CategoryPackage,
          as: 'packages',
          attributes: ['id', 'price', 'is_active'],
          required: false,
        },
        { model: CategoryFormField, as: 'form_fields', attributes: ['id'], required: false },
        { model: Event, as: 'events', attributes: ['id'], required: false },
        { model: Booking, as: 'bookings', attributes: ['id'], required: false },
      ],
      order: [
        ['sort_order', 'ASC'],
        ['created_at', 'ASC'],
      ],
    });

    const result = categories.map((c) => {
      const plain = c.get({ plain: true });
      const activePackages = (plain.packages || []).filter((p) => p.is_active);
      const minPrice =
        activePackages.length > 0
          ? Math.min(...activePackages.map((p) => Number(p.price || 0)))
          : Number(plain.base_price || 0);
      return {
        ...omit(plain, ['packages', 'form_fields', 'events', 'bookings']),
        packages_count: (plain.packages || []).length,
        min_price: minPrice,
        fields_count: (plain.form_fields || []).length,
        events_count: (plain.events || []).length,
        bookings_count: (plain.bookings || []).length,
      };
    });

    return sendSuccess(res, result);
  } catch (err) {
    return next(err);
  }
}

async function getCategory(req, res, next) {
  try {
    const category = await Category.findByPk(req.params.id, {
      include: [
        { model: CategoryPackage, as: 'packages', required: false },
        {
          model: CategoryFormField,
          as: 'form_fields',
          required: false,
        },
      ],
      order: [
        [{ model: CategoryPackage, as: 'packages' }, 'sort_order', 'ASC'],
        [{ model: CategoryPackage, as: 'packages' }, 'price', 'ASC'],
        [{ model: CategoryFormField, as: 'form_fields' }, 'sort_order', 'ASC'],
        [{ model: CategoryFormField, as: 'form_fields' }, 'created_at', 'ASC'],
      ],
    });
    if (!category) throw new AppError('Kategori tidak ditemukan.', 404);
    return sendSuccess(res, category.get({ plain: true }));
  } catch (err) {
    return next(err);
  }
}

async function createCategory(req, res, next) {
  try {
    const {
      slug,
      name,
      description,
      booking_type,
      base_price,
      max_bookings_per_day,
      location_label,
      sort_order,
      is_active,
    } = req.body;

    const normalizedSlug = slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/(^-|-$)/g, '');

    const created = await Category.create({
      slug: normalizedSlug,
      name: name.trim(),
      description: description || null,
      booking_type,
      base_price,
      max_bookings_per_day: max_bookings_per_day ?? null,
      location_label: location_label || 'Lokasi',
      sort_order: sort_order ?? 0,
      is_active: is_active ?? true,
    });

    return sendSuccess(res, created.get({ plain: true }), 'Kategori berhasil dibuat', 201);
  } catch (err) {
    return next(err);
  }
}

async function updateCategory(req, res, next) {
  try {
    const category = await Category.findByPk(req.params.id);
    if (!category) throw new AppError('Kategori tidak ditemukan.', 404);

    const {
      slug,
      name,
      description,
      booking_type,
      base_price,
      max_bookings_per_day,
      location_label,
      sort_order,
      is_active,
    } = req.body;

    const updates = {};
    if (slug !== undefined) {
      updates.slug = slug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/(^-|-$)/g, '');
    }
    if (name !== undefined) updates.name = name.trim();
    if (description !== undefined) updates.description = description;
    if (booking_type !== undefined) updates.booking_type = booking_type;
    if (base_price !== undefined) updates.base_price = base_price;
    if (max_bookings_per_day !== undefined) updates.max_bookings_per_day = max_bookings_per_day;
    if (location_label !== undefined) updates.location_label = location_label;
    if (sort_order !== undefined) updates.sort_order = sort_order;
    if (is_active !== undefined) updates.is_active = is_active;

    await category.update(updates);
    return sendSuccess(res, category.get({ plain: true }), 'Kategori berhasil diperbarui');
  } catch (err) {
    return next(err);
  }
}

async function deleteCategory(req, res, next) {
  try {
    const bookingCount = await Booking.count({ where: { category_id: req.params.id } });
    if (bookingCount > 0) {
      throw new AppError(
        'Kategori tidak dapat dihapus karena sudah memiliki riwayat booking. Nonaktifkan kategori sebagai gantinya.',
        400
      );
    }

    const category = await Category.findByPk(req.params.id);
    if (!category) throw new AppError('Kategori tidak ditemukan.', 404);

    await category.destroy();
    return sendSuccess(res, { id: req.params.id }, 'Kategori berhasil dihapus');
  } catch (err) {
    return next(err);
  }
}

// ======================== CATEGORY FORM FIELDS ========================
async function listCategoryFields(req, res, next) {
  try {
    const rows = await CategoryFormField.findAll({
      where: { category_id: req.params.id },
      order: [
        ['sort_order', 'ASC'],
        ['created_at', 'ASC'],
      ],
    });
    return sendSuccess(
      res,
      rows.map((r) => r.get({ plain: true }))
    );
  } catch (err) {
    return next(err);
  }
}

async function createCategoryField(req, res, next) {
  try {
    const categoryId = req.params.id;
    const {
      field_key,
      label,
      field_type,
      placeholder,
      options,
      is_required,
      is_active,
      sort_order,
    } = req.body;

    const cleanKey = field_key
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/(^_|_$)/g, '');

    let orderVal = sort_order;
    if (orderVal === undefined) {
      const maxOrder = await CategoryFormField.max('sort_order', {
        where: { category_id: categoryId },
      });
      orderVal = Number.isFinite(maxOrder) ? maxOrder + 1 : 0;
    }

    const created = await CategoryFormField.create({
      category_id: categoryId,
      field_key: cleanKey,
      label: label.trim(),
      field_type,
      placeholder: placeholder || null,
      options: options || null,
      is_required: Boolean(is_required),
      is_active: is_active ?? true,
      sort_order: orderVal,
    });

    return sendSuccess(res, created.get({ plain: true }), 'Field form berhasil ditambahkan', 201);
  } catch (err) {
    return next(err);
  }
}

async function updateCategoryField(req, res, next) {
  try {
    const { id: categoryId, fieldId } = req.params;
    const field = await CategoryFormField.findOne({
      where: { id: fieldId, category_id: categoryId },
    });
    if (!field) throw new AppError('Field form tidak ditemukan.', 404);

    const {
      field_key,
      label,
      field_type,
      placeholder,
      options,
      is_required,
      is_active,
      sort_order,
    } = req.body;

    const updates = {};
    if (field_key !== undefined) {
      updates.field_key = field_key
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/(^_|_$)/g, '');
    }
    if (label !== undefined) updates.label = label.trim();
    if (field_type !== undefined) updates.field_type = field_type;
    if (placeholder !== undefined) updates.placeholder = placeholder;
    if (options !== undefined) updates.options = options;
    if (is_required !== undefined) updates.is_required = Boolean(is_required);
    if (is_active !== undefined) updates.is_active = Boolean(is_active);
    if (sort_order !== undefined) updates.sort_order = sort_order;

    await field.update(updates);
    return sendSuccess(res, field.get({ plain: true }), 'Field form berhasil diperbarui');
  } catch (err) {
    return next(err);
  }
}

async function reorderCategoryFields(req, res, next) {
  try {
    const categoryId = req.params.id;
    const { field_ids } = req.body;

    await withTransaction(async (transaction) => {
      for (let i = 0; i < field_ids.length; i += 1) {
        await CategoryFormField.update(
          { sort_order: i },
          { where: { id: field_ids[i], category_id: categoryId }, transaction }
        );
      }
    });

    const rows = await CategoryFormField.findAll({
      where: { category_id: categoryId },
      order: [
        ['sort_order', 'ASC'],
        ['created_at', 'ASC'],
      ],
    });
    return sendSuccess(
      res,
      rows.map((r) => r.get({ plain: true })),
      'Urutan field berhasil disimpan'
    );
  } catch (err) {
    return next(err);
  }
}

async function deleteCategoryField(req, res, next) {
  try {
    const { id: categoryId, fieldId } = req.params;
    const deleted = await CategoryFormField.destroy({
      where: { id: fieldId, category_id: categoryId },
    });
    if (!deleted) throw new AppError('Field form tidak ditemukan.', 404);
    return sendSuccess(res, { id: fieldId }, 'Field form berhasil dihapus');
  } catch (err) {
    return next(err);
  }
}

// ======================== CATEGORY PACKAGES ========================
async function listCategoryPackages(req, res, next) {
  try {
    const rows = await CategoryPackage.findAll({
      where: { category_id: req.params.id },
      order: [
        ['sort_order', 'ASC'],
        ['price', 'ASC'],
        ['created_at', 'ASC'],
      ],
    });
    return sendSuccess(
      res,
      rows.map((r) => r.get({ plain: true }))
    );
  } catch (err) {
    return next(err);
  }
}

async function createCategoryPackage(req, res, next) {
  try {
    const categoryId = req.params.id;
    const { name, description, price, original_price, features, is_popular, is_active, sort_order } =
      req.body;

    let orderVal = sort_order;
    if (orderVal === undefined) {
      const maxOrder = await CategoryPackage.max('sort_order', {
        where: { category_id: categoryId },
      });
      orderVal = Number.isFinite(maxOrder) ? maxOrder + 1 : 0;
    }

    const cleanFeatures = Array.isArray(features)
      ? features.map((s) => String(s).trim()).filter(Boolean)
      : [];

    const created = await CategoryPackage.create({
      category_id: categoryId,
      name: name.trim(),
      description: description || null,
      price: Number(price || 0),
      original_price:
        original_price !== undefined && original_price !== null && Number(original_price) > 0
          ? Number(original_price)
          : null,
      features: cleanFeatures,
      is_popular: Boolean(is_popular),
      is_active: is_active ?? true,
      sort_order: orderVal,
    });

    return sendSuccess(res, created.get({ plain: true }), 'Paket berhasil ditambahkan', 201);
  } catch (err) {
    return next(err);
  }
}

async function updateCategoryPackage(req, res, next) {
  try {
    const { id: categoryId, packageId } = req.params;
    const pkg = await CategoryPackage.findOne({
      where: { id: packageId, category_id: categoryId },
    });
    if (!pkg) throw new AppError('Paket tidak ditemukan.', 404);

    const { name, description, price, original_price, features, is_popular, is_active, sort_order } =
      req.body;

    const updates = {};
    if (name !== undefined) updates.name = name.trim();
    if (description !== undefined) updates.description = description;
    if (price !== undefined) updates.price = Number(price);
    if (original_price !== undefined) {
      updates.original_price =
        original_price !== null && Number(original_price) > 0 ? Number(original_price) : null;
    }
    if (features !== undefined) {
      updates.features = Array.isArray(features)
        ? features.map((s) => String(s).trim()).filter(Boolean)
        : [];
    }
    if (is_popular !== undefined) updates.is_popular = Boolean(is_popular);
    if (is_active !== undefined) updates.is_active = Boolean(is_active);
    if (sort_order !== undefined) updates.sort_order = sort_order;

    await pkg.update(updates);
    return sendSuccess(res, pkg.get({ plain: true }), 'Paket berhasil diperbarui');
  } catch (err) {
    return next(err);
  }
}

async function reorderCategoryPackages(req, res, next) {
  try {
    const categoryId = req.params.id;
    const { package_ids } = req.body;

    await withTransaction(async (transaction) => {
      for (let i = 0; i < package_ids.length; i += 1) {
        await CategoryPackage.update(
          { sort_order: i },
          { where: { id: package_ids[i], category_id: categoryId }, transaction }
        );
      }
    });

    const rows = await CategoryPackage.findAll({
      where: { category_id: categoryId },
      order: [
        ['sort_order', 'ASC'],
        ['price', 'ASC'],
      ],
    });
    return sendSuccess(
      res,
      rows.map((r) => r.get({ plain: true })),
      'Urutan paket berhasil disimpan'
    );
  } catch (err) {
    return next(err);
  }
}

async function deleteCategoryPackage(req, res, next) {
  try {
    const { id: categoryId, packageId } = req.params;
    const deleted = await CategoryPackage.destroy({
      where: { id: packageId, category_id: categoryId },
    });
    if (!deleted) throw new AppError('Paket tidak ditemukan.', 404);
    return sendSuccess(res, { id: packageId }, 'Paket berhasil dihapus');
  } catch (err) {
    return next(err);
  }
}

// ======================== EVENTS & DATES & SLOTS ========================
function summarizeEventDate(dateInstance) {
  const plain = dateInstance.get({ plain: true });
  const slots = plain.slots || [];
  return {
    ...omit(plain, ['slots']),
    slots_count: slots.length,
    total_capacity: sumBy(
      slots.filter((s) => s.is_active),
      'capacity'
    ),
    total_booked: sumBy(slots, 'booked_count'),
  };
}

async function listEvents(req, res, next) {
  try {
    const where = {};
    if (req.query.category_id) where.category_id = req.query.category_id;

    const events = await Event.findAll({
      where,
      include: [
        { model: Category, as: 'category', attributes: ['name', 'slug'] },
        {
          model: EventDate,
          as: 'dates',
          required: false,
          include: [{ model: EventSlot, as: 'slots', required: false }],
        },
      ],
      order: [['created_at', 'DESC']],
    });

    const result = events.map((ev) => {
      const plain = ev.get({ plain: true });
      const allSlots = (plain.dates || []).flatMap((d) => d.slots || []);
      return {
        ...omit(plain, ['category', 'dates']),
        category_name: plain.category?.name || null,
        category_slug: plain.category?.slug || null,
        dates_count: (plain.dates || []).length,
        total_capacity: sumBy(
          allSlots.filter((s) => s.is_active),
          'capacity'
        ),
        total_booked: sumBy(allSlots, 'booked_count'),
      };
    });

    return sendSuccess(res, result);
  } catch (err) {
    return next(err);
  }
}

async function getEvent(req, res, next) {
  try {
    const event = await Event.findByPk(req.params.id, {
      include: [
        { model: Category, as: 'category', attributes: ['name', 'base_price'] },
        {
          model: EventDate,
          as: 'dates',
          required: false,
          include: [{ model: EventSlot, as: 'slots', required: false }],
        },
      ],
      order: [[{ model: EventDate, as: 'dates' }, 'event_date', 'ASC']],
    });
    if (!event) throw new AppError('Event tidak ditemukan.', 404);

    const plain = event.get({ plain: true });
    return sendSuccess(res, {
      ...omit(plain, ['category', 'dates']),
      category_name: plain.category?.name || null,
      category_base_price: plain.category?.base_price ?? 0,
      dates: (event.dates || []).map(summarizeEventDate),
    });
  } catch (err) {
    return next(err);
  }
}

async function createEvent(req, res, next) {
  try {
    const { category_id, name, venue, city, description, poster_url, is_active } = req.body;
    const created = await Event.create({
      category_id,
      name: name.trim(),
      venue: venue || null,
      city: city || null,
      description: description || null,
      poster_url: poster_url || null,
      is_active: is_active ?? true,
    });
    return sendSuccess(res, created.get({ plain: true }), 'Event berhasil ditambahkan', 201);
  } catch (err) {
    return next(err);
  }
}

async function updateEvent(req, res, next) {
  try {
    const event = await Event.findByPk(req.params.id);
    if (!event) throw new AppError('Event tidak ditemukan.', 404);

    const { category_id, name, venue, city, description, poster_url, is_active } = req.body;
    const updates = {};
    if (category_id !== undefined) updates.category_id = category_id;
    if (name !== undefined) updates.name = name.trim();
    if (venue !== undefined) updates.venue = venue;
    if (city !== undefined) updates.city = city;
    if (description !== undefined) updates.description = description;
    if (poster_url !== undefined) updates.poster_url = poster_url;
    if (is_active !== undefined) updates.is_active = is_active;

    await event.update(updates);
    return sendSuccess(res, event.get({ plain: true }), 'Event berhasil diperbarui');
  } catch (err) {
    return next(err);
  }
}

async function deleteEvent(req, res, next) {
  try {
    const bookingCount = await Booking.count({ where: { event_id: req.params.id } });
    if (bookingCount > 0) {
      throw new AppError(
        'Event tidak dapat dihapus karena sudah memiliki booking. Nonaktifkan event sebagai gantinya.',
        400
      );
    }

    const deleted = await Event.destroy({ where: { id: req.params.id } });
    if (!deleted) throw new AppError('Event tidak ditemukan.', 404);
    return sendSuccess(res, { id: req.params.id }, 'Event berhasil dihapus');
  } catch (err) {
    return next(err);
  }
}

async function listEventDates(req, res, next) {
  try {
    const dates = await EventDate.findAll({
      where: { event_id: req.params.id },
      include: [{ model: EventSlot, as: 'slots', required: false }],
      order: [['event_date', 'ASC']],
    });
    return sendSuccess(res, dates.map(summarizeEventDate));
  } catch (err) {
    return next(err);
  }
}

async function createEventDate(req, res, next) {
  try {
    const eventId = req.params.id;
    const {
      event_date,
      start_time,
      end_time,
      slot_duration_min,
      capacity_per_slot,
      price,
      is_active,
    } = req.body;

    slotService.computeSlotIntervals(start_time, end_time, slot_duration_min);

    const result = await withTransaction(async (transaction) => {
      const created = await EventDate.create(
        {
          event_id: eventId,
          event_date,
          start_time,
          end_time,
          slot_duration_min,
          capacity_per_slot,
          price: price ?? null,
          is_active: is_active ?? true,
        },
        { transaction }
      );

      const slots = await slotService.generateSlots(created.id, transaction);
      return { ...created.get({ plain: true }), slots };
    });

    return sendSuccess(res, result, 'Tanggal event & slot berhasil dibuat', 201);
  } catch (err) {
    return next(err);
  }
}

async function updateEventDate(req, res, next) {
  try {
    const { id: eventId, dateId } = req.params;
    const {
      event_date,
      start_time,
      end_time,
      slot_duration_min,
      capacity_per_slot,
      price,
      is_active,
    } = req.body;

    const result = await withTransaction(async (transaction) => {
      const current = await EventDate.findOne({
        where: { id: dateId, event_id: eventId },
        transaction,
      });
      if (!current) throw new AppError('Tanggal event tidak ditemukan.', 404);

      const nextStart = start_time || current.start_time;
      const nextEnd = end_time || current.end_time;
      const nextDur = slot_duration_min || current.slot_duration_min;
      slotService.computeSlotIntervals(nextStart, nextEnd, nextDur);

      await current.update(
        {
          event_date: event_date ?? current.event_date,
          start_time: nextStart,
          end_time: nextEnd,
          slot_duration_min: nextDur,
          capacity_per_slot: capacity_per_slot ?? current.capacity_per_slot,
          price: price !== undefined ? price : current.price,
          is_active: is_active !== undefined ? is_active : current.is_active,
        },
        { transaction }
      );

      const slots = await slotService.generateSlots(dateId, transaction);
      return { ...current.get({ plain: true }), slots };
    });

    return sendSuccess(res, result, 'Tanggal event & slot berhasil diperbarui');
  } catch (err) {
    return next(err);
  }
}

async function deleteEventDate(req, res, next) {
  try {
    const { id: eventId, dateId } = req.params;
    const totalBooked =
      (await EventSlot.sum('booked_count', { where: { event_date_id: dateId } })) || 0;

    if (totalBooked > 0) {
      throw new AppError(
        'Tanggal event tidak dapat dihapus karena sudah ada slot yang terisi. Nonaktifkan tanggal sebagai gantinya.',
        400
      );
    }

    const deleted = await EventDate.destroy({ where: { id: dateId, event_id: eventId } });
    if (!deleted) throw new AppError('Tanggal event tidak ditemukan.', 404);
    return sendSuccess(res, { id: dateId }, 'Tanggal event berhasil dihapus');
  } catch (err) {
    return next(err);
  }
}

async function listEventDateSlots(req, res, next) {
  try {
    const slots = await EventSlot.findAll({
      where: { event_date_id: req.params.id },
      order: [['start_time', 'ASC']],
    });
    return sendSuccess(res, slots.map(slotService.toSlotDto));
  } catch (err) {
    return next(err);
  }
}

async function updateEventSlot(req, res, next) {
  try {
    const slotId = req.params.slotId || req.body.slot_id;
    if (!slotId) throw new AppError('slot_id wajib diisi.', 400);

    const updated = await slotService.updateSingleSlot(slotId, {
      capacity: req.body.capacity,
      is_active: req.body.is_active,
    });
    return sendSuccess(res, updated, 'Slot berhasil diperbarui');
  } catch (err) {
    return next(err);
  }
}

// ======================== BLOCKED DATES ========================
async function listBlockedDates(req, res, next) {
  try {
    const rows = await BlockedDate.findAll({
      include: [{ model: Category, as: 'category', attributes: ['name'], required: false }],
      order: [['blocked_date', 'ASC']],
    });

    const result = rows.map((r) => {
      const plain = r.get({ plain: true });
      return {
        ...omit(plain, ['category']),
        category_name: plain.category?.name || null,
      };
    });

    return sendSuccess(res, result);
  } catch (err) {
    return next(err);
  }
}

async function createBlockedDate(req, res, next) {
  try {
    const { category_id, blocked_date, reason } = req.body;
    const created = await BlockedDate.create({
      category_id: category_id || null,
      blocked_date,
      reason: reason || null,
    });
    return sendSuccess(res, created.get({ plain: true }), 'Tanggal blokir berhasil ditambahkan', 201);
  } catch (err) {
    return next(err);
  }
}

async function deleteBlockedDate(req, res, next) {
  try {
    const deleted = await BlockedDate.destroy({ where: { id: req.params.id } });
    if (!deleted) throw new AppError('Tanggal blokir tidak ditemukan.', 404);
    return sendSuccess(res, { id: req.params.id }, 'Tanggal blokir berhasil dihapus');
  } catch (err) {
    return next(err);
  }
}

// ======================== BOOKINGS & PAYMENTS ========================
async function listBookings(req, res, next) {
  try {
    const { status, category_id, payment_status, date, date_from, date_to, search } = req.query;
    const where = {};

    if (status) where.status = status;
    if (category_id) where.category_id = category_id;
    if (date) {
      where.booking_date = date;
    } else if (date_from || date_to) {
      where.booking_date = {};
      if (date_from) where.booking_date[Op.gte] = date_from;
      if (date_to) where.booking_date[Op.lte] = date_to;
    }

    const paymentInclude = {
      model: Payment,
      as: 'payment',
      required: Boolean(payment_status),
    };
    if (payment_status) {
      paymentInclude.where = { status: payment_status };
    }

    const rows = await Booking.findAll({
      where,
      include: [
        { model: User, as: 'user', attributes: ['name', 'email', 'phone'] },
        { model: Category, as: 'category', attributes: ['name', 'slug', 'booking_type'] },
        { model: Event, as: 'event', attributes: ['name'], required: false },
        paymentInclude,
      ],
      order: [['created_at', 'DESC']],
    });

    let mapped = rows.map((row) => {
      const b = row.get({ plain: true });
      return {
        ...omit(b, ['user', 'category', 'event', 'payment']),
        user_name: b.user?.name || null,
        user_email: b.user?.email || null,
        user_phone: b.user?.phone || null,
        category_name: b.category?.name || null,
        category_slug: b.category?.slug || null,
        category_booking_type: b.category?.booking_type || null,
        event_name: b.event?.name || null,
        payment_id: b.payment?.id || null,
        payment_method: b.payment?.method || null,
        payment_status: b.payment?.status || null,
        payment_amount: b.payment?.amount ?? null,
        payment_proof_url: b.payment?.proof_url || null,
        payment_paid_at: b.payment?.paid_at || null,
      };
    });

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      mapped = mapped.filter(
        (b) =>
          (b.booking_code || '').toLowerCase().includes(q) ||
          (b.user_name || '').toLowerCase().includes(q) ||
          (b.user_email || '').toLowerCase().includes(q) ||
          (b.event_name || '').toLowerCase().includes(q)
      );
    }

    return sendSuccess(res, mapped);
  } catch (err) {
    return next(err);
  }
}

async function exportBookingsExcel(req, res, next) {
  try {
    const { buffer, filename } = await exportService.generateBookingsExcel(req.query);
    res.setHeader('X-Filename', filename);
    if (req.query.mode === 'blob') {
      res.setHeader('Content-Type', 'application/octet-stream');
    } else {
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    }
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
}

async function getBookingDetail(req, res, next) {
  try {
    const booking = await bookingService.getFullBookingById(req.params.id);
    if (!booking) throw new AppError('Booking tidak ditemukan.', 404);
    return sendSuccess(res, booking);
  } catch (err) {
    return next(err);
  }
}

async function updateBookingStatus(req, res, next) {
  try {
    const updated = await bookingService.updateBookingStatus({
      bookingId: req.params.id,
      status: req.body.status,
      totalPrice: req.body.total_price,
    });
    return sendSuccess(res, updated, 'Status booking berhasil diperbarui');
  } catch (err) {
    return next(err);
  }
}

async function updatePaymentStatus(req, res, next) {
  try {
    const updated = await bookingService.updatePayment({
      paymentId: req.params.id,
      status: req.body.status,
      adminNote: req.body.admin_note,
      adminUserId: req.user.id,
      confirmBooking: req.body.confirm_booking !== false,
    });
    return sendSuccess(res, updated, 'Status pembayaran berhasil diperbarui');
  } catch (err) {
    return next(err);
  }
}

async function createBookingInvoiceToken(req, res, next) {
  try {
    const booking = await Booking.findByPk(req.params.id, {
      attributes: ['id', 'booking_code'],
    });
    if (!booking) throw new AppError('Booking tidak ditemukan.', 404);

    const token = signDownloadToken({
      userId: req.user.id,
      role: 'admin',
      bookingId: booking.id,
      purpose: 'admin_invoice_download',
    });

    return sendSuccess(res, {
      token,
      filename: `Invoice-${booking.booking_code}.pdf`,
    });
  } catch (err) {
    return next(err);
  }
}

async function downloadBookingInvoice(req, res, next) {
  try {
    const { booking, pdfBuffer } = await invoiceService.generate(req.params.id);
    const filename = `Invoice-${booking.booking_code}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Filename', filename);
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
}

// ======================== SETTINGS & UPLOADS ========================
async function listSettings(req, res, next) {
  try {
    const map = await invoiceService.getSettingsMap();
    return sendSuccess(res, map);
  } catch (err) {
    return next(err);
  }
}

async function getSetting(req, res, next) {
  try {
    const row = await Setting.findByPk(req.params.key);
    if (!row) {
      return sendSuccess(res, { key: req.params.key, value: {} });
    }
    return sendSuccess(res, row.get({ plain: true }));
  } catch (err) {
    return next(err);
  }
}

async function putSetting(req, res, next) {
  try {
    const { key } = req.params;
    const allowedKeys = ['business', 'qris', 'invoice_template', 'booking_rules'];
    if (!allowedKeys.includes(key)) {
      throw new AppError(`Kunci pengaturan tidak dikenal: ${key}`, 400);
    }

    const value = req.body.value !== undefined ? req.body.value : req.body;
    const [record] = await Setting.upsert({ key, value }, { returning: true });

    return sendSuccess(res, record.get({ plain: true }), 'Pengaturan berhasil disimpan');
  } catch (err) {
    return next(err);
  }
}

async function previewInvoiceTemplate(req, res, next) {
  try {
    const templateOverride = req.body && Object.keys(req.body).length > 0 ? req.body : null;
    const pdfBuffer = await invoiceService.generatePreview(templateOverride);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Invoice-Preview.pdf"');
    return res.send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
}

async function uploadAsset(req, res, next) {
  try {
    if (!req.file) {
      throw new AppError('File gambar wajib diunggah.', 400);
    }
    const saved = await storageService.saveImage({
      buffer: req.file.buffer,
      type: req.params.type,
    });
    return sendSuccess(res, saved, 'File berhasil dikonversi ke WebP dan diunggah', 201);
  } catch (err) {
    return next(err);
  }
}

// ======================== CLIENTS ========================
async function listClients(req, res, next) {
  try {
    const { search } = req.query;
    const where = { role: 'client' };
    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      where[Op.or] = [
        { name: { [Op.iLike]: q } },
        { email: { [Op.iLike]: q } },
        { phone: { [Op.iLike]: q } },
      ];
    }

    const users = await User.findAll({
      where,
      attributes: { exclude: ['password_hash'] },
      include: [
        {
          model: Booking,
          as: 'bookings',
          attributes: ['id', 'created_at'],
          required: false,
          include: [
            { model: Payment, as: 'payment', attributes: ['status', 'amount'], required: false },
          ],
        },
      ],
      order: [['created_at', 'DESC']],
    });

    const mapped = users.map((u) => {
      const plain = u.get({ plain: true });
      const bookings = plain.bookings || [];
      const totalSpent = sumBy(bookings, (b) =>
        b.payment?.status === 'PAID' ? Number(b.payment.amount || 0) : 0
      );
      const lastBooking = orderBy(bookings, ['created_at'], ['desc'])[0]?.created_at || null;

      return {
        ...omit(plain, ['password_hash', 'bookings']),
        bookings_count: bookings.length,
        total_spent: totalSpent,
        last_booking_at: lastBooking,
      };
    });

    return sendSuccess(res, orderBy(mapped, ['created_at'], ['desc']));
  } catch (err) {
    return next(err);
  }
}

// ======================== DATABASE MANAGEMENT ========================
async function getDatabaseStatus(req, res, next) {
  try {
    const status = await databaseService.inspectSchema();
    return sendSuccess(res, status);
  } catch (err) {
    return next(err);
  }
}

async function syncDatabase(req, res, next) {
  try {
    const runMigrations = req.body?.run_migrations !== false;
    const result = await databaseService.syncModels({ runMigrations });
    return sendSuccess(res, result, 'Sinkronisasi model & skema selesai');
  } catch (err) {
    return next(err);
  }
}

async function seedSampleDatabase(req, res, next) {
  try {
    await databaseService.ensureSchemaReady();
    const result = await seedService.seedSampleData({ mode: 'merge' });
    const status = await databaseService.inspectSchema();
    return sendSuccess(
      res,
      { ...result, status },
      'Migrasi data sample selesai tanpa menimpa data yang sudah ada'
    );
  } catch (err) {
    return next(err);
  }
}

async function cleanSampleDatabase(req, res, next) {
  try {
    const includeCategories = Boolean(req.body?.include_categories);
    const result = await seedService.cleanSampleData({ includeCategories });
    const status = await databaseService.inspectSchema();
    return sendSuccess(
      res,
      { ...result, status },
      'Pembersihan data sample selesai'
    );
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDashboard,
  listCategories,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory,
  listCategoryFields,
  createCategoryField,
  updateCategoryField,
  reorderCategoryFields,
  deleteCategoryField,
  listCategoryPackages,
  createCategoryPackage,
  updateCategoryPackage,
  reorderCategoryPackages,
  deleteCategoryPackage,
  listEvents,
  getEvent,
  createEvent,
  updateEvent,
  deleteEvent,
  listEventDates,
  createEventDate,
  updateEventDate,
  deleteEventDate,
  listEventDateSlots,
  updateEventSlot,
  listBlockedDates,
  createBlockedDate,
  deleteBlockedDate,
  listBookings,
  exportBookingsExcel,
  getBookingDetail,
  updateBookingStatus,
  updatePaymentStatus,
  createBookingInvoiceToken,
  downloadBookingInvoice,
  listSettings,
  getSetting,
  putSetting,
  previewInvoiceTemplate,
  uploadAsset,
  listClients,
  getDatabaseStatus,
  syncDatabase,
  seedSampleDatabase,
  cleanSampleDatabase,
};
