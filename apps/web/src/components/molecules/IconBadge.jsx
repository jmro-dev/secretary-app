import React from 'react';
import { Icon } from '@/components/atoms/Icon';
import styles from './IconBadge.module.css';

/** Tamaño del ícono interno según el tamaño de la caja. */
const INNER_ICON_SIZE = { sm: 'xs', md: 'md', lg: 'xl', xl: 'hero' };

/**
 * IconBadge Molecule.
 * Ícono dentro de una caja tintada (círculo o cuadrado). Reemplaza los
 * contenedores hechos a mano (`__statIcon`, `__iconWrapper`, `__pairingIcon`…).
 *
 *   <IconBadge icon="WARNING" tone="warning" size="md" />
 *
 * @param {string} icon - Clave semántica de ICONS.
 * @param {'sm'|'md'|'lg'|'xl'} size - Caja: 24 / 36 / 48 / 80 px.
 * @param {'inherit'|'muted'|'primary'|'accent'|'success'|'warning'|'danger'|'info'} tone
 * @param {'circle'|'square'} shape
 * @param {string} label - Si se pasa, el badge se anuncia como imagen con ese texto;
 *   si no, es decorativo.
 */
export const IconBadge = ({
    icon,
    size = 'md',
    tone = 'primary',
    shape = 'circle',
    label,
    className = ''
}) => {
    const classes = [
        styles.IconBadge__root,
        styles[`IconBadge__root--${size}`],
        styles[`IconBadge__root--${tone}`],
        styles[`IconBadge__root--${shape}`],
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
