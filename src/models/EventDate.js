const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'EventDate',
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      event_id: { type: DataTypes.UUID, allowNull: false },
      event_date: { type: DataTypes.DATEONLY, allowNull: false },
      start_time: { type: DataTypes.TIME, allowNull: false },
      end_time: { type: DataTypes.TIME, allowNull: false },
      slot_duration_min: { type: DataTypes.INTEGER, allowNull: false },
      capacity_per_slot: { type: DataTypes.INTEGER, allowNull: false },
      price: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: true,
        get() {
          const raw = this.getDataValue('price');
          return raw === null || raw === undefined ? null : parseFloat(raw);
        },
      },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'event_dates',
    }
  );
