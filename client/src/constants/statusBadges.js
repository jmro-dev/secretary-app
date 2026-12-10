/**
 * Mapa único de estados -> color (variante de Badge) y texto en español.
 *
 * Variantes por significado (ver Badge.css):
 *   success = salió bien (pagado, atendido, activo)
 *   warning = falta algo / esperar (pendiente, parcial, ausente)
 *   danger  = se debe o se cayó (deuda, cancelado, rechazado)
 *   info    = dato a tener en cuenta (confirmado, bonificado)
 *   neutral = sin cargo, inactivo, anulado
 *
 * Se agrupan por dominio porque el mismo valor de la base no dice lo mismo en todos lados
 * (un pedido 'completed' está "Entregado"; un turno 'completed' está "Atendido").
 */
export const STATUS_BADGES = {
    appointment: {
        pending: { variant: 'warning', label: 'Pendiente' },
        reserved: { variant: 'neutral', label: 'Reservado' },
        confirmed: { variant: 'info', label: 'Confirmado' },
        arrived: { variant: 'success', label: 'Llegó' },
        attended: { variant: 'success', label: 'Atendido' },
        completed: { variant: 'success', label: 'Atendido' },
        absent: { variant: 'warning', label: 'Ausente' },
        rescheduled: { variant: 'warning', label: 'Reprogramado' },
        suspended: { variant: 'neutral', label: 'Suspendido' },
        cancelled: { variant: 'danger', label: 'Cancelado' },
    },
    payment: {
        paid: { variant: 'success', label: 'Pagado' },
        partial: { variant: 'warning', label: 'Parcial' },
        debt: { variant: 'danger', label: 'Debe' },
        unpaid: { variant: 'danger', label: 'Debe' },
        pending: { variant: 'warning', label: 'Pago pendiente' },
        bonified: { variant: 'info', label: 'Bonificado' },
        no_charge: { variant: 'neutral', label: 'Sin cargo' },
        void: { variant: 'neutral', label: 'Anulado' },
    },
    // Pedidos de recetas, licencias y certificados.
    request: {
        pending: { variant: 'warning', label: 'Pendiente' },
        completed: { variant: 'success', label: 'Entregado' },
        delivered: { variant: 'success', label: 'Entregado' },
        approved: { variant: 'success', label: 'Aprobado' },
        modified: { variant: 'info', label: 'Modificado' },
        rejected: { variant: 'danger', label: 'Rechazado' },
        cancelled: { variant: 'danger', label: 'Cancelado' },
    },
    // Instituciones, obras sociales y coberturas.
    entity: {
        active: { variant: 'success', label: 'Activa' },
        inactive: { variant: 'neutral', label: 'Inactiva' },
        suspended: { variant: 'neutral', label: 'Suspendida' },
    },
    role: {
        admin: { variant: 'consult', label: 'Administrador' },
        superadmin: { variant: 'consult', label: 'Administrador' },
        doctor: { variant: 'info', label: 'Médico/a' },
        secretary: { variant: 'neutral', label: 'Secretario/a' },
        patient: { variant: 'neutral', label: 'Paciente' },
    },
    method: {
        cash: { variant: 'neutral', label: 'Efectivo' },
        efectivo: { variant: 'neutral', label: 'Efectivo' },
        transfer: { variant: 'neutral', label: 'Transferencia' },
        debit: { variant: 'neutral', label: 'Débito' },
        credit: { variant: 'neutral', label: 'Crédito' },
        credit_card: { variant: 'neutral', label: 'Tarjeta de crédito' },
        card: { variant: 'neutral', label: 'Tarjeta' },
        mercadopago: { variant: 'neutral', label: 'MercadoPago' },
        on_account: { variant: 'neutral', label: 'A cuenta' },
        bonified: { variant: 'info', label: 'Bonificado' },
    },
    // Tono que devuelve utils/financeLabels#statusTone.
    tone: {
        ok: { variant: 'success', label: '' },
        warning: { variant: 'warning', label: '' },
        danger: { variant: 'danger', label: '' },
        muted: { variant: 'neutral', label: '' },
    },
};

const EMPTY_VALUES = new Set(['', 'null', 'undefined']);

/** Texto legible para un valor que no está en el mapa: nunca mostrar 'on_account' o 'NULL'. */
export const humanizeStatus = (value) => {
    if (value === null || value === undefined) return '';
    const raw = String(value).trim();
    if (EMPTY_VALUES.has(raw.toLowerCase())) return '';
    const text = raw.replace(/[_-]+/g, ' ').toLowerCase();
    return text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * Devuelve { variant, label } para un estado de un dominio.
 * Si el valor no está en el mapa queda en neutro con el texto legible; si está vacío, label = ''.
 */
export const getStatusBadge = (domain, status) => {
    const key = status === null || status === undefined ? '' : String(status).trim().toLowerCase();
    const found = STATUS_BADGES[domain]?.[key];
    if (found) return found;
    return { variant: 'neutral', label: humanizeStatus(status) };
};
