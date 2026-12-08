const { uniqBy, sumBy, groupBy, orderBy } = require('lodash');
const {
  Op,
  Category,
  CategoryPackage,
  CategoryFormField,
  Event,
  EventDate,
  EventSlot,
  BlockedDate,
  Booking,
  Setting,
} = require('../models');
const { AppError } = require('../middlewares/error');
const { dayjs, nowJakarta, sendSuccess } = require('../utils/format');

async function listCategories(req, res, next) {
  try {
    const rows = await Category.findAll({
      where: { is_active: true },
      attributes: [
        'id',
        'slug',
        'name',
        'description',
        'booking_type',
        'base_price',
        'max_bookings_per_day',
        'location_label',
        'sort_order',
        'is_active',
      ],
      include: [
        {
          model: CategoryPackage,
          as: 'packages',
          where: { is_active: true },
          required: false,
          attributes: [
            'id',
            'name',
            'description',
            'price',
            'original_price',
            'features',
            'is_popular',
            'sort_order',
          ],
        },
      ],
      order: [
        ['sort_order', 'ASC'],
        ['created_at', 'ASC'],
        [{ model: CategoryPackage, as: 'packages' }, 'sort_order', 'ASC'],
        [{ model: CategoryPackage, as: 'packages' }, 'price', 'ASC'],
      ],
    });

    const mapped = rows.map((r) => {
      const plain = r.get({ plain: true });
      const pkgs = plain.packages || [];
      const minPrice =
        pkgs.length > 0
          ? Math.min(...pkgs.map((p) => Number(p.price || 0)))
          : Number(plain.base_price || 0);
      return {
        ...plain,
        packages: pkgs,
        min_price: minPrice,
      };
    });

    return sendSuccess(res, mapped);
  } catch (err) {
    return next(err);
  }
}

async function getCategoryBySlug(req, res, next) {
  try {
    const category = await Category.findOne({
      where: { slug: req.params.slug, is_active: true },
      attributes: [
        'id',
        'slug',
        'name',
        'description',
        'booking_type',
        'base_price',
        'max_bookings_per_day',
        'location_label',
        'sort_order',
        'is_active',
      ],
      include: [
        {
          model: CategoryPackage,
          as: 'packages',
          where: { is_active: true },
          required: false,
          attributes: [
            'id',
            'name',
            'description',
            'price',
            'original_price',
            'features',
            'is_popular',
            'sort_order',
          ],
        },
        {
          model: CategoryFormField,
          as: 'form_fields',
          where: { is_active: true },
          required: false,
          attributes: [
            'id',
            'field_key',
            'label',
            'field_type',
            'placeholder',
            'options',
            'is_required',
            'sort_order',
          ],
        },
      ],
      order: [
        [{ model: CategoryPackage, as: 'packages' }, 'sort_order', 'ASC'],
        [{ model: CategoryPackage, as: 'packages' }, 'price', 'ASC'],
        [{ model: CategoryFormField, as: 'form_fields' }, 'sort_order', 'ASC'],
        [{ model: CategoryFormField, as: 'form_fields' }, 'created_at', 'ASC'],
      ],
    });

    if (!category) {
      throw new AppError('Kategori layanan tidak ditemukan.', 404);
    }

    const plain = category.get({ plain: true });
    const pkgs = plain.packages || [];
    const minPrice =
      pkgs.length > 0
        ? Math.min(...pkgs.map((p) => Number(p.price || 0)))
        : Number(plain.base_price || 0);

    return sendSuccess(res, { ...plain, packages: pkgs, min_price: minPrice });
  } catch (err) {
    return next(err);
  }
}

async function listCategoryEvents(req, res, next) {
  try {
    const category = await Category.findOne({
      where: { slug: req.params.slug, is_active: true },
    });
    if (!category) {
      throw new AppError('Kategori tidak ditemukan.', 404);
    }

    const today = nowJakarta().format('YYYY-MM-DD');

    const events = await Event.findAll({
      where: { category_id: category.id, is_active: true },
      include: [
        {
          model: EventDate,
          as: 'dates',
          where: { is_active: true, event_date: { [Op.gte]: today } },
          required: true,
          include: [
            {
              model: EventSlot,
              as: 'slots',
              where: { is_active: true },
              required: false,
            },
          ],
        },
      ],
    });

    const mapped = events.map((ev) => {
      const plain = ev.get({ plain: true });
      const dateStrs = plain.dates.map((d) => d.event_date).sort();
      const allSlots = plain.dates.flatMap((d) => d.slots || []);
      const availableQuota = sumBy(allSlots, (s) => Math.max(s.capacity - s.booked_count, 0));

      return {
        id: plain.id,
        category_id: plain.category_id,
        name: plain.name,
        venue: plain.venue,
        city: plain.city,
        description: plain.description,
        poster_url: plain.poster_url,
        active_dates_count: plain.dates.length,
        next_event_date: dateStrs[0] || null,
        last_event_date: dateStrs[dateStrs.length - 1] || null,
        available_quota: availableQuota,
      };
    });

    return sendSuccess(res, orderBy(mapped, ['next_event_date', 'name'], ['asc', 'asc']));
  } catch (err) {
    return next(err);
  }
}

async function listEventDates(req, res, next) {
  try {
    const today = nowJakarta().format('YYYY-MM-DD');

    const event = await Event.findOne({
      where: { id: req.params.id, is_active: true },
      include: [{ model: Category, as: 'category', attributes: ['id', 'base_price'] }],
    });
    if (!event) {
      throw new AppError('Event tidak ditemukan atau sudah tidak aktif.', 404);
    }

    const dates = await EventDate.findAll({
      where: { event_id: event.id, is_active: true, event_date: { [Op.gte]: today } },
      include: [{ model: EventSlot, as: 'slots', required: false }],
      order: [['event_date', 'ASC']],
    });

    const basePrice = Number(event.category?.base_price || 0);
    const result = dates.map((d) => {
      const plain = d.get({ plain: true });
      const activeSlots = (plain.slots || []).filter((s) => s.is_active);
      return {
        id: plain.id,
        event_id: plain.event_id,
        event_date: plain.event_date,
        start_time: plain.start_time,
        end_time: plain.end_time,
        slot_duration_min: plain.slot_duration_min,
        capacity_per_slot: plain.capacity_per_slot,
        effective_price: plain.price !== null ? Number(plain.price) : basePrice,
        total_slots: (plain.slots || []).length,
        available_quota: sumBy(activeSlots, (s) => Math.max(s.capacity - s.booked_count, 0)),
      };
    });

    return sendSuccess(res, result);
  } catch (err) {
    return next(err);
  }
}

async function listEventDateSlots(req, res, next) {
  try {
    const eventDate = await EventDate.findOne({
      where: { id: req.params.id, is_active: true },
      include: [
        {
          model: Event,
          as: 'event',
          where: { is_active: true },
          required: true,
          include: [{ model: Category, as: 'category', attributes: ['base_price'] }],
        },
        {
          model: EventSlot,
          as: 'slots',
          where: { is_active: true },
          required: false,
        },
      ],
      order: [[{ model: EventSlot, as: 'slots' }, 'start_time', 'ASC']],
    });

    if (!eventDate) {
      throw new AppError('Tanggal event tidak ditemukan atau sudah tidak aktif.', 404);
    }

    const plain = eventDate.get({ plain: true });
    const basePrice = Number(plain.event?.category?.base_price || 0);
    const slots = (plain.slots || []).map((s) => ({
      id: s.id,
      event_date_id: s.event_date_id,
      start_time: s.start_time,
      end_time: s.end_time,
      capacity: s.capacity,
      booked_count: s.booked_count,
      is_active: s.is_active,
      remaining_capacity: Math.max(s.capacity - s.booked_count, 0),
      is_full: s.booked_count >= s.capacity || !s.is_active,
    }));

    return sendSuccess(res, {
      event_date: {
        id: plain.id,
        event_date: plain.event_date,
        effective_price: plain.price !== null ? Number(plain.price) : basePrice,
      },
      slots,
    });
  } catch (err) {
    return next(err);
  }
}

async function getUnavailableDates(req, res, next) {
  try {
    const category = await Category.findOne({
      where: { slug: req.params.slug, is_active: true },
      attributes: ['id', 'slug', 'max_bookings_per_day'],
    });
    if (!category) {
      throw new AppError('Kategori tidak ditemukan.', 404);
    }

    const monthParam = req.query.month;
    const baseMonth =
      monthParam && /^\d{4}-\d{2}$/.test(monthParam)
        ? dayjs(`${monthParam}-01`)
        : nowJakarta().startOf('month');

    const startDate = baseMonth.startOf('month').format('YYYY-MM-DD');
    const endDate = baseMonth.endOf('month').format('YYYY-MM-DD');

    const [blockedList, monthBookings, rulesSetting] = await Promise.all([
      BlockedDate.findAll({
        where: {
          blocked_date: { [Op.between]: [startDate, endDate] },
          [Op.or]: [{ category_id: null }, { category_id: category.id }],
        },
      }),
      category.max_bookings_per_day
        ? Booking.findAll({
            where: {
              category_id: category.id,
              status: { [Op.ne]: 'CANCELLED' },
              booking_date: { [Op.between]: [startDate, endDate] },
            },
            attributes: ['booking_date'],
          })
        : Promise.resolve([]),
      Setting.findByPk('booking_rules'),
    ]);

    const groupedByDate = groupBy(monthBookings, 'booking_date');
    const fullDates = Object.entries(groupedByDate)
      .filter(([, list]) => list.length >= category.max_bookings_per_day)
      .map(([date]) => ({
        date,
        type: 'FULL',
        reason: 'Kuota booking harian penuh',
      }));

    const items = [
      ...blockedList.map((r) => ({
        date: r.blocked_date,
        type: 'BLOCKED',
        reason: r.reason || 'Tanggal tidak tersedia',
      })),
      ...fullDates,
    ];

    const unavailable = uniqBy(items, 'date');
    const bookingRules = rulesSetting?.value || { min_days_before: 1, max_days_ahead: 180 };

    return sendSuccess(res, {
      month: baseMonth.format('YYYY-MM'),
      unavailable_dates: unavailable,
      booking_rules: bookingRules,
    });
  } catch (err) {
    return next(err);
  }
}

async function getPaymentSettings(req, res, next) {
  try {
    const rows = await Setting.findAll({
      where: { key: { [Op.in]: ['qris', 'business', 'booking_rules'] } },
    });
    const map = {};
    for (const row of rows) {
      map[row.key] = row.value;
    }
    return sendSuccess(res, {
      qris: map.qris || {},
      business: map.business || {},
      booking_rules: map.booking_rules || { min_days_before: 1, max_days_ahead: 180 },
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listCategories,
  getCategoryBySlug,
  listCategoryEvents,
  listEventDates,
  listEventDateSlots,
  getUnavailableDates,
  getPaymentSettings,
};
