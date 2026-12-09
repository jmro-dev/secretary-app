const { pool } = require('../db');

/**
 * Saves a copy of an entity before it's deleted or significantly modified.
 * @param {Object} req - Express request
 * @param {string} entityType - Type of entity (e.g. 'patient', 'appointment')
 * @param {number|string} entityId - ID of the entity
 * @param {string} entityName - Friendly name of the entity
 * @param {Object} data - The full data object to save
 */
exports.saveToRecycleBin = async (req, entityType, entityId, entityName, data, conn) => {
    const userId = req.user ? req.user.user_id : null;
    const username = req.user ? req.user.username : 'System';

    // Expiration: 30 days from now
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);
    const expiresAtStr = expiresAt.toISOString().slice(0, 19).replace('T', ' ');

    const query = `
        INSERT INTO recycle_bin (entity_type, entity_id, entity_name, data, deleted_by_id, deleted_by_name, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `;
    const params = [entityType, entityId, entityName, JSON.stringify(data), userId, username, expiresAtStr];

    // Con conexión: va en la misma transacción que el borrado (si el borrado falla, no queda copia
    // en la papelera de algo que sigue existiendo) y un error corta el borrado.
    if (conn) {
        await conn.query(query, params);
        return;
    }
    try {
        await pool.query(query, params);
    } catch (err) {
        console.error("[RecycleBin Error]", err);
    }
};

/**
 * Cleans up expired items from the recycle bin.
 */
exports.cleanupRecycleBin = async () => {
    try {
        await pool.query("DELETE FROM recycle_bin WHERE expires_at < NOW()");
    } catch (err) {
        console.error("[RecycleBin Cleanup Error]", err);
    }
};
