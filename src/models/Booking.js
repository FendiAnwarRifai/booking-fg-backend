const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'Booking',
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      booking_code: { type: DataTypes.STRING(30), allowNull: false, unique: true },
      user_id: { type: DataTypes.UUID, allowNull: false },
      category_id: { type: DataTypes.UUID, allowNull: false },
      package_id: { type: DataTypes.UUID, allowNull: true },
      package_name: { type: DataTypes.STRING(120), allowNull: true },
      event_id: { type: DataTypes.UUID, allowNull: true },
      event_slot_id: { type: DataTypes.UUID, allowNull: true },
      booking_date: { type: DataTypes.DATEONLY, allowNull: false },
      start_time: { type: DataTypes.TIME, allowNull: true },
      end_time: { type: DataTypes.TIME, allowNull: true },
      location_text: { type: DataTypes.TEXT, allowNull: true },
      location_url: { type: DataTypes.TEXT, allowNull: true },
      participants: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      form_data: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      notes: { type: DataTypes.TEXT, allowNull: true },
      total_price: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0,
        get() {
          const raw = this.getDataValue('total_price');
          return raw === null || raw === undefined ? 0 : parseFloat(raw);
        },
      },
      status: {
        type: DataTypes.ENUM('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'PENDING',
      },
      invoice_email_sent: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      invoice_email_error: { type: DataTypes.TEXT, allowNull: true },
    },
    {
      tableName: 'bookings',
    }
  );
