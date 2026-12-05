const statsRepository = require('../../repositories/system/statsRepository');
const doctorRepository = require('../../repositories/user/doctorRepository');

/**
 * Formatea una fecha en la zona horaria local como YYYY-MM-DD.
 * `toISOString()` convierte a UTC y en ART tras las 21:00 el día local ya es
 * el siguiente en UTC (o el anterior antes de las 03:00), desfasando los
 * bordes de los rangos del dashboard.
 */
function toLocalDateString(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

/**
 * UserStatsService
 * Business logic for dashboard statistics.
 */
class UserStatsService {
    async getStats(user, requestedDoctorId = null) {
        const { role, user_id } = user;

        const now = new Date();
        const pad = toLocalDateString;

        const todayStart = pad(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
        const todayEnd = pad(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));

        const dayOfWeek = now.getDay();
        const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        const weekStart = pad(new Date(now.getFullYear(), now.getMonth(), now.getDate() + mondayOffset));
        const weekEnd = pad(new Date(now.getFullYear(), now.getMonth(), now.getDate() + mondayOffset + 7));

        const monthStart = pad(new Date(now.getFullYear(), now.getMonth(), 1));
        const monthEnd = pad(new Date(now.getFullYear(), now.getMonth() + 1, 1));

        const yearStart = pad(new Date(now.getFullYear(), 0, 1));
        const yearEnd = pad(new Date(now.getFullYear() + 1, 0, 1));

        let doctorId = requestedDoctorId;
        if (role === 'doctor') {
            const doc = await doctorRepository.getDoctorConfigByUserId(user_id);
            if (!doc) throw new Error("Doctor profile not found");
            doctorId = doc.id;
        }

        const [today, week, month, year, total, patients, contacts] = await Promise.all([
            statsRepository.countAppointments({ doctorId, from: todayStart, to: todayEnd }),
            statsRepository.countAppointments({ doctorId, from: weekStart, to: weekEnd }),
            statsRepository.countAppointments({ doctorId, from: monthStart, to: monthEnd }),
            statsRepository.countAppointments({ doctorId, from: yearStart, to: yearEnd }),
            statsRepository.countAppointments({ doctorId }),
            statsRepository.countPatients(doctorId),
            statsRepository.countPatients(),
        ]);

        return {
            appointments_today: today,
            appointments_week: week,
            appointments_month: month,
            appointments_year: year,
            total_appointments: total,
            total_patients: patients,
            total_contacts: contacts,
        };
    }
}

module.exports = new UserStatsService();
