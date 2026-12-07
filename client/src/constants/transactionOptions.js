
export const getTransactionTypes = (t) => [
    { value: 'income_patient', label: t('income_patient') || 'Ingreso Paciente' },
    { value: 'income_rental', label: t('income_rental') || 'Honorarios/Alquiler' },
    { value: 'expense_general', label: t('expense_general') || 'Gasto General' }
];

export const getPaymentMethods = (t) => [
    { value: 'cash', label: t('cash') || 'Efectivo' },
    { value: 'debit', label: t('debit') || 'Débito' },
    { value: 'credit', label: t('credit') || 'Crédito' },
    { value: 'transfer', label: t('transfer') || 'Transferencia' },
    { value: 'mercadopago', label: 'MercadoPago' }
];

export const getStatusOptions = (t) => [
    // La base solo admite paid / pending / void (migración 48): 'partial' no es un estado de un movimiento.
    { value: 'paid', label: t('paid') || 'Pagado' },
    { value: 'pending', label: t('pending_payment') || 'Pendiente' }
];

export const getServiceTypes = (t) => [
    { value: 'consultation', label: t('consultation_standard') || 'Consulta' },
    { value: 'virtual_consultation', label: t('virtual_consultation') || 'Consulta Virtual' },
    { value: 'prescription', label: t('prescription_rate') || 'Receta' },
    { value: 'medical_license', label: t('medical_license') || 'Licencia Médica' },
    { value: 'certificate', label: t('certificate') || 'Certificado' },
    { value: 'custom', label: t('custom') || 'Personalizado' }
];
