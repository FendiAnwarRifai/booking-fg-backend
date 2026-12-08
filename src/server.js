const env = require('./config/env');
const { sequelize } = require('./models');
const app = require('./app');

async function start() {
  try {
    await sequelize.authenticate();
    console.log('[DB] Terhubung ke PostgreSQL via Sequelize');
  } catch (err) {
    console.error('[DB] Gagal terhubung ke PostgreSQL:', err.message);
    process.exit(1);
  }

  app.listen(env.port, () => {
    console.log(`[SERVER] Photography Booking API berjalan di http://localhost:${env.port}`);
    console.log(`[CORS] Mengizinkan origin: ${env.clientUrl}, ${env.adminUrl}`);
  });
}

start();
