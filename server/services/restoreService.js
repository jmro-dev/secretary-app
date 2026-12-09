const { pool } = require('../db');
const { logAction } = require('../utils/audit');
const bcrypt = require('bcrypt');
const crypto = require('crypto');

/**
 * RestoreService
 * Restaura lo que está en la papelera (recycle_bin), en una sola transacción: o vuelve todo o nada.
 * Las copias pueden ser viejas: cada fila se inserta solo con las columnas que la tabla tiene hoy.
 */
class RestoreService {
    async restoreItem(req, id) {
        const conn = await pool.getConnection();
        try {
            const rows = await conn.query("SELECT * FROM recycle_bin WHERE id = ?", [id]);
            if (rows.length === 0) throw new Error("No está en la papelera.");

            const item = rows[0];
            const data = JSON.parse(item.data);
            const { entity_type } = item;
            this._columns = new Map();

            await conn.beginTransaction();

            switch (entity_type) {
                case 'patient':
                    await this._restorePatient(conn, data);
                    break;
                case 'doctor':
                    await this._restoreDoctor(conn, data);
                    break;
                case 'secretary':
                    await this._restoreSecretary(conn, data);
                    break;
                case 'medical_request':
                    await this._restoreMedicalRequest(conn, data);
                    break;
                default:
                    throw new Error(`No se puede restaurar un elemento de tipo ${entity_type}.`);
            }

            await conn.query("DELETE FROM recycle_bin WHERE id = ?", [id]);
            await conn.commit();
            logAction(req, 'RESTORE_ITEM', `Restored ${entity_type} ${item.entity_name}`);
            return { message: "Item restored successfully" };

        } catch (err) {
            await conn.rollback();
            throw err;
        } finally {
            conn.release();
        }
    }

    // --- helpers ---

    async _tableColumns(conn, table) {
        if (!this._columns.has(table)) {
            const cols = await conn.query(
                "SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND EXTRA NOT LIKE '%GENERATED%'",
                [table]);
            this._columns.set(table, new Set(cols.map(r => r.c)));
        }
        return this._columns.get(table);
    }

    // Inserta una fila de la copia con las columnas que existen hoy; overrides pisa valores.
    async _insertRow(conn, table, row, overrides = {}) {
        const cols = await this._tableColumns(conn, table);
        const data = { ...row, ...overrides };
        const keys = Object.keys(data).filter(k => cols.has(k));
        if (keys.length === 0) return null;
        const res = await conn.query(
            `INSERT INTO \`${table}\` (${keys.map(k => `\`${k}\``).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
            keys.map(k => this._value(data[k])));
        return res.insertId;
    }

    // Las fechas de la copia vienen como texto ISO en UTC (JSON.stringify de un Date): se vuelven a
    // Date para que el driver las guarde en la hora local, igual que cuando se leyeron.
    _value(v) {
        if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v)) {
            return new Date(v);
        }
        // Columnas SET (ej.: services de la cobertura) llegan como lista
        if (Array.isArray(v)) return v.join(',');
        if (v !== null && typeof v === 'object') return JSON.stringify(v);
        return v;
    }

    async _exists(conn, table, id) {
        const rows = await conn.query(`SELECT 1 FROM \`${table}\` WHERE id = ?`, [id]);
        return rows.length > 0;
    }

    // Usuario nuevo con clave al azar (nadie la conoce: se entra con los accesos de siempre o se la
    // resetea desde Usuarios). Si el nombre ya está tomado, se le agrega un sufijo.
    async _createUser(conn, username, role) {
        let name = String(username || `restaurado_${role}_${Date.now()}`);
        const taken = await conn.query("SELECT 1 FROM users WHERE username = ?", [name]);
        if (taken.length > 0) name = `${name}_restaurado_${Date.now()}`;
        const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
        const res = await conn.query("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)", [name, hash, role]);
        return res.insertId;
    }

    // --- tipos ---

    async _restorePatient(conn, data) {
        const { profile, appointments, files, medical_requests, assigned_doctors, coverages, phones, medications } = data;
        if (await this._exists(conn, 'patients', profile.id)) {
            throw new Error(`El paciente ${profile.full_name} ya existe (id ${profile.id}): no hay nada que restaurar.`);
        }

        const username = data.user?.username || profile.email || profile.dni;
        const newUserId = await this._createUser(conn, username, 'patient');
        await this._insertRow(conn, 'patients', profile, { user_id: newUserId });

        for (const pd of assigned_doctors || []) {
            if (await this._exists(conn, 'doctors', pd.doctor_id)) {
                await conn.query("INSERT IGNORE INTO patient_doctors (patient_id, doctor_id) VALUES (?, ?)", [profile.id, pd.doctor_id]);
            }
        }
        for (const ph of phones || []) {
            await this._insertRow(conn, 'phone_numbers', ph);
        }
        for (const f of files || []) {
            const uploader = (await this._exists(conn, 'users', f.uploaded_by)) ? f.uploaded_by : newUserId;
            await this._insertRow(conn, 'patient_files', f, { patient_id: profile.id, uploaded_by: uploader });
        }
        for (const m of medications || []) {
            const addedBy = m.added_by && (await this._exists(conn, 'users', m.added_by)) ? m.added_by : null;
            await this._insertRow(conn, 'patient_medications', m, { patient_id: profile.id, added_by: addedBy });
        }
        for (const c of coverages || []) {
            const createdBy = c.created_by && (await this._exists(conn, 'users', c.created_by)) ? c.created_by : null;
            await this._insertRow(conn, 'patient_coverages', c, { patient_id: profile.id, created_by: createdBy });
        }
        for (const app of appointments || []) {
            if (!(await this._exists(conn, 'doctors', app.doctor_id))) continue;
            await this._insertRow(conn, 'appointments', app, { patient_id: profile.id });
        }
        for (const r of medical_requests || []) {
            if (r.doctor_id && !(await this._exists(conn, 'doctors', r.doctor_id))) continue;
            const secretary = r.secretary_id && (await this._exists(conn, 'users', r.secretary_id)) ? r.secretary_id : null;
            await this._insertRow(conn, 'medical_requests', r, { patient_id: profile.id, secretary_id: secretary });
        }
    }

    async _restoreDoctor(conn, data) {
        const { profile } = data;
        if (await this._exists(conn, 'doctors', profile.id)) throw new Error(`El médico ${profile.full_name} ya existe.`);
        const userId = await this._createUser(conn, String(profile.full_name || '').replace(/\s+/g, '.').toLowerCase(), 'doctor');
        await this._insertRow(conn, 'doctors', profile, { user_id: userId });
    }

    async _restoreSecretary(conn, data) {
        const { profile } = data;
        if (await this._exists(conn, 'secretaries', profile.id)) throw new Error(`${profile.full_name} ya existe.`);
        const userId = await this._createUser(conn, String(profile.full_name || '').replace(/\s+/g, '.').toLowerCase(), 'secretary');
        await this._insertRow(conn, 'secretaries', profile, { user_id: userId });
    }

    async _restoreMedicalRequest(conn, reqData) {
        if (!(await this._exists(conn, 'patients', reqData.patient_id))) {
            throw new Error(`El paciente ${reqData.patient_id} ya no existe: restaurá primero al paciente.`);
        }
        if (reqData.doctor_id && !(await this._exists(conn, 'doctors', reqData.doctor_id))) {
            throw new Error(`El médico ${reqData.doctor_id} ya no existe.`);
        }
        if (await this._exists(conn, 'medical_requests', reqData.id)) throw new Error('El pedido ya existe.');
        const secretary = reqData.secretary_id && (await this._exists(conn, 'users', reqData.secretary_id)) ? reqData.secretary_id : null;
        await this._insertRow(conn, 'medical_requests', reqData, { secretary_id: secretary });

        if (reqData.payment_status === 'debt' && reqData.debt_amount > 0) {
            const pUser = await conn.query("SELECT user_id FROM patients WHERE id = ?", [reqData.patient_id]);
            if (pUser.length > 0) {
                await conn.query(
                    "INSERT INTO transactions (type, amount, description, related_user_id, doctor_id, method, status, transaction_date, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), ?)",
                    ['income_patient', reqData.debt_amount, `Restored Request: ${reqData.type}`, pUser[0].user_id, reqData.doctor_id, 'credit', 'pending', reqData.id]
                );
            }
        }
    }
}

module.exports = new RestoreService();
