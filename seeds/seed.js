const { sequelize } = require('../src/models');
const { seedSampleData } = require('../src/services/seed.service');
const { syncModels } = require('../src/services/database.service');

async function seed() {
  console.log('[SEED] Memastikan skema database sinkron...');
  await syncModels({ runMigrations: true });

  console.log('[SEED] Memulai seeding database via Sequelize (mode: reset)...');
  await seedSampleData({ mode: 'reset' });

  console.log('[SEED] Selesai! Data sample berhasil dimuat via Sequelize.');
  console.log('  Admin  : admin@studio.test / Admin123!');
  console.log('  Client : rina@example.com / Client123!');
  console.log('  Client : dika@example.com / Client123!');
}

seed()
  .then(() => sequelize.close())
  .catch(async (err) => {
    console.error('[SEED] Gagal:', err);
    await sequelize.close();
    process.exit(1);
  });
