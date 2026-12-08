const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'Category',
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      slug: { type: DataTypes.STRING(80), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      booking_type: {
        type: DataTypes.ENUM('EVENT_SLOT', 'DATE_LOCATION'),
        allowNull: false,
      },
      base_price: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0,
        get() {
          const raw = this.getDataValue('base_price');
          return raw === null || raw === undefined ? 0 : parseFloat(raw);
        },
      },
      max_bookings_per_day: { type: DataTypes.INTEGER, allowNull: true },
      location_label: {
        type: DataTypes.STRING(80),
        allowNull: false,
        defaultValue: 'Lokasi',
      },
      sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'categories',
    }
  );
