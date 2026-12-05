/**
 * Seguridad: `dateColumn` se interpola en el template SQL (`a.${dateColumn}`)
 * porque MySQL no acepta placeholders para identificadores. Única defensa:
 * lista blanca estricta antes de interpolar. Regressiones de payloads tipo
 * `appointment_date; DROP TABLE appointments; --`.
 */

const StatsRepository = require('../statsRepository');

describe('StatsRepository - lista blanca de dateColumn', () => {
    let mockPool;
    let repo;

    beforeEach(() => {
        mockPool = { query: jest.fn().mockResolvedValue([{ count: 0 }]) };
        repo = StatsRepository(mockPool);
        jest.clearAllMocks();
    });

    describe('getAppointmentSummaryStats', () => {
        it.each(['appointment_date', 'created_at', 'updated_at'])(
            'acepta la columna permitida %s', async (column) => {
                await repo.getAppointmentSummaryStats(column, '2026-12-05', true, null);
                expect(mockPool.query).toHaveBeenCalledTimes(1);
                const [query] = mockPool.query.mock.calls[0];
                expect(query).toContain(`DATE(a.${column}) = ?`);
            });

        it.each([
            '1=1; DROP TABLE appointments; --',
            'appointment_date OR 1=1',
            'status',
            "(SELECT password FROM users LIMIT 1)",
            'appointment_date--',
            '',
            undefined,
            null,
        ])('rechaza "%s" sin llegar a ejecutar la consulta', async (payload) => {
            await expect(
                repo.getAppointmentSummaryStats(payload, '2026-12-05', true, null)
            ).rejects.toThrow(/dateColumn inválido/);
            expect(mockPool.query).not.toHaveBeenCalled();
        });
    });

    describe('getAllTypesRequestAggregates', () => {
        it('acepta la columna permitida created_at', async () => {
            await repo.getAllTypesRequestAggregates(['consulta'], 'created_at', '2026-12-05', true, null);
            const [query] = mockPool.query.mock.calls[0];
            expect(query).toContain('DATE(r.created_at) = ?');
        });

        it.each([
            'appointment_date; DELETE FROM medical_requests; --',
            'type IN (\'x\') OR 1=1 --',
            'id',
        ])('rechaza "%s" sin llegar a ejecutar la consulta', async (payload) => {
            await expect(
                repo.getAllTypesRequestAggregates(['consulta'], payload, '2026-12-05', true, null)
            ).rejects.toThrow(/dateColumn inválido/);
            expect(mockPool.query).not.toHaveBeenCalled();
        });
    });
});
