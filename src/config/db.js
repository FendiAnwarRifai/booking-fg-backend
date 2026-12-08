const { Sequelize } = require('sequelize');
const { types } = require('pg');
const env = require('./env');

// Return DATE columns as YYYY-MM-DD strings (no timezone drift)
types.setTypeParser(1082, (val) => val);
// Return NUMERIC/DECIMAL columns as JS numbers
types.setTypeParser(1700, (val) => (val === null ? null : parseFloat(val)));

const dialectOptions = env.dbSsl
  ? {
      ssl: {
        require: true,
        rejectUnauthorized: false,
      },
    }
  : {};

const sequelize = new Sequelize(env.databaseUrl, {
  dialect: 'postgres',
  logging: false,
  dialectOptions,
  pool: {
    max: env.isVercel ? 3 : 10,
    min: 0,
    acquire: 30000,
    idle: 10000,
  },
  define: {
    underscored: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  },
});

async function withTransaction(callback) {
  return sequelize.transaction(async (transaction) => callback(transaction));
}

module.exports = {
  sequelize,
  Sequelize,
  withTransaction,
};
