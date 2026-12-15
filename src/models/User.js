const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'User',
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      name: { type: DataTypes.STRING(120), allowNull: false },
      email: { type: DataTypes.STRING(160), allowNull: false, unique: true },
      phone: { type: DataTypes.STRING(30), allowNull: true },
      password_hash: { type: DataTypes.TEXT, allowNull: true },
      google_id: { type: DataTypes.STRING(128), allowNull: true, unique: true },
      auth_provider: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'local',
      },
      avatar_url: { type: DataTypes.TEXT, allowNull: true },
      role: {
        type: DataTypes.ENUM('client', 'admin'),
        allowNull: false,
        defaultValue: 'client',
      },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      tableName: 'users',
    }
  );
