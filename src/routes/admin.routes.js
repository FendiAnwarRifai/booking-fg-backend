const express = require('express');
const { z } = require('zod');
const adminController = require('../controllers/admin.controller');
const { requireAuth, requireRole, requireAuthOrDownloadToken } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const { createUploader } = require('../middlewares/upload');

const router = express.Router();

// Direct invoice PDF download supports both Bearer JWT and short-lived ?dl_token= (native/IDM friendly)
router.get(
  '/bookings/:id/invoice.pdf',
  requireAuthOrDownloadToken({ role: 'admin', purpose: 'admin_invoice_download' }),
  adminController.downloadBookingInvoice
);

router.use(requireAuth, requireRole('admin'));

// Schemas
const categoryCreateSchema = z.object({
  slug: z.string().min(2, 'Slug minimal 2 karakter').max(80),
  name: z.string().min(2, 'Nama kategori minimal 2 karakter').max(120),
  description: z.string().optional().nullable(),
  booking_type: z.enum(['EVENT_SLOT', 'DATE_LOCATION']),
  base_price: z.coerce.number().min(0, 'Harga tidak boleh negatif'),
  max_bookings_per_day: z.coerce.number().int().positive().optional().nullable(),
  location_label: z.string().max(80).optional().nullable(),
  sort_order: z.coerce.number().int().optional(),
  is_active: z.boolean().optional(),
});

const categoryUpdateSchema = categoryCreateSchema.partial();

const fieldCreateSchema = z.object({
  field_key: z.string().min(1, 'Field key wajib diisi').max(60),
  label: z.string().min(1, 'Label wajib diisi').max(120),
  field_type: z.enum(['text', 'textarea', 'number', 'select', 'checkbox', 'tel', 'url', 'email']),
  placeholder: z.string().max(160).optional().nullable(),
  options: z.array(z.string()).optional().nullable(),
  is_required: z.boolean().optional(),
  is_active: z.boolean().optional(),
  sort_order: z.coerce.number().int().optional(),
});

const fieldUpdateSchema = fieldCreateSchema.partial();

const fieldReorderSchema = z.object({
  field_ids: z.array(z.string().uuid()).min(1),
});

const packageCreateSchema = z.object({
  name: z.string().min(1, 'Nama paket wajib diisi').max(120),
  description: z.string().optional().nullable(),
  price: z.coerce.number().min(0, 'Harga paket tidak boleh negatif'),
  original_price: z.coerce.number().min(0).optional().nullable(),
  features: z.array(z.string()).optional().default([]),
  is_popular: z.boolean().optional(),
  is_active: z.boolean().optional(),
  sort_order: z.coerce.number().int().optional(),
});

const packageUpdateSchema = packageCreateSchema.partial();

const packageReorderSchema = z.object({
  package_ids: z.array(z.string().uuid()).min(1),
});

const eventCreateSchema = z.object({
  category_id: z.string().uuid('Kategori event tidak valid'),
  name: z.string().min(2, 'Nama event minimal 2 karakter').max(160),
  venue: z.string().max(200).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  description: z.string().optional().nullable(),
  poster_url: z.string().optional().nullable(),
  is_active: z.boolean().optional(),
});

const eventUpdateSchema = eventCreateSchema.partial();

const timeRegex = /^\d{2}:\d{2}(:\d{2})?$/;

const eventDateCreateSchema = z.object({
  event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD'),
  start_time: z.string().regex(timeRegex, 'Format jam mulai harus HH:MM'),
  end_time: z.string().regex(timeRegex, 'Format jam selesai harus HH:MM'),
  slot_duration_min: z.coerce.number().int().min(5, 'Durasi minimal 5 menit').max(480),
  capacity_per_slot: z.coerce.number().int().min(1, 'Kapasitas minimal 1').max(500),
  price: z.coerce.number().min(0).optional().nullable(),
  is_active: z.boolean().optional(),
});

const eventDateUpdateSchema = eventDateCreateSchema.partial();

const slotUpdateSchema = z.object({
  slot_id: z.string().uuid().optional(),
  capacity: z.coerce.number().int().min(1).max(500).optional(),
  is_active: z.boolean().optional(),
});

const blockedDateCreateSchema = z.object({
  category_id: z.string().uuid().optional().nullable(),
  blocked_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD'),
  reason: z.string().max(200).optional().nullable(),
});

const bookingStatusSchema = z.object({
  status: z.enum(['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED']),
  total_price: z.coerce.number().min(0).optional(),
});

const paymentUpdateSchema = z.object({
  status: z.enum(['UNPAID', 'WAITING_VERIFICATION', 'PAID', 'REJECTED']),
  admin_note: z.string().max(500).optional().nullable(),
  confirm_booking: z.boolean().optional(),
});

const cleanSampleSchema = z.object({
  include_categories: z.boolean().optional().default(false),
});

// Dashboard
router.get('/dashboard', adminController.getDashboard);

// Categories & Dynamic Form Fields
router.get('/categories', adminController.listCategories);
router.get('/categories/:id', adminController.getCategory);
router.post('/categories', validate(categoryCreateSchema), adminController.createCategory);
router.put('/categories/:id', validate(categoryUpdateSchema), adminController.updateCategory);
router.delete('/categories/:id', adminController.deleteCategory);

router.get('/categories/:id/fields', adminController.listCategoryFields);
router.post('/categories/:id/fields', validate(fieldCreateSchema), adminController.createCategoryField);
router.patch(
  '/categories/:id/fields/reorder',
  validate(fieldReorderSchema),
  adminController.reorderCategoryFields
);
router.put(
  '/categories/:id/fields/:fieldId',
  validate(fieldUpdateSchema),
  adminController.updateCategoryField
);
router.delete('/categories/:id/fields/:fieldId', adminController.deleteCategoryField);

// Category Packages (Tiered Pricing)
router.get('/categories/:id/packages', adminController.listCategoryPackages);
router.post(
  '/categories/:id/packages',
  validate(packageCreateSchema),
  adminController.createCategoryPackage
);
router.patch(
  '/categories/:id/packages/reorder',
  validate(packageReorderSchema),
  adminController.reorderCategoryPackages
);
router.put(
  '/categories/:id/packages/:packageId',
  validate(packageUpdateSchema),
  adminController.updateCategoryPackage
);
router.delete('/categories/:id/packages/:packageId', adminController.deleteCategoryPackage);

// Events, Event Dates & Slots
router.get('/events', adminController.listEvents);
router.get('/events/:id', adminController.getEvent);
router.post('/events', validate(eventCreateSchema), adminController.createEvent);
router.put('/events/:id', validate(eventUpdateSchema), adminController.updateEvent);
router.delete('/events/:id', adminController.deleteEvent);

router.get('/events/:id/dates', adminController.listEventDates);
router.post('/events/:id/dates', validate(eventDateCreateSchema), adminController.createEventDate);
router.put(
  '/events/:id/dates/:dateId',
  validate(eventDateUpdateSchema),
  adminController.updateEventDate
);
router.delete('/events/:id/dates/:dateId', adminController.deleteEventDate);

router.get('/event-dates/:id/slots', adminController.listEventDateSlots);
router.patch(
  '/event-dates/:id/slots',
  validate(slotUpdateSchema),
  adminController.updateEventSlot
);
router.patch(
  '/event-dates/:id/slots/:slotId',
  validate(slotUpdateSchema),
  adminController.updateEventSlot
);

// Blocked Dates
router.get('/blocked-dates', adminController.listBlockedDates);
router.post('/blocked-dates', validate(blockedDateCreateSchema), adminController.createBlockedDate);
router.delete('/blocked-dates/:id', adminController.deleteBlockedDate);

// Bookings & Payments
router.get('/bookings', adminController.listBookings);
router.get('/bookings/export.xlsx', adminController.exportBookingsExcel);
router.get('/bookings/export-excel', adminController.exportBookingsExcel);
router.get('/bookings/:id', adminController.getBookingDetail);
router.patch(
  '/bookings/:id/status',
  validate(bookingStatusSchema),
  adminController.updateBookingStatus
);
router.post('/bookings/:id/invoice-token', adminController.createBookingInvoiceToken);
router.patch('/payments/:id', validate(paymentUpdateSchema), adminController.updatePaymentStatus);

// Settings & Invoice Preview
router.get('/settings', adminController.listSettings);
router.post('/settings/invoice_template/preview', adminController.previewInvoiceTemplate);
router.get('/settings/:key', adminController.getSetting);
router.put('/settings/:key', adminController.putSetting);

// File Uploads (qris, logo, poster)
const dynamicUploader = createUploader();
router.post('/uploads/:type', dynamicUploader.single('file'), adminController.uploadAsset);

// Clients
router.get('/clients', adminController.listClients);

// Database Management
router.get('/database/status', adminController.getDatabaseStatus);
router.post('/database/sync', adminController.syncDatabase);
router.post('/database/seed-sample', adminController.seedSampleDatabase);
router.post(
  '/database/clean-sample',
  validate(cleanSampleSchema),
  adminController.cleanSampleDatabase
);

module.exports = router;
