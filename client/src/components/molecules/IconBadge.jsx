import React from 'react';
import Icon from '../atoms/Icon';
import './IconBadge.css';

/** Tamaño del ícono interno según el tamaño de la caja. */
const INNER_ICON_SIZE = { sm: 'xs', md: 'md', lg: 'xl', xl: 'hero' };

/**
 * IconBadge Molecule.
 * Ícono dentro de una caja tintada (círculo o cuadrado). Reemplaza los
 * contenedores de ícono hechos a mano.
 *
 *   <IconBadge icon="WARNING" tone="warning" size="md" />
 *
 * @param {string} icon - Clave semántica de ICONS.
 * @param {'sm'|'md'|'lg'|'xl'} size - Caja: 24 / 36 / 48 / 80 px.
 * @param {'inherit'|'muted'|'primary'|'accent'|'success'|'warning'|'danger'|'info'} tone
 * @param {'circle'|'square'} shape
 * @param {string} label - Si se pasa, se anuncia como imagen con ese texto;
 *   si no, es decorativo.
 */
const IconBadge = ({
    icon,
    size = 'md',
    tone = 'primary',
    shape = 'circle',
    label,
    className = ''
}) => {
    const classes = [
        'icon-badge',
        `icon-badge--${size}`,
        `icon-badge--tone-${tone}`,
        `icon-badge--${shape}`,
        className
    ].filter(Boolean).join(' ');

    const a11y = label
        ? { role: 'img', 'aria-label': label }
        : { 'aria-hidden': 'true' };

    return (
        <span className={classes} {...a11y}>
            <Icon name={icon} size={INNER_ICON_SIZE[size] || 'md'} />
        </span>
    );
};

export default IconBadge;
