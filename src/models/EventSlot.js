const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'EventSlot',
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      event_date_id: { type: DataTypes.UUID, allowNull: false },
      start_time: { type: DataTypes.TIME, allowNull: false },
      end_time: { type: DataTypes.TIME, allowNull: false },
      capacity: { type: DataTypes.INTEGER, allowNull: false },
      booked_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'event_slots',
    }
  );
