const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'CategoryPackage',
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      category_id: { type: DataTypes.UUID, allowNull: false },
      name: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      price: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0,
        get() {
          const raw = this.getDataValue('price');
          return raw === null || raw === undefined ? 0 : parseFloat(raw);
        },
      },
      original_price: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: true,
        get() {
          const raw = this.getDataValue('original_price');
          return raw === null || raw === undefined ? null : parseFloat(raw);
        },
      },
      features: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      is_popular: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    {
      tableName: 'category_packages',
    }
  );
