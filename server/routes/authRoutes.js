const express = require('express');
const router = express.Router();
const { checkLogin } = require('../middleware/loginLimiter');
const authController = require('../controllers/authController');

router.post('/register', authController.register);
router.post('/login', checkLogin, authController.login);

module.exports = router;
