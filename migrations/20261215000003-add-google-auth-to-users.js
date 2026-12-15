'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('users', 'password_hash', {
      type: Sequelize.TEXT,
      allowNull: true,
    });

    const userCols = await queryInterface.describeTable('users');

    if (!userCols.google_id) {
      await queryInterface.addColumn('users', 'google_id', {
        type: Sequelize.STRING(128),
        allowNull: true,
      });
    }

    if (!userCols.auth_provider) {
      await queryInterface.addColumn('users', 'auth_provider', {
        type: Sequelize.STRING(20),
        allowNull: false,
        defaultValue: 'local',
      });
    }

    if (!userCols.avatar_url) {
      await queryInterface.addColumn('users', 'avatar_url', {
        type: Sequelize.TEXT,
        allowNull: true,
      });
    }

    const indexes = await queryInterface.showIndex('users');
    if (!indexes.some((i) => i.name === 'uq_users_google_id')) {
      await queryInterface.addIndex('users', ['google_id'], {
        unique: true,
        name: 'uq_users_google_id',
      });
    }
  },

  async down(queryInterface, Sequelize) {
    const indexes = await queryInterface.showIndex('users');
    if (indexes.some((i) => i.name === 'uq_users_google_id')) {
      await queryInterface.removeIndex('users', 'uq_users_google_id');
    }

    const userCols = await queryInterface.describeTable('users');
    if (userCols.avatar_url) {
      await queryInterface.removeColumn('users', 'avatar_url');
    }
    if (userCols.auth_provider) {
      await queryInterface.removeColumn('users', 'auth_provider');
    }
    if (userCols.google_id) {
      await queryInterface.removeColumn('users', 'google_id');
    }

    const [nullCheck] = await queryInterface.sequelize.query(
      'SELECT COUNT(*)::int AS cnt FROM users WHERE password_hash IS NULL'
    );
    if ((nullCheck[0]?.cnt || 0) === 0) {
      await queryInterface.changeColumn('users', 'password_hash', {
        type: Sequelize.TEXT,
        allowNull: false,
      });
    }
  },
};
