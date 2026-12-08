import React from 'react';
import { ICONS, ICON_SIZES, ICON_TONES } from '../../constants/icons';
import './Icon.css';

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
 *   Legado: un largo CSS ('1.1rem') sigue andando.
 * @param {'inherit'|'muted'|'primary'|'accent'|'success'|'warning'|'danger'|'info'} tone
 *   Color semántico. `inherit` (por defecto) toma el color del texto.
 * @param {string} color - Legado: color CSS libre. Usar `tone`.
 * @param {function} onIconClick - Legado: usar IconButton.
 */
const Icon = ({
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
    if (onIconClick) style.cursor = 'pointer';

    const classes = [
        'material-symbols-outlined',
        'icon',
        isScaleSize ? `icon--${size}` : '',
        isTone ? `icon--tone-${tone}` : '',
        className
    ].filter(Boolean).join(' ');

    return (
        <span
            className={classes}
            style={style}
            onClick={onIconClick}
            aria-hidden={onIconClick ? undefined : 'true'}
        >
            {symbol}
        </span>
    );
};

export default Icon;
