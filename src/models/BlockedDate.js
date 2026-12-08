const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'BlockedDate',
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      category_id: { type: DataTypes.UUID, allowNull: true },
      blocked_date: { type: DataTypes.DATEONLY, allowNull: false },
      reason: { type: DataTypes.STRING(200), allowNull: true },
    },
    {
      tableName: 'blocked_dates',
    }
  );
