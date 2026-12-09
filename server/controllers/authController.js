const loginLimiter = require('../middleware/loginLimiter');
const authService = require('../services/authService');
const { dbRuleMessage } = require('../utils/dbRuleMessage');

/**
 * register
 * Delegating registration logic to AuthService.
 */
exports.register = async (req, res) => {
    try {
        // Handle full_name fallback
        if (!req.body.fullName && req.body.full_name) {
            req.body.fullName = req.body.full_name;
        }

        const result = await authService.register(req, req.body);
        res.status(201).json(result);
    } catch (err) {
        console.error("Register Error:", err);
        if (err.message === 'Invalid role') return res.status(403).send('Solo se pueden registrar pacientes');
        const ruleMsg = dbRuleMessage(err);
        if (ruleMsg) return res.status(400).send(ruleMsg);
        res.status(err.message === 'User already exists' ? 409 : 400).send(err.message);
    }
};

/**
 * login
 * Delegating login logic to AuthService.
 */
exports.login = async (req, res) => {
    try {
        const result = await authService.login(req, req.body);
        loginLimiter.recordSuccess(req, req.body?.username);
        res.status(200).json(result);
    } catch (err) {
        if (err.message === 'Invalid Credentials') loginLimiter.recordFailure(req, req.body?.username);
        console.error("Login Error:", err);
        res.status(err.message === 'Invalid Credentials' ? 400 : 500).send(err.message);
    }
};
