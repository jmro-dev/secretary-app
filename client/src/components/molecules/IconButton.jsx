import React from 'react';
import Icon from '../atoms/Icon';
import './IconButton.css';

/** Tamaño del ícono interno según el tamaño del botón. */
const INNER_ICON_SIZE = { sm: 'sm', md: 'md', lg: 'xl' };

/**
 * IconButton Molecule.
 * Botón que solo muestra un ícono. Reemplaza `<Icon onIconClick>`.
 *
 *   <IconButton icon="CLOSE" label={t('close')} onClick={handleClose} />
 *
 * @param {string} icon - Clave semántica de ICONS.
 * @param {string} label - Obligatorio: texto accesible (y tooltip si no hay `title`).
 * @param {'sm'|'md'|'lg'} size - Caja: 24 / 36 / 48 px.
 * @param {'inherit'|'muted'|'primary'|'accent'|'success'|'warning'|'danger'|'info'} tone
 * @param {'ghost'|'soft'} variant - `ghost`: sin fondo hasta el hover;
 *   `soft`: fondo tintado siempre.
 */
const IconButton = ({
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
        'icon-button',
        `icon-button--${size}`,
        `icon-button--tone-${tone}`,
        `icon-button--${variant}`,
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

export default IconButton;
