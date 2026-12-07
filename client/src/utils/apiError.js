/**
 * Texto de error para mostrar al usuario después de una llamada a la API.
 *
 * El servidor responde los errores de negocio con 400 (dato inválido, p. ej. turno sin paciente),
 * 404 o 409 (conflicto, p. ej. horario ocupado) y un mensaje ya escrito para la secretaría.
 * Según el endpoint viene en `error` o en `message`. Para otros códigos (500, red caída)
 * se usa el texto genérico de la pantalla.
 */
const BUSINESS_STATUSES = [400, 404, 409];

export function getApiErrorMessage(err, fallback) {
    const res = err?.response;
    if (!res || !BUSINESS_STATUSES.includes(res.status)) return fallback;
    const data = res.data;
    if (typeof data === 'string' && data.trim()) return data;
    return data?.error || data?.message || fallback;
}
