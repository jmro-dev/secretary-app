import React from 'react';
import './Badge.css';

// Nombres de variante que se usan en las pantallas (estados de turnos, pagos, solicitudes,
// auditoría) -> los colores que define Badge.css. Un solo lugar para los colores de estados.
const VARIANT_ALIAS = {
    gray: 'default', secondary: 'default', suspended: 'default', reserved: 'default', no_charge: 'default',
    red: 'danger', rejected: 'danger', cancelled: 'danger', debt: 'danger', unpaid: 'danger',
    yellow: 'warning', pending: 'warning', rescheduled: 'warning', absent: 'warning', partial: 'warning',
    success: 'green', confirmed: 'green', completed: 'green', arrived: 'green', paid: 'green', active: 'green',
    inactive: 'default', virtual: 'sky',
};

/**
 * Badge Atom Component.
 * Etiqueta o contador.
 *
 * @param {React.ReactNode} children - Contenido
 * @param {string} variant - default, blue, green, danger, warning, consult, accent, sky, indigo, count,
 *                           o un estado (confirmed, cancelled, paid, pending…; ver VARIANT_ALIAS)
 * @param {string} size - 'md' (por defecto) o 'sm'
 * @param {string} className - Clases adicionales
 * @param {function} onClick - Opcional
 * @param {string} title - Tooltip opcional
 * @param {number} count - Modo notificación: número a mostrar
 * @param {string} position - Modo notificación: 'top-right', 'top-left', 'bottom-right', 'bottom-left'
 */
const Badge = ({
    children,
    variant = 'default',
    size = 'md',
    className = '',
    onClick = null,
    title = '',
    count = null,
    position = 'top-right'
}) => {
    // Notification mode: when count is provided
    if (count !== null && count !== undefined) {
        if (count <= 0) return null;

        return (
            <span
                className={`badge badge--notification badge--${position} ${className}`}
                title={title}
            >
                {count > 99 ? '99+' : count}
            </span>
        );
    }

    const baseClass = 'badge';
    const raw = String(variant || 'default').replace('status-', '').replace('chip-', '');
    const variantClass = `${baseClass}--${VARIANT_ALIAS[raw] || raw}`;
    const sizeClass = size === 'sm' ? `${baseClass}--sm` : '';
    const interactiveClass = onClick ? `${baseClass}--interactive` : '';

    return (
        <span
            className={`${baseClass} ${variantClass} ${sizeClass} ${interactiveClass} ${className}`}
            onClick={onClick}
            title={title}
        >
            {children}
        </span>
    );
};

export default Badge;
