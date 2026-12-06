/**
 * Opciones CORS con lista blanca de orígenes.
 *
 * Antes: `app.use(cors())` reflejaba cualquier Origin (comodín), permitiendo
 * que cualquier sitio haga requests autenticados con cookies/headers si el
 * usuario tenía sesión.
 *
 * Clientes reales de la API:
 * - apps/web: se sirve desde el mismo origen (SPA + HashRouter) o dev en :5173.
 * - apps/mobile (Expo): corre en el dispositivo; en desarrollo Expo Go accede
 *   directo a http://<LAN>:5000 (no hay Origin estándar) y en producción
 *   https://secretaria.cimasalud.duckdns.org.
 *
 * La lista se toma de ALLOWED_ORIGINS (separada por comas). Si no está
 * definida, en desarrollo se permite todo (comportamiento previo) y en
 * producción solo same-origin + los orígenes de los clientes conocidos.
 */

const DEFAULT_DEV_ORIGINS = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:19000', // Expo Go dev server
    'http://localhost:19006',
];

const KNOWN_PROD_ORIGINS = [
    'https://secretaria.cimasalud.duckdns.org',
    'https://cimasalud.duckdns.org',
    'capacitor://localhost', // builds nativos de la app móvil (iOS/Android)
];

function parseOrigins(raw) {
    if (!raw) return null;
    return raw.split(',').map((o) => o.trim()).filter(Boolean);
}

function buildCorsOptions(env = process.env.NODE_ENV) {
    const allowed = parseOrigins(process.env.ALLOWED_ORIGINS)
        || (env === 'production' ? KNOWN_PROD_ORIGINS : DEFAULT_DEV_ORIGINS);

    return {
        origin(origin, callback) {
            // Same-origin y herramientas sin Origin (curl, healthchecks,
            // Expo Go nativo) no envían header Origin: permitir.
            if (!origin) return callback(null, true);
            if (allowed.includes(origin)) return callback(null, true);
            return callback(null, false); // no bloquear la request, solo sin headers CORS
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: [
            'Content-Type', 'Authorization', 'x-doctor-id', 'Bypass-Tunnel-Reminder',
        ],
        maxAge: 86400,
    };
}

module.exports = { buildCorsOptions, DEFAULT_DEV_ORIGINS, KNOWN_PROD_ORIGINS, parseOrigins };
