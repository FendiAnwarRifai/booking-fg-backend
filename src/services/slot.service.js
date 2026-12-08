const { EventDate, EventSlot } = require('../models');
const { AppError } = require('../middlewares/error');

function parseTimeToMinutes(timeStr) {
  const parts = String(timeStr || '').split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1] || '0', 10);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    throw new AppError(`Format jam tidak valid: ${timeStr}`, 400);
  }
  return h * 60 + m;
}

function minutesToTime(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
}

function computeSlotIntervals(startTime, endTime, slotDurationMin) {
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  const duration = parseInt(slotDurationMin, 10);

  if (duration <= 0) {
    throw new AppError('Durasi slot harus lebih dari 0 menit', 400);
  }
  if (endMin <= startMin) {
    throw new AppError('Jam selesai harus lebih besar dari jam mulai', 400);
  }
  if (startMin + duration > endMin) {
    throw new AppError('Rentang jam terlalu pendek untuk durasi slot yang dipilih', 400);
  }

  const intervals = [];
  for (let cur = startMin; cur + duration <= endMin; cur += duration) {
    intervals.push({
      start_time: minutesToTime(cur),
      end_time: minutesToTime(cur + duration),
    });
  }
  return intervals;
}

function toSlotDto(slotInstance) {
  const plain = typeof slotInstance.get === 'function' ? slotInstance.get({ plain: true }) : slotInstance;
  return {
    ...plain,
    remaining_capacity: Math.max(plain.capacity - plain.booked_count, 0),
  };
}

/**
 * Generates or reconciles event_slots for an event_date using Sequelize.
 * Preserves any slot that already has booked_count > 0.
 */
async function generateSlots(eventDateId, transaction = null) {
  const opts = transaction ? { transaction } : {};

  const eventDate = await EventDate.findByPk(eventDateId, opts);
  if (!eventDate) {
    throw new AppError('Tanggal event tidak ditemukan', 404);
  }

  const intervals = computeSlotIntervals(
    eventDate.start_time,
    eventDate.end_time,
    eventDate.slot_duration_min
  );

  const existingSlots = await EventSlot.findAll({
    where: { event_date_id: eventDateId },
    order: [['start_time', 'ASC']],
    ...opts,
  });

  const existingByStart = new Map();
  for (const slot of existingSlots) {
    existingByStart.set(String(slot.start_time).slice(0, 8), slot);
  }

  const targetStarts = new Set(intervals.map((i) => i.start_time));

  // Delete empty slots no longer in schedule
  for (const slot of existingSlots) {
    const startKey = String(slot.start_time).slice(0, 8);
    if (!targetStarts.has(startKey) && slot.booked_count === 0) {
      await slot.destroy(opts);
    }
  }

  // Upsert slots while protecting booked_count
  for (const interval of intervals) {
    const existing = existingByStart.get(interval.start_time);
    if (existing) {
      if (eventDate.capacity_per_slot < existing.booked_count) {
        throw new AppError(
          `Kapasitas slot (${eventDate.capacity_per_slot}) tidak boleh kurang dari jumlah peserta yang sudah booking (${existing.booked_count}) pada jam ${interval.start_time.slice(0, 5)}`,
          400
        );
      }
      await existing.update(
        {
          end_time: interval.end_time,
          capacity: eventDate.capacity_per_slot,
        },
        opts
      );
    } else {
      await EventSlot.create(
        {
          event_date_id: eventDateId,
          start_time: interval.start_time,
          end_time: interval.end_time,
          capacity: eventDate.capacity_per_slot,
          booked_count: 0,
          is_active: true,
        },
        opts
      );
    }
  }

  const updatedSlots = await EventSlot.findAll({
    where: { event_date_id: eventDateId },
    order: [['start_time', 'ASC']],
    ...opts,
  });

  return updatedSlots.map(toSlotDto);
}

async function updateSingleSlot(slotId, { capacity, is_active }, transaction = null) {
  const opts = transaction ? { transaction } : {};

  const slot = await EventSlot.findByPk(slotId, opts);
  if (!slot) {
    throw new AppError('Slot tidak ditemukan', 404);
  }

  const nextCapacity = capacity !== undefined ? Number(capacity) : slot.capacity;
  if (nextCapacity < slot.booked_count) {
    throw new AppError(
      `Kapasitas tidak boleh lebih kecil dari jumlah yang sudah terisi (${slot.booked_count})`,
      400
    );
  }
  if (nextCapacity < 1) {
    throw new AppError('Kapasitas minimal adalah 1', 400);
  }

  const nextActive = is_active !== undefined ? Boolean(is_active) : slot.is_active;

  await slot.update({ capacity: nextCapacity, is_active: nextActive }, opts);
  return toSlotDto(slot);
}

module.exports = {
  parseTimeToMinutes,
  minutesToTime,
  computeSlotIntervals,
  toSlotDto,
  generateSlots,
  updateSingleSlot,
};
