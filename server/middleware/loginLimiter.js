// Límite de intentos fallidos de login, en memoria (un solo proceso; se reinicia con el servidor).
// Cuenta por IP + usuario y por IP sola: frena a quien prueba contraseñas de una cuenta y a quien
// prueba muchas cuentas. La IP es la real gracias a 'trust proxy' (app.js).
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_USER = 8;   // fallos de una IP contra un mismo usuario en la ventana
const MAX_PER_IP = 30;    // fallos de una IP contra cualquier usuario en la ventana

const failures = new Map(); // clave -> { count, first }

function key(req, username) {
    return `${req.ip}|${String(username || '').trim().toLowerCase()}`;
}

function hit(k, now) {
    const e = failures.get(k);
    if (!e || now - e.first > WINDOW_MS) { failures.set(k, { count: 1, first: now }); return 1; }
    e.count += 1;
    return e.count;
}

function blockedFor(k, max, now) {
    const e = failures.get(k);
    if (!e || now - e.first > WINDOW_MS) return 0;
    return e.count >= max ? WINDOW_MS - (now - e.first) : 0;
}

// Antes del login: si ya superó el límite, 429 sin mirar la contraseña.
function checkLogin(req, res, next) {
    const now = Date.now();
    const wait = Math.max(blockedFor(key(req, req.body?.username), MAX_PER_USER, now),
                          blockedFor(`${req.ip}|*`, MAX_PER_IP, now));
    if (wait > 0) {
        const min = Math.ceil(wait / 60000);
        res.set('Retry-After', String(Math.ceil(wait / 1000)));
        return res.status(429).send(`Demasiados intentos fallidos. Probá de nuevo en ${min} minuto${min === 1 ? '' : 's'}.`);
    }
    next();
}

function recordFailure(req, username) {
    const now = Date.now();
    hit(key(req, username), now);
    hit(`${req.ip}|*`, now);
}

function recordSuccess(req, username) {
    failures.delete(key(req, username));
}

// Limpieza periódica para que el mapa no crezca sin fin
setInterval(() => {
    const now = Date.now();
    for (const [k, e] of failures) if (now - e.first > WINDOW_MS) failures.delete(k);
}, WINDOW_MS).unref();

module.exports = { checkLogin, recordFailure, recordSuccess, _failures: failures };
