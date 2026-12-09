const userRepository = require('../../repositories/userRepository');
const userAccountService = require('../../services/UserAccountService');
const { logAction } = require('../../utils/audit');
const bcrypt = require('bcrypt');
const { dbRuleMessage } = require('../../utils/dbRuleMessage');

/**
 * UserAccountController
 * Handles user account management and admin operations.
 */

exports.getUsersForAdmin = async (req, res) => {
    try {
        const users = await userRepository.findAllStaff();
        res.json(users);
    } catch (err) {
        console.error(err);
        res.status(500).send("Server Error");
    }
};

exports.adminResetPassword = async (req, res) => {
    try {
        const { id } = req.params;
        const { newPassword } = req.body;
        if (!newPassword) return res.status(400).send("Password required");

        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await userRepository.updatePassword(id, hashedPassword);

        logAction(req, 'ADMIN_RESET_PASSWORD', `Reset password for User ID: ${id}`);
        res.json({ message: "Password reset successfully" });
    } catch (err) {
        console.error("Reset Password Error:", err);
        res.status(500).send("Server Error: " + err.message);
    }
};

exports.createUser = async (req, res) => {
    try {
        const userId = await userAccountService.createUser(req, req.body);
        logAction(req, 'ADMIN_CREATE_USER', `Created user ${req.body.username} (${req.body.role})`);
        res.status(201).json({ message: "User created", userId });
    } catch (err) {
        const ruleMsg = dbRuleMessage(err);
        if (ruleMsg) return res.status(400).send(ruleMsg);
        console.error("Create User Error:", err);
        res.status(500).send("Server Error: " + err.message);
    }
};

exports.updateUser = async (req, res) => {
    try {
        const { id } = req.params;
        await userAccountService.updateUser(id, req.body);
        logAction(req, 'ADMIN_UPDATE_USER', `Updated user ${id}`);
        res.json({ message: "User updated" });
    } catch (err) {
        const ruleMsg = dbRuleMessage(err);
        if (ruleMsg) return res.status(400).send(ruleMsg);
        console.error("Update User Error:", err);
        res.status(500).send("Server Error: " + err.message);
    }
};

exports.deleteUser = async (req, res) => {
    try {
        const { id } = req.params;
        await userAccountService.deleteUser(req, id);
        logAction(req, 'DELETE_USER', `Deleted User ID: ${id}`);
        res.json({ message: "User deleted successfully" });
    } catch (err) {
        // Regla de la base (ej.: paciente con historia de plata): mensaje claro, no error del servidor
        if (err.sqlState === '45000') return res.status(400).send(err.text || err.message);
        console.error("Delete User Error:", err);
        res.status(500).send("Server Error: " + err.message);
    }
};
