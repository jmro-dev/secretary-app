// Textos de Finanzas. Los números y estados vienen calculados de la base (migraciones 46 y 47);
// acá solo se les pone nombre en español.

export const money = (v) => `$${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(Number(v) || 0)}`;

export const CHANNEL_LABELS = {
    cash: 'Efectivo',
    transfer: 'Transferencia',
    debit: 'Débito',
    credit: 'Crédito',
    mercadopago: 'MercadoPago'
};

export const CHANNEL_OPTIONS = Object.entries(CHANNEL_LABELS).map(([value, label]) => ({ value, label }));

// Medio de pago de una fila: los que no son plata ("a cuenta", bonificado) con su nombre propio.
export const methodLabel = (row) => {
    if (row.method === 'on_account') return 'A cuenta';
    if (row.method === 'bonified') return 'Bonificado';
    return CHANNEL_LABELS[row.channel] || row.method || '-';
};

export const KIND_LABELS = { income: 'Ingreso', expense: 'Gasto', delivery: 'Entrega', other: 'Otro' };

// Estado de una fila. Un pendiente se nombra según si se debe de verdad (fn_debt_state).
export const statusLabel = (row) => {
    if (row.status === 'paid') return row.kind === 'delivery' ? 'Entregado' : 'Cobrado';
    if (row.status === 'void') return 'Anulado';
    if (row.status === 'pending') {
        switch (row.debt_state) {
            case 'owed': return 'Debe';
            case 'scheduled': return 'Turno por venir';
            case 'not_applicable': return 'No corresponde';
            case 'unlinked': return 'Pendiente sin turno';
            default: return 'Pendiente';
        }
    }
    return row.status || '-';
};

export const statusTone = (row) => {
    if (row.status === 'paid') return 'ok';
    if (row.status === 'void') return 'muted';
    if (row.status === 'pending') return row.debt_state === 'owed' ? 'danger' : 'warning';
    return 'muted';
};

// Descripciones viejas guardadas en inglés.
const OLD_TEXTS = [
    ['Consultation (Booking)', 'Consulta (reserva)'],
    ['Consultation (Patient Share)', 'Consulta (parte del paciente)'],
    ['Consultation (Institution Share)', 'Consulta (parte de la institución)'],
    ['Payment for appointment on', 'Pago del turno del'],
    ['Cash Box Delivery to Dr.', 'Entrega de caja a'],
    ['Request: license for', 'Solicitud: licencia para'],
    ['Request: prescription for', 'Solicitud: receta para'],
    ['- Paid Part by Inst', '- pago parcial (institución)'],
    ['- Paid by Inst', '- pagado (institución)'],
    ['- Paid Part', '- pago parcial'],
    ['- Paid', '- pagado'],
    ['Advance Payment / Credit', 'Pago adelantado / saldo a favor'],
    ['DEBT:', 'Deuda:'],
    ['Virtual Institution Share:', 'Virtual (institución):'],
    ['Presencial Institution Share:', 'Presencial (institución):'],
    ['Virtual Share:', 'Virtual:'],
    ['Presencial Share:', 'Presencial:']
];

export const describe = (text) => {
    if (!text) return '';
    return OLD_TEXTS.reduce((acc, [from, to]) => acc.split(from).join(to), String(text));
};

// '2026-12-07 09:30:00' (hora local guardada en la base) -> '07/12/2026' y '09:30'
export const splitDateTime = (value) => {
    if (!value) return { date: '-', time: '' };
    const [d, t = ''] = String(value).split(' ');
    const [y, m, dd] = d.split('-');
    return { date: `${dd}/${m}/${y}`, time: t.slice(0, 5) };
};

export const formatDay = (value) => splitDateTime(value).date;

export const DEBT_ORIGIN_LABELS = {
    appointment_patient: 'Pacientes (turnos)',
    appointment_institution: 'Instituciones (turnos)',
    request: 'Solicitudes',
    rental: 'Alquileres',
    institution: 'Instituciones',
    unlinked: 'Sin vínculo'
};
