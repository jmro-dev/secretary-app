/**
 * Verifica que los rangos de fechas del dashboard se calculen en la zona
 * horaria LOCAL y no en UTC. Regresión: `toISOString().split('T')[0]`
 * desplazaba el día cuando la zona local va por delante de UTC
 * (medianoche local = 23:00 UTC del día anterior), pidiendo a la base
 * datos del día equivocado.
 *
 * Técnica: las expectativas se derivan con `Intl.DateTimeFormat` usando la
 * zona del host, no con getters de `Date`, de modo que si el servicio
 * formatea en UTC el test lo detecta. `process.env.TZ` no cambia la zona de
 * `new Date()` una vez cacheada por Node, así que la corrida que ejercita el
 * desfase real es: `TZ=Europe/Madrid npx jest userStatsService` (con el bug,
 * 4 de estos tests fallan; con el fix, todos pasan). En zonas UTC-este como
 * ART el bug original solo se manifestaba en bordes exactos; los tests son
 * correctos en cualquier zona del host.
 */

jest.mock('../../../repositories/system/statsRepository', () => ({
    countAppointments: jest.fn().mockResolvedValue(0),
    countPatients: jest.fn().mockResolvedValue(0),
}));

jest.mock('../../../repositories/user/doctorRepository', () => ({
    getDoctorConfigByUserId: jest.fn(),
}));

const statsRepository = require('../../../repositories/system/statsRepository');
const service = require('../userStatsService');

const HOST_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const RealDate = Date;

/** Fecha local (en tz) como {y, m, d} numéricos, vía Intl y no vía Date. */
function localYMD(instant, tz = HOST_TZ) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(instant);
    const get = (t) => Number(parts.find((p) => p.type === t).value);
    return { y: get('year'), m: get('month'), d: get('day') };
}

function ymd({ y, m, d }) {
    // Pasar por Date normaliza desbordes (d: 0, 32, etc.) a la fecha real.
    const normalized = new RealDate(y, m - 1, d);
    return `${normalized.getFullYear()}-${
        String(normalized.getMonth() + 1).padStart(2, '0')}-${
        String(normalized.getDate()).padStart(2, '0')}`;
}

describe('UserStatsService.getStats - rangos de fechas locales', () => {
    afterEach(() => {
        global.Date = RealDate;
        jest.clearAllMocks();
    });

    /** Corre getStats con `new Date()` fijado al instante dado. */
    function runAt(instant) {
        const MockDate = class extends RealDate {
            constructor(...args) {
                super(...args);
                if (args.length === 0) {
                    super.setTime(instant.getTime());
                }
            }
            static now() {
                return instant.getTime();
            }
        };
        global.Date = MockDate;
        return service.getStats({ role: 'admin', user_id: 1 });
    }

    function callWithFrom(value, occurrence = 0) {
        return statsRepository.countAppointments.mock.calls.filter(
            ([args]) => args.from === value
        )[occurrence];
    }

    it('"today" usa la fecha local del instante, aunque difiera de la fecha UTC', async () => {
        const instant = new RealDate('2026-12-05T23:30:00.000Z');
        const today = localYMD(instant);
        const tomorrow = ymd({ y: today.y, m: today.m, d: today.d + 1 });

        await runAt(instant);

        const call = callWithFrom(ymd(today));
        expect(call).toBeDefined();
        expect(call[0].to).toBe(tomorrow);
    });

    it('la semana arranca el lunes local y dura 7 días', async () => {
        const instant = new RealDate('2026-12-06T03:00:00.000Z'); // domingo o sábado según tz
        const today = localYMD(instant);
        // Mismo cálculo de lunes que el servicio, pero sobre componentes Intl:
        const localDate = new RealDate(today.y, today.m - 1, today.d);
        const mondayOffset = localDate.getDay() === 0 ? -6 : 1 - localDate.getDay();
        const weekStart = ymd({ y: today.y, m: today.m, d: today.d + mondayOffset });
        const weekEnd = ymd({ y: today.y, m: today.m, d: today.d + mondayOffset + 7 });

        await runAt(instant);

        const call = callWithFrom(weekStart);
        expect(call).toBeDefined();
        expect(call[0].to).toBe(weekEnd);
    });

    it('el mes arranca el día 1 local y termina el 1 del mes siguiente', async () => {
        const instant = new RealDate('2026-03-15T12:00:00.000Z');
        const today = localYMD(instant);

        await runAt(instant);

        const call = callWithFrom(`${today.y}-03-01`);
        expect(call).toBeDefined();
        expect(call[0].to).toBe(`${today.y}-04-01`);
    });

    it('la víspera de año nuevo local abre el año correcto aunque UTC ya esté en el año siguiente', async () => {
        const instant = new RealDate('2027-01-01T02:00:00.000Z');
        const today = localYMD(instant); // 2026-12-31 en ART; 2027-01-01 en Madrid

        await runAt(instant);

        // La víspera local, yearStart es `${today.y}-01-01` y yearEnd abre el
        // año siguiente. Si el 1/1 ya es hoy local, today comparte from y year
        // es la llamada con to = 1/1 del año siguiente.
        const candidates = statsRepository.countAppointments.mock.calls.filter(
            ([args]) => args.from === `${today.y}-01-01`
        );
        const call = candidates.find(([args]) =>
            args.to === ymd({ y: today.y + 1, m: 1, d: 1 }));
        expect(call).toBeDefined();
    });

    it('justo después de la medianoche local, "today" ya es el día nuevo', async () => {
        // Medianoche local por componentes: determinista en la zona del host.
        const midnight = new RealDate(2026, 11, 6, 0, 0, 0);

        await runAt(midnight);

        const call = callWithFrom('2026-12-06');
        expect(call).toBeDefined();
        expect(call[0].to).toBe('2026-12-07');
    });
});
