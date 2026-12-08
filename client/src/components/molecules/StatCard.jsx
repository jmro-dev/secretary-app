import React from 'react';
import IconBadge from './IconBadge';

/** Tono del ícono según la variante de la tarjeta. */
const ICON_TONE = { default: 'accent', accent: 'primary', dark: 'primary' };
import './StatCard.css';

/**
 * StatCard Molecule.
 * Displays a statistic with an icon, label, and value.
 */
const StatCard = ({
    icon, // Material symbol name
    label,
    value,
    variant = 'default', // 'default' | 'accent' | 'dark'
    size = 'md', // 'sm' | 'md'
    className = ''
}) => {
    const baseClass = 'stat-card';
    const variantClass = variant !== 'default' ? `${baseClass}--${variant}` : '';
    const sizeClass = size !== 'md' ? `${baseClass}--${size}` : '';

    return (
        <div className={`${baseClass} ${variantClass} ${sizeClass} ${className}`}>
            <div className={`${baseClass}__header`}>
                <IconBadge
                    icon={icon}
                    size={size === 'sm' ? 'sm' : 'md'}
                    shape="square"
                    tone={ICON_TONE[variant] || 'accent'}
                />
                <span className={`${baseClass}__label`}>{label}</span>
            </div>
            <div className={`${baseClass}__value`}>
                {value}
            </div>
        </div>
    );
};

export default StatCard;
