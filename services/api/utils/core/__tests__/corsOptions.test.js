/**
 * Verifica la lista blanca de orígenes CORS: orígenes permitidos reciben
 * headers CORS, orígenes desconocidos no, y las requests sin Origin
 * (same-origin, curl, healthchecks) siguen funcionando.
 */

const { buildCorsOptions, parseOrigins } = require('../corsOptions');

describe('corsOptions - lista blanca de orígenes', () => {
    const origEnv = { ...process.env };

    afterEach(() => {
        process.env = { ...origEnv };
    });

    describe('parseOrigins', () => {
        it('separa por comas y limpia espacios', () => {
            expect(parseOrigins(' http://a.com , http://b.com,')).toEqual([
                'http://a.com', 'http://b.com',
            ]);
        });

        it('devuelve null si no hay valor', () => {
            expect(parseOrigins(undefined)).toBeNull();
            expect(parseOrigins('')).toBeNull();
        });
    });

    describe('origin callback', () => {
        function originResult(options, origin) {
            return new Promise((resolve) => {
                options.origin(origin, (err, allowed) => resolve({ err, allowed }));
            });
        }

        it('permite orígenes de la lista blanca explícita', async () => {
            process.env.ALLOWED_ORIGINS = 'https://clinic.example,https://staff.example';
            const options = buildCorsOptions();

            const a = await originResult(options, 'https://clinic.example');
            expect(a).toEqual({ err: null, allowed: true });
        });

        it('rechaza orígenes fuera de la lista blanca sin lanzar error', async () => {
            process.env.ALLOWED_ORIGINS = 'https://clinic.example';
            const options = buildCorsOptions();

            const evil = await originResult(options, 'https://evil.example');
            expect(evil.err).toBeNull();
            expect(evil.allowed).toBe(false);
        });

        it('permite requests sin Origin (same-origin, curl, healthchecks)', async () => {
            process.env.ALLOWED_ORIGINS = 'https://clinic.example';
            const options = buildCorsOptions();

            const noOrigin = await originResult(options, undefined);
            expect(noOrigin.allowed).toBe(true);
        });

        it('en producción sin ALLOWED_ORIGINS usa solo los orígenes conocidos', async () => {
            delete process.env.ALLOWED_ORIGINS;
            const options = buildCorsOptions('production');

            const prod = await originResult(options, 'https://secretaria.cimasalud.duckdns.org');
            expect(prod.allowed).toBe(true);

            const evil = await originResult(options, 'https://evil.example');
            expect(evil.allowed).toBe(false);
        });

        it('en desarrollo sin ALLOWED_ORIGINS permite los orígenes de dev por defecto', async () => {
            delete process.env.ALLOWED_ORIGINS;
            const options = buildCorsOptions('development');

            const dev = await originResult(options, 'http://localhost:5173');
            expect(dev.allowed).toBe(true);

            const evil = await originResult(options, 'https://evil.example');
            expect(evil.allowed).toBe(false);
        });
    });

    it('expone los headers que el frontend envía de verdad', () => {
        process.env.ALLOWED_ORIGINS = 'https://clinic.example';
        const options = buildCorsOptions();

        expect(options.allowedHeaders).toContain('Authorization');
        expect(options.allowedHeaders).toContain('x-doctor-id');
        expect(options.methods).toContain('PATCH');
    });
});
