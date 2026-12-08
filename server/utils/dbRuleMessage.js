/**
 * Reglas de la base para médicos y horarios (migración 49): los CHECK fallan con errno 4025.
 * Devuelve un mensaje para la secretaría, o null si el error no es una regla de la base.
 */
const RULE_MESSAGES = {
    chk_doctors_appointment_duration: 'La duración del turno tiene que ser mayor a 0 minutos.',
    chk_doctors_break_duration: 'La pausa entre turnos no puede ser negativa.',
    chk_doctors_overturn_range: 'El horario de sobreturnos tiene que empezar antes de terminar.',
    chk_doctor_schedules_day: 'El día del horario no es válido.',
    chk_doctor_schedules_range: 'Cada bloque del horario tiene que terminar después de empezar.'
};

const dbRuleMessage = (err) => {
    if (!err) return null;
    if (err.sqlState === '45000') return err.text || err.sqlMessage || null;
    if (err.errno === 4025) {
        const text = String(err.sqlMessage || err.text || '');
        const name = Object.keys(RULE_MESSAGES).find(k => text.includes(k));
        return name ? RULE_MESSAGES[name] : 'El dato no cumple las reglas de la base.';
    }
    return null;
};

module.exports = { dbRuleMessage };
