const express = require('express');
const { z } = require('zod');
const authController = require('../controllers/auth.controller');
const { requireAuth } = require('../middlewares/auth');
const { validate } = require('../middlewares/validate');
const { authRateLimiter } = require('../middlewares/rateLimit');

const router = express.Router();

const registerSchema = z.object({
  name: z.string().min(2, 'Nama minimal 2 karakter').max(120),
  email: z.string().email('Format email tidak valid').max(160),
  phone: z.string().max(30).optional().nullable(),
  password: z.string().min(6, 'Password minimal 6 karakter').max(100),
});

const loginSchema = z.object({
  email: z.string().email('Format email tidak valid'),
  password: z.string().min(1, 'Password wajib diisi'),
  role: z.enum(['client', 'admin']).optional(),
});

const googleLoginSchema = z.object({
  credential: z.string().min(10, 'Token Google tidak valid'),
});

const updateProfileSchema = z
  .object({
    name: z.string().min(2, 'Nama minimal 2 karakter').max(120).optional(),
    phone: z.string().max(30).optional().nullable(),
    current_password: z.string().optional(),
    new_password: z.string().min(6, 'Password baru minimal 6 karakter').max(100).optional(),
  })
  .refine((data) => !data.new_password || Boolean(data.current_password), {
    message: 'Password saat ini wajib diisi untuk mengganti password',
    path: ['current_password'],
  });

router.get('/config', authController.getAuthConfig);
router.post('/register', authRateLimiter, validate(registerSchema), authController.register);
router.post('/login', authRateLimiter, validate(loginSchema), authController.login);
router.post('/google', authRateLimiter, validate(googleLoginSchema), authController.googleLogin);
router.get('/me', requireAuth, authController.me);
router.patch('/me', requireAuth, validate(updateProfileSchema), authController.updateProfile);

module.exports = router;
