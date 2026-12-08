'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    async function ensureUniqueConstraint(table, fields, name) {
      const constraints = await queryInterface.showConstraint(table);
      if (constraints.some((c) => c.constraintName === name)) return;
      await queryInterface.addConstraint(table, {
        fields,
        type: 'unique',
        name,
      });
    }

    async function ensureIndex(table, fields, name) {
      const indexes = await queryInterface.showIndex(table);
      if (indexes.some((i) => i.name === name)) return;
      await queryInterface.addIndex(table, fields, { name });
    }

    await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    await queryInterface.createTable('users', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      name: { type: Sequelize.STRING(120), allowNull: false },
      email: { type: Sequelize.STRING(160), allowNull: false, unique: true },
      phone: { type: Sequelize.STRING(30), allowNull: true },
      password_hash: { type: Sequelize.TEXT, allowNull: false },
      role: {
        type: Sequelize.ENUM('client', 'admin'),
        allowNull: false,
        defaultValue: 'client',
      },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await queryInterface.createTable('categories', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      slug: { type: Sequelize.STRING(80), allowNull: false, unique: true },
      name: { type: Sequelize.STRING(120), allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      booking_type: {
        type: Sequelize.ENUM('EVENT_SLOT', 'DATE_LOCATION'),
        allowNull: false,
      },
      base_price: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0,
      },
      max_bookings_per_day: { type: Sequelize.INTEGER, allowNull: true },
      location_label: {
        type: Sequelize.STRING(80),
        allowNull: false,
        defaultValue: 'Lokasi',
      },
      sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await queryInterface.createTable('category_form_fields', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      category_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'categories', key: 'id' },
        onDelete: 'CASCADE',
      },
      field_key: { type: Sequelize.STRING(60), allowNull: false },
      label: { type: Sequelize.STRING(120), allowNull: false },
      field_type: { type: Sequelize.STRING(20), allowNull: false },
      placeholder: { type: Sequelize.STRING(160), allowNull: true },
      options: { type: Sequelize.JSONB, allowNull: true },
      is_required: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await ensureUniqueConstraint(
      'category_form_fields',
      ['category_id', 'field_key'],
      'uq_category_form_fields_category_key'
    );

    await queryInterface.createTable('events', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      category_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'categories', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING(160), allowNull: false },
      venue: { type: Sequelize.STRING(200), allowNull: true },
      city: { type: Sequelize.STRING(100), allowNull: true },
      description: { type: Sequelize.TEXT, allowNull: true },
      poster_url: { type: Sequelize.TEXT, allowNull: true },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await queryInterface.createTable('event_dates', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      event_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'events', key: 'id' },
        onDelete: 'CASCADE',
      },
      event_date: { type: Sequelize.DATEONLY, allowNull: false },
      start_time: { type: Sequelize.TIME, allowNull: false },
      end_time: { type: Sequelize.TIME, allowNull: false },
      slot_duration_min: { type: Sequelize.INTEGER, allowNull: false },
      capacity_per_slot: { type: Sequelize.INTEGER, allowNull: false },
      price: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await ensureUniqueConstraint('event_dates', ['event_id', 'event_date'], 'uq_event_dates_event_date');

    await queryInterface.createTable('event_slots', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      event_date_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'event_dates', key: 'id' },
        onDelete: 'CASCADE',
      },
      start_time: { type: Sequelize.TIME, allowNull: false },
      end_time: { type: Sequelize.TIME, allowNull: false },
      capacity: { type: Sequelize.INTEGER, allowNull: false },
      booked_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await ensureUniqueConstraint('event_slots', ['event_date_id', 'start_time'], 'uq_event_slots_date_start');

    const slotConstraints = await queryInterface.showConstraint('event_slots');
    if (!slotConstraints.some((c) => c.constraintName === 'chk_event_slots_booked_bounds')) {
      await queryInterface.sequelize.query(
        'ALTER TABLE event_slots ADD CONSTRAINT chk_event_slots_booked_bounds CHECK (booked_count >= 0 AND booked_count <= capacity);'
      );
    }

    await queryInterface.createTable('blocked_dates', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      category_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'categories', key: 'id' },
        onDelete: 'CASCADE',
      },
      blocked_date: { type: Sequelize.DATEONLY, allowNull: false },
      reason: { type: Sequelize.STRING(200), allowNull: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await queryInterface.createTable('bookings', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      booking_code: { type: Sequelize.STRING(30), allowNull: false, unique: true },
      user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'users', key: 'id' },
      },
      category_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'categories', key: 'id' },
      },
      event_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'events', key: 'id' },
      },
      event_slot_id: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'event_slots', key: 'id' },
      },
      booking_date: { type: Sequelize.DATEONLY, allowNull: false },
      start_time: { type: Sequelize.TIME, allowNull: true },
      end_time: { type: Sequelize.TIME, allowNull: true },
      location_text: { type: Sequelize.TEXT, allowNull: true },
      location_url: { type: Sequelize.TEXT, allowNull: true },
      participants: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      form_data: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      notes: { type: Sequelize.TEXT, allowNull: true },
      total_price: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0,
      },
      status: {
        type: Sequelize.ENUM('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'PENDING',
      },
      invoice_email_sent: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      invoice_email_error: { type: Sequelize.TEXT, allowNull: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await queryInterface.createTable('payments', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      booking_id: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        references: { model: 'bookings', key: 'id' },
        onDelete: 'CASCADE',
      },
      method: {
        type: Sequelize.ENUM('OTS', 'QRIS'),
        allowNull: false,
      },
      status: {
        type: Sequelize.ENUM('UNPAID', 'WAITING_VERIFICATION', 'PAID', 'REJECTED'),
        allowNull: false,
        defaultValue: 'UNPAID',
      },
      amount: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      proof_url: { type: Sequelize.TEXT, allowNull: true },
      paid_at: { type: Sequelize.DATE, allowNull: true },
      verified_by: {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'users', key: 'id' },
      },
      admin_note: { type: Sequelize.TEXT, allowNull: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await queryInterface.createTable('settings', {
      key: { type: Sequelize.STRING(80), primaryKey: true },
      value: { type: Sequelize.JSONB, allowNull: false },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    await ensureIndex('bookings', ['user_id'], 'idx_bookings_user');
    await ensureIndex('bookings', ['booking_date'], 'idx_bookings_date');
    await ensureIndex('bookings', ['status'], 'idx_bookings_status');
    await ensureIndex('bookings', ['category_id'], 'idx_bookings_category');
    await ensureIndex('event_slots', ['event_date_id'], 'idx_slots_date');
    await ensureIndex('blocked_dates', ['blocked_date'], 'idx_blocked_dates_date');
  },

  async down(queryInterface) {
    await queryInterface.dropTable('settings');
    await queryInterface.dropTable('payments');
    await queryInterface.dropTable('bookings');
    await queryInterface.dropTable('blocked_dates');
    await queryInterface.dropTable('event_slots');
    await queryInterface.dropTable('event_dates');
    await queryInterface.dropTable('events');
    await queryInterface.dropTable('category_form_fields');
    await queryInterface.dropTable('categories');
    await queryInterface.dropTable('users');

    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_payments_status";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_payments_method";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_bookings_status";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_categories_booking_type";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_users_role";');
  },
};
