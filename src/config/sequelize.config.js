const env = require('./env');

const dialectOptions = env.dbSsl
  ? {
      ssl: {
        require: true,
        rejectUnauthorized: false,
      },
    }
  : {};

const baseConfig = {
  use_env_variable: 'DATABASE_URL',
  url: env.databaseUrl,
  dialect: 'postgres',
  logging: false,
  dialectOptions,
};

module.exports = {
  development: baseConfig,
  test: baseConfig,
  production: baseConfig,
};
