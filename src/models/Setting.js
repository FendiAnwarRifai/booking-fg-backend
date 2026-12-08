const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'Setting',
    {
      key: { type: DataTypes.STRING(80), primaryKey: true },
      value: { type: DataTypes.JSONB, allowNull: false },
    },
    {
      tableName: 'settings',
    }
  );
