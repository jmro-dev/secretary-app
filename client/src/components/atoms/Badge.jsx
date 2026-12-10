import React from 'react';
import { getStatusBadge } from '../../constants/statusBadges';
import './Badge.css';

// Variantes por significado (Badge.css): success, warning, danger, info, neutral.
// Categorías (no son estados): consult, sky, indigo, accent. Contadores: count.
// Los nombres viejos que todavía se pasan desde las pantallas se traducen acá.
const VARIANT_ALIAS = {
    default: 'neutral', gray: 'neutral', secondary: 'neutral', muted: 'neutral',
    green: 'success', ok: 'success',
    red: 'danger', error: 'danger',
    yellow: 'warning',
    blue: 'info',
};

const resolveVariant = (variant) => {
    const raw = String(variant || 'neutral').replace('status-', '').replace('chip-', '');
    return VARIANT_ALIAS[raw] || raw;
};

/** Número de un contador: nunca negativo ni más de 99. Devuelve null si no hay que mostrarlo. */
const formatCount = (count) => {
    const n = Number(count);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n > 99 ? '99+' : String(Math.floor(n));
};

/**
 * Badge Atom Component.
 * Etiqueta de estado, categoría o contador. Es el único badge de la app.
 *
 * Tres modos:
 *   - Estado:   <Badge domain="payment" status={row.payment_status} />
 *               color y texto salen de constants/statusBadges.js; children se agrega después del texto
 *               (por ejemplo, el monto que se debe).
 *   - Libre:    <Badge variant="info">Texto</Badge>
 *   - Contador: <Badge count={n} /> (círculo flotante, con position) o <Badge variant="count">{n}</Badge> en línea.
 *               Con 0, negativo o vacío no se muestra.
 *
 * @param {string} variant - success, warning, danger, info, neutral, consult, sky, indigo, accent, count
 * @param {string} domain - appointment, payment, request, entity, role, method, tone
 * @param {string} status - Valor de la base para ese dominio
 * @param {string} size - 'md' (por defecto) o 'sm'
 * @param {boolean} dot - Punto de color antes del texto
 */
const Badge = ({
    children,
    variant,
    domain = null,
    status,
    size = 'md',
    className = '',
    onClick = null,
    title = '',
    count = null,
    position = 'top-right',
    dot = false
}) => {
    // Contador flotante
    if (count !== null && count !== undefined) {
        const text = formatCount(count);
        if (!text) return null;
        return (
            <span
                className={`badge badge--notification badge--${position} ${className}`}
                title={title || undefined}
            >
                {text}
            </span>
        );
    }

    let resolved = resolveVariant(variant);
    let content = children;

    if (domain) {
        const info = getStatusBadge(domain, status);
        if (!variant) resolved = resolveVariant(info.variant);
        const hasExtra = children !== null && children !== undefined && children !== false && children !== '';
        if (!info.label && !hasExtra) return <span className="badge-empty">-</span>;
        content = hasExtra ? <>{info.label}{info.label ? ' ' : ''}{children}</> : info.label;
    } else if (resolved === 'count') {
        const text = formatCount(children);
        if (!text) return null;
        content = text;
    }

    const classes = [
        'badge',
        `badge--${resolved}`,
        size === 'sm' ? 'badge--sm' : '',
        onClick ? 'badge--interactive' : '',
        className
    ].filter(Boolean).join(' ');

    return (
        <span
            className={classes}
            onClick={onClick || undefined}
            title={title || undefined}
        >
            {dot && <span className="badge__dot" aria-hidden="true" />}
            {content}
        </span>
    );
};

export default Badge;
