const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'Payment',
    {
      id: {
        type: DataTypes.UUID,
        primaryKey: true,
        defaultValue: DataTypes.UUIDV4,
      },
      booking_id: { type: DataTypes.UUID, allowNull: false, unique: true },
      method: {
        type: DataTypes.ENUM('OTS', 'QRIS'),
        allowNull: false,
      },
      status: {
        type: DataTypes.ENUM('UNPAID', 'WAITING_VERIFICATION', 'PAID', 'REJECTED'),
        allowNull: false,
        defaultValue: 'UNPAID',
      },
      amount: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        get() {
          const raw = this.getDataValue('amount');
          return raw === null || raw === undefined ? 0 : parseFloat(raw);
        },
      },
      proof_url: { type: DataTypes.TEXT, allowNull: true },
      paid_at: { type: DataTypes.DATE, allowNull: true },
      verified_by: { type: DataTypes.UUID, allowNull: true },
      admin_note: { type: DataTypes.TEXT, allowNull: true },
    },
    {
      tableName: 'payments',
    }
  );
