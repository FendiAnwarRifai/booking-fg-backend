const { sequelize, Sequelize, withTransaction } = require('../config/db');

const User = require('./User')(sequelize);
const Category = require('./Category')(sequelize);
const CategoryPackage = require('./CategoryPackage')(sequelize);
const CategoryFormField = require('./CategoryFormField')(sequelize);
const Event = require('./Event')(sequelize);
const EventDate = require('./EventDate')(sequelize);
const EventSlot = require('./EventSlot')(sequelize);
const BlockedDate = require('./BlockedDate')(sequelize);
const Booking = require('./Booking')(sequelize);
const Payment = require('./Payment')(sequelize);
const Setting = require('./Setting')(sequelize);

// Associations
Category.hasMany(CategoryPackage, {
  foreignKey: 'category_id',
  as: 'packages',
  onDelete: 'CASCADE',
});
CategoryPackage.belongsTo(Category, { foreignKey: 'category_id', as: 'category' });

Category.hasMany(CategoryFormField, {
  foreignKey: 'category_id',
  as: 'form_fields',
  onDelete: 'CASCADE',
});
CategoryFormField.belongsTo(Category, { foreignKey: 'category_id', as: 'category' });

Category.hasMany(Event, { foreignKey: 'category_id', as: 'events', onDelete: 'CASCADE' });
Event.belongsTo(Category, { foreignKey: 'category_id', as: 'category' });

Event.hasMany(EventDate, { foreignKey: 'event_id', as: 'dates', onDelete: 'CASCADE' });
EventDate.belongsTo(Event, { foreignKey: 'event_id', as: 'event' });

EventDate.hasMany(EventSlot, { foreignKey: 'event_date_id', as: 'slots', onDelete: 'CASCADE' });
EventSlot.belongsTo(EventDate, { foreignKey: 'event_date_id', as: 'event_date' });

Category.hasMany(BlockedDate, {
  foreignKey: 'category_id',
  as: 'blocked_dates',
  onDelete: 'CASCADE',
});
BlockedDate.belongsTo(Category, { foreignKey: 'category_id', as: 'category' });

User.hasMany(Booking, { foreignKey: 'user_id', as: 'bookings' });
Booking.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

Category.hasMany(Booking, { foreignKey: 'category_id', as: 'bookings' });
Booking.belongsTo(Category, { foreignKey: 'category_id', as: 'category' });

CategoryPackage.hasMany(Booking, { foreignKey: 'package_id', as: 'bookings' });
Booking.belongsTo(CategoryPackage, { foreignKey: 'package_id', as: 'package' });

Event.hasMany(Booking, { foreignKey: 'event_id', as: 'bookings' });
Booking.belongsTo(Event, { foreignKey: 'event_id', as: 'event' });

EventSlot.hasMany(Booking, { foreignKey: 'event_slot_id', as: 'bookings' });
Booking.belongsTo(EventSlot, { foreignKey: 'event_slot_id', as: 'slot' });

Booking.hasOne(Payment, { foreignKey: 'booking_id', as: 'payment', onDelete: 'CASCADE' });
Payment.belongsTo(Booking, { foreignKey: 'booking_id', as: 'booking' });

User.hasMany(Payment, { foreignKey: 'verified_by', as: 'verified_payments' });
Payment.belongsTo(User, { foreignKey: 'verified_by', as: 'verifier' });

module.exports = {
  sequelize,
  Sequelize,
  Op: Sequelize.Op,
  withTransaction,
  User,
  Category,
  CategoryPackage,
  CategoryFormField,
  Event,
  EventDate,
  EventSlot,
  BlockedDate,
  Booking,
  Payment,
  Setting,
};
