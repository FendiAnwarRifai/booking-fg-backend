const express = require('express');
const { z } = require('zod');
const clientController = require('../controllers/client.controller');
const { requireAuth, requireRole, requireAuthOrDownloadToken } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const { createUploader } = require('../middlewares/upload');

const router = express.Router();

// Direct invoice download supports both Bearer JWT and short-lived ?dl_token= (for native/IDM download)
router.get(
  '/:id/invoice.pdf',
  requireAuthOrDownloadToken({ role: 'client', purpose: 'client_invoice_download' }),
  clientController.downloadMyInvoice
);

router.use(requireAuth, requireRole('client'));

const createBookingSchema = z
  .object({
    category_id: z.string().uuid().optional(),
    category_slug: z.string().min(1).optional(),
    package_id: z.string().uuid().optional().nullable(),
    event_slot_id: z.string().uuid().optional().nullable(),
    booking_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD')
      .optional()
      .nullable(),
    location_text: z.string().max(500).optional().nullable(),
    location_url: z.string().max(500).optional().nullable(),
    participants: z.coerce.number().int().min(1, 'Minimal 1 peserta').max(50).default(1),
    form_data: z.record(z.any()).optional().default({}),
    notes: z.string().max(1000).optional().nullable(),
    payment_method: z.enum(['OTS', 'QRIS']),
  })
  .refine((data) => Boolean(data.category_id || data.category_slug), {
    message: 'category_id atau category_slug wajib diisi',
  });

const proofUploader = createUploader('proof');

router.post('/', validate(createBookingSchema), clientController.createBooking);
router.get('/', clientController.listMyBookings);
router.get('/:id', clientController.getMyBookingDetail);
router.post('/:id/invoice-token', clientController.createMyInvoiceToken);
router.post('/:id/resend-invoice', clientController.resendMyInvoice);
router.post('/:id/payment-proof', proofUploader.single('file'), clientController.uploadPaymentProof);
router.patch('/:id/cancel', clientController.cancelMyBooking);

module.exports = router;
