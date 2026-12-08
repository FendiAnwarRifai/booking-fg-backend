const express = require('express');
const publicController = require('../controllers/public.controller');

const router = express.Router();

router.get('/categories', publicController.listCategories);
router.get('/categories/:slug', publicController.getCategoryBySlug);
router.get('/categories/:slug/events', publicController.listCategoryEvents);
router.get('/categories/:slug/unavailable-dates', publicController.getUnavailableDates);
router.get('/events/:id/dates', publicController.listEventDates);
router.get('/event-dates/:id/slots', publicController.listEventDateSlots);
router.get('/settings/payment', publicController.getPaymentSettings);

module.exports = router;
