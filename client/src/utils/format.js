/*
 * Único lugar donde se formatean números y plata. Siempre es-AR, sin importar
 * el idioma del navegador ni del sistema. El lint (local/money-format) prohíbe
 * toLocaleString()/Intl.NumberFormat en el resto del código.
 */
const LOCALE = 'es-AR';

const toNumber = (value) => {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
};

const moneyFormatter = (decimals) => new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
});
const MONEY_INT = moneyFormatter(0);
const MONEY_CENTS = moneyFormatter(2);
const NUMBER_INT = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });

/**
 * Monto en pesos: "$ 12.500" o, si tiene centavos, "$ 12.500,50". Negativos "-$ 1.000".
 * Acepta número o texto numérico; vacío o inválido muestra "$ 0".
 *
 * @param {number|string|null|undefined} value
 * @param {{ cents?: boolean }} [options] - cents: siempre con 2 decimales (comprobantes fiscales).
 * @returns {string}
 */
export const formatMoney = (value, { cents = false } = {}) => {
    const num = toNumber(value);
    return (cents || !Number.isInteger(num) ? MONEY_CENTS : MONEY_INT).format(num);
};

/**
 * Número entero con separador de miles ("12.500"), para inputs de monto.
 *
 * @param {number|string} value
 * @returns {string}
 */
export const formatNumber = (value) => NUMBER_INT.format(toNumber(value));

/**
 * Formats a Date object or ISO string to Argentina locale format (DD/MM/YYYY).
 * 
 * @param {Date|string} date - The date to format.
 * @param {boolean} includeTime - Whether to include hours and minutes.
 * @returns {string} - Formatted date string.
 */
export const formatDate = (date, includeTime = false) => {
    if (!date) return 'N/A';
    const d = new Date(date);
    if (isNaN(d.getTime())) return 'N/A';

    const options = {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    };

    if (includeTime) {
        options.hour = '2-digit';
        options.minute = '2-digit';
    }

    return d.toLocaleDateString('es-AR', options);
};
