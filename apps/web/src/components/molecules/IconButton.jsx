import React from 'react';
import { Icon } from '@/components/atoms/Icon';
import styles from './IconButton.module.css';

/** Tamaño del ícono interno según el tamaño del botón. */
const INNER_ICON_SIZE = { sm: 'sm', md: 'md', lg: 'xl' };

/**
 * IconButton Molecule.
 * Botón que solo muestra un ícono. Reemplaza `<Icon onIconClick>` y los
 * botones redondos hechos a mano (`__actionIcon`, `__closeBtn`…).
 *
 *   <IconButton icon="CLOSE" label={t('close')} onClick={handleCloseModal} />
 *
 * @param {string} icon - Clave semántica de ICONS.
 * @param {string} label - Obligatorio: texto accesible (y tooltip si no hay `title`).
 * @param {'sm'|'md'|'lg'} size - Caja: 24 / 36 / 48 px.
 * @param {'inherit'|'muted'|'primary'|'accent'|'success'|'warning'|'danger'|'info'} tone
 * @param {'ghost'|'soft'} variant - `ghost`: sin fondo hasta el hover;
 *   `soft`: fondo tintado siempre.
 */
export const IconButton = ({
    icon,
    label,
    onClick,
    size = 'md',
    tone = 'muted',
    variant = 'ghost',
    disabled = false,
    title,
    type = 'button',
    className = '',
    ...rest
}) => {
    const classes = [
        styles.IconButton__root,
        styles[`IconButton__root--${size}`],
        styles[`IconButton__root--${tone}`],
        styles[`IconButton__root--${variant}`],
        className
    ].filter(Boolean).join(' ');

    return (
        <button
            type={type}
            className={classes}
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={title ?? label}
            {...rest}
        >
            <Icon name={icon} size={INNER_ICON_SIZE[size] || 'md'} />
        </button>
    );
};
