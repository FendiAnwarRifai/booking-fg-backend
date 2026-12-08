'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('category_packages', {
      id: {
        type: Sequelize.UUID,
        primaryKey: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      category_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'categories', key: 'id' },
        onDelete: 'CASCADE',
      },
      name: { type: Sequelize.STRING(120), allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      price: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0,
      },
      original_price: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: true,
      },
      features: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      is_popular: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('now()'),
      },
    });

    const pkgIndexes = await queryInterface.showIndex('category_packages');
    if (!pkgIndexes.some((i) => i.name === 'idx_category_packages_category')) {
      await queryInterface.addIndex('category_packages', ['category_id'], {
        name: 'idx_category_packages_category',
      });
    }

    const bookingCols = await queryInterface.describeTable('bookings');
    if (!bookingCols.package_id) {
      await queryInterface.addColumn('bookings', 'package_id', {
        type: Sequelize.UUID,
        allowNull: true,
        references: { model: 'category_packages', key: 'id' },
        onDelete: 'SET NULL',
      });
    }
    if (!bookingCols.package_name) {
      await queryInterface.addColumn('bookings', 'package_name', {
        type: Sequelize.STRING(120),
        allowNull: true,
      });
    }
  },

  async down(queryInterface) {
    const bookingCols = await queryInterface.describeTable('bookings');
    if (bookingCols.package_name) {
      await queryInterface.removeColumn('bookings', 'package_name');
    }
    if (bookingCols.package_id) {
      await queryInterface.removeColumn('bookings', 'package_id');
    }
    await queryInterface.dropTable('category_packages');
  },
};
