/**
 * Verifica que getAllInstitutions cargue los teléfonos en UNA consulta
 * batch (findByEntities) en lugar de una por institución (N+1).
 */

jest.mock('../../../repositories/core/institutionRepository');
jest.mock('../../../repositories/system/phoneRepository');
jest.mock('../../../db', () => ({
    pool: { getConnection: jest.fn() },
}));

const institutionRepository = require('../../../repositories/core/institutionRepository');
const phoneRepository = require('../../../repositories/system/phoneRepository');
const service = require('../institutionService');

describe('InstitutionService.getAllInstitutions - batching de teléfonos', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('carga todos los teléfonos con una sola llamada a findByEntities', async () => {
        const institutions = [
            { id: 1, name: 'Clínica A' },
            { id: 2, name: 'Clínica B' },
            { id: 3, name: 'Clínica C' },
        ];
        institutionRepository.findAll.mockResolvedValue(institutions);
        phoneRepository.findByEntities.mockResolvedValue({
            1: [{ id: 10, phone_number: '2490000001', entity_id: 1 }],
            3: [
                { id: 11, phone_number: '2490000002', entity_id: 3 },
                { id: 12, phone_number: '2490000003', entity_id: 3 },
            ],
        });

        const result = await service.getAllInstitutions();

        expect(phoneRepository.findByEntities).toHaveBeenCalledTimes(1);
        expect(phoneRepository.findByEntities).toHaveBeenCalledWith('institution', [1, 2, 3]);
        expect(phoneRepository.findByEntity).not.toHaveBeenCalled();
        expect(result.institutions[0].phoneNumbers).toHaveLength(1);
        // Institución sin teléfonos: array vacío, no undefined.
        expect(result.institutions[1].phoneNumbers).toEqual([]);
        expect(result.institutions[2].phoneNumbers).toHaveLength(2);
        expect(result.totalCount).toBe(3);
    });

    it('con cero instituciones devuelve lista vacía sin teléfonos', async () => {
        institutionRepository.findAll.mockResolvedValue([]);

        const result = await service.getAllInstitutions();

        // findByEntities([]) cortocircuita y no consulta la base.
        expect(phoneRepository.findByEntities).toHaveBeenCalledWith('institution', []);
        expect(result.institutions).toEqual([]);
        expect(result.totalCount).toBe(0);
    });
});
