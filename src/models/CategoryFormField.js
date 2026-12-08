const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'CategoryFormField',
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      category_id: { type: DataTypes.UUID, allowNull: false },
      field_key: { type: DataTypes.STRING(60), allowNull: false },
      label: { type: DataTypes.STRING(120), allowNull: false },
      field_type: { type: DataTypes.STRING(20), allowNull: false },
      placeholder: { type: DataTypes.STRING(160), allowNull: true },
      options: { type: DataTypes.JSONB, allowNull: true },
      is_required: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    {
      tableName: 'category_form_fields',
    }
  );
