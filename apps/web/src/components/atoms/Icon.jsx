import React from 'react';
import { ICONS, ICON_SIZES, ICON_TONES } from '@/constants/icons';
import styles from './Icon.module.css';

/**
 * Icon Atom component (Material Symbols Outlined).
 *
 * Receta única:
 *   <Icon name="CLOSE" size="md" tone="muted" />
 *
 * @param {string} name - Clave semántica de ICONS (p. ej. 'CLOSE'). Un glifo crudo
 *   ('close') todavía funciona, pero el lint lo marca: hay que pasarlo a ICONS.
 * @param {'xs'|'sm'|'md'|'lg'|'xl'|'hero'|'inherit'} size - Escala de tokens
 *   `--icon-size-*`. `inherit` (por defecto) toma el tamaño del texto.
 *   Legado: un largo CSS ('1.1rem') sigue andando hasta migrar.
 * @param {'inherit'|'muted'|'primary'|'accent'|'success'|'warning'|'danger'|'info'} tone
 *   Color semántico. `inherit` (por defecto) toma el color del texto.
 * @param {string} color - Legado: color CSS libre. Usar `tone`.
 * @param {function} onIconClick - Legado: usar el componente IconButton.
 */
export const Icon = ({
    name,
    className = '',
    size = 'inherit',
    tone = 'inherit',
    color,
    onIconClick
}) => {
    // Determine the symbol name: use ICONS mapping if available, otherwise use name as is
    const symbol = ICONS[name] || name;

    const isScaleSize = ICON_SIZES.includes(size);
    const isTone = tone !== 'inherit' && ICON_TONES.includes(tone);

    const style = {};
    if (!isScaleSize && size !== 'inherit') style.fontSize = size;
    if (color) style.color = color;

    const combinedClasses = [
        'material-symbols-outlined',
        styles.Icon__root,
        isScaleSize ? styles[`Icon__root--${size}`] : '',
        isTone ? styles[`Icon__root--${tone}`] : '',
        onIconClick ? styles.Icon__clickable : '',
        className
    ].filter(Boolean).join(' ');

    const handleKeyDown = (e) => {
        if (onIconClick && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onIconClick(e);
        }
    };

    if (onIconClick) {
        return (
            <button
                type="button"
                className={`${combinedClasses} ${styles.Icon__button}`}
                style={style}
                onClick={onIconClick}
                onKeyDown={handleKeyDown}
                aria-label={typeof name === 'string' ? name.toLowerCase().replace(/_/g, ' ') : undefined}
            >
                {symbol}
            </button>
        );
    }

    return (
        <span
            className={combinedClasses}
            style={style}
            role="presentation"
            aria-hidden="true"
        >
            {symbol}
        </span>
    );
};
