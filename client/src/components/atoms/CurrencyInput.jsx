import React, { useState } from 'react';
import { formatNumber } from '../../utils/format';

/**
 * CurrencyInput Atom follows Atomic Design & BEM.
 * Reuses the 'input' base class from design-system.
 */
const formatValue = (val) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return '';
    const [int, dec] = num.toFixed(2).split('.');
    return formatNumber(Number(int)) + (dec !== '00' ? `,${dec}` : '');
};

// Deja solo dígitos y una coma con hasta 2 decimales, y pone los puntos de miles.
const cleanTyped = (raw) => {
    const [intRaw, ...rest] = String(raw).replace(/[^\d,]/g, '').split(',');
    const hasComma = rest.length > 0;
    const dec = rest.join('').slice(0, 2);
    const intDigits = intRaw.replace(/^0+(?=\d)/, '');
    if (intDigits === '' && !hasComma) return '';
    const intText = formatNumber(Number(intDigits || '0'));
    return hasComma ? `${intText},${dec}` : intText;
};

const parseDisplay = (text) => {
    if (!text) return null;
    const [int, dec = ''] = text.replace(/\./g, '').split(',');
    return Number(`${int || '0'}.${dec || '0'}`);
};

const CurrencyInput = ({
    value,
    onChange,
    placeholder,
    className = '',
    required,
    size = 'md',
    variant = 'default',
    ...props
}) => {
    const [displayValue, setDisplayValue] = useState(() =>
        (value === undefined || value === null || value === '') ? '' : formatValue(value));

    const baseClass = 'input';
    const variantClass = variant !== 'default' ? `${baseClass}--${variant}` : '';
    const sizeClass = size !== 'md' ? `${baseClass}--${size}` : '';

    const combinedClassName = `${baseClass} ${variantClass} ${sizeClass} ${className}`.trim();

    // Pesos argentinos: el punto separa miles y la coma los centavos (hasta 2).
    // Antes la coma se borraba: escribir "1500,50" quedaba en 150.050.
    // Cuando el valor cambia desde afuera se reescribe el texto, salvo que sea el mismo número
    // que ya está escrito (así no se borra una coma recién tipeada, ej.: "1.500,").
    const [prevValue, setPrevValue] = useState(value);
    if (value !== prevValue) {
        setPrevValue(value);
        const empty = value === undefined || value === null || value === '';
        if (empty) {
            if (displayValue !== '') setDisplayValue('');
        } else if (parseDisplay(displayValue) !== Number(value)) {
            setDisplayValue(formatValue(value));
        }
    }

    const handleChange = (e) => {
        const text = cleanTyped(e.target.value);
        if (text === '') {
            setDisplayValue('');
            onChange({ target: { value: '' } });
            return;
        }
        setDisplayValue(text);
        onChange({ target: { value: parseDisplay(text) } });
    };

    return (
        <input
            {...props}
            type="text"
            inputMode="decimal"
            className={combinedClassName}
            placeholder={placeholder}
            required={required}
            value={displayValue}
            onChange={handleChange}
        />
    );
};

export default CurrencyInput;
