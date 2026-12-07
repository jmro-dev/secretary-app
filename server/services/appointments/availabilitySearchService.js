const { pool } = require('../../db');

class AvailabilitySearchService {
    async callSpGetFreeSlots({ doctor_id, start_date, days_to_check = 90, include_out_of_hours = 0 }) {
        const conn = await pool.getConnection();
        try {
            const results = await conn.query(
                "CALL sp_get_free_slots(?, ?, ?, ?)",
                [doctor_id, start_date, days_to_check, include_out_of_hours]
            );
            return results[0] || [];
        } finally {
            conn.release();
        }
    }

    async getNextFreeSlot({ doctor_id, start_date, include_out_of_hours = 'false' }) {
        let dateStr;
        if (!start_date) {
            const now = new Date();
            const y = now.getFullYear();
            const m = String(now.getMonth() + 1).padStart(2, '0');
            const d = String(now.getDate()).padStart(2, '0');
            dateStr = `${y}-${m}-${d}`;
        } else if (start_date instanceof Date) {
            const y = start_date.getFullYear();
            const m = String(start_date.getMonth() + 1).padStart(2, '0');
            const d = String(start_date.getDate()).padStart(2, '0');
            dateStr = `${y}-${m}-${d}`;
        } else {
            dateStr = String(start_date).split('T')[0].split(' ')[0];
        }

        const slots = await this.callSpGetFreeSlots({
            doctor_id,
            start_date: dateStr,
            days_to_check: 90,
            include_out_of_hours: include_out_of_hours === 'true' || include_out_of_hours === true ? 1 : 0
        });

        const grouped = slots.reduce((acc, slot) => {
            const dStr = slot.date instanceof Date ? slot.date.toISOString().split('T')[0] : String(slot.date).split('T')[0];
            if (!acc[dStr]) {
                const parts = dStr.split('-');
                const localDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
                acc[dStr] = {
                    date: dStr,
                    dayName: localDate.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }),
                    slots: []
                };
            }
            acc[dStr].slots.push({
                time: slot.time,
                iso: slot.iso,
                is_break: slot.is_break === 1,
                is_out_of_hours: slot.is_out_of_hours === 1
            });
            return acc;
        }, {});

        const results = Object.values(grouped);
        const nextStartDate = results.length > 0 ? results[results.length - 1].date : null;

        return { results, nextStartDate };
    }

    async getFreeSlotsBatch(doctorId, startDate, includeOutOfHours) {
        if (doctorId && typeof doctorId === 'object') {
            return this.getNextFreeSlot(doctorId);
        }
        return this.getNextFreeSlot({
            doctor_id: doctorId,
            start_date: startDate,
            include_out_of_hours: includeOutOfHours === true || includeOutOfHours === 'true' ? 'true' : 'false'
        });
    }
}

module.exports = new AvailabilitySearchService();
