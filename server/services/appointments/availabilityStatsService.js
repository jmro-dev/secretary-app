const { pool } = require('../../db');

/**
 * AvailabilityStatsService
 * Contador del calendario mensual (horarios libres y turnos por día). Lo calcula la base con
 * sp_calendar_stats (migración 50): la grilla sale de la configuración del médico y un horario está
 * ocupado si un turno activo empieza dentro de él, así los turnos encajados no restan libres de más.
 */
class AvailabilityStatsService {
    async getCalendarStats(year, month, doctor_id) {
        const y = parseInt(year, 10);
        const m = parseInt(month, 10);
        const doctorId = parseInt(doctor_id, 10);
        if (!y || !m || m < 1 || m > 12 || !doctorId) return {};

        const conn = await pool.getConnection();
        try {
            const results = await conn.query('CALL sp_calendar_stats(?, ?, ?)', [doctorId, y, m]);
            const rows = results[0] || [];
            const stats = {};
            for (const r of rows) {
                stats[r.date] = {
                    freeIn: Number(r.free_in),
                    freeOut: Number(r.free_out),
                    totalIn: Number(r.total_in),
                    totalOut: Number(r.total_out),
                    bookedIn: Number(r.booked_in),
                    bookedOut: Number(r.booked_out),
                    isHoliday: Number(r.is_holiday) === 1
                };
            }
            return stats;
        } finally {
            conn.release();
        }
    }
}

module.exports = new AvailabilityStatsService();
