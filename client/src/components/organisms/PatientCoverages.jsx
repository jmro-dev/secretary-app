import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api/axios';
import Button from '../atoms/Button';
import Badge from '../atoms/Badge';
import Icon from '../atoms/Icon';
import Alert from '../atoms/Alert';
import { coverageService } from '../../services/coverageService';
import { getPaymentMethods } from '../../constants/transactionOptions';
import { formatMoney, formatDate } from '../../utils/format';
import './PatientCoverages.css';

const SERVICES = [
    { value: 'consultation', label: 'Consulta presencial' },
    { value: 'virtual_consultation', label: 'Consulta virtual' },
    { value: 'prescription', label: 'Receta' },
    { value: 'medical_license', label: 'Licencia' },
    { value: 'certificate', label: 'Certificado' }
];

const EMPTY = {
    payer_type: 'institution', payer_id: '', doctor_id: '', coverage_mode: 'total', coverage_value: '',
    agreed_price: '', max_appointments: '', valid_from: '', valid_until: '', affiliate_number: '', notes: '',
    priority: 1, services: ['consultation', 'virtual_consultation']
};

const toInputDate = (d) => (d ? String(d).slice(0, 10) : '');

/** "Paga todo" / "Paga $ 50.000 por turno" / "Paga el 50%" */
const describeCoverage = (c) => {
    if (c.coverage_mode === 'fixed') return `Paga ${formatMoney(c.coverage_value)} por turno`;
    if (c.coverage_mode === 'percent') return `Paga el ${Number(c.coverage_value)}%`;
    return 'Paga todo';
};

/**
 * PatientCoverages Organism.
 * Coberturas del paciente: quién paga (institución u obra social), cuánto, con qué médico, por cuántos
 * turnos y su saldo a favor. La base calcula el reparto, los turnos usados y el saldo.
 */
const PatientCoverages = ({ patientId, doctors = [], institutions = [] }) => {
    const base = 'patient-coverages';
    const [items, setItems] = useState([]);
    const [insurances, setInsurances] = useState([]);
    const [editing, setEditing] = useState(null); // null | 'new' | coverage
    const [form, setForm] = useState(EMPTY);
    const [paying, setPaying] = useState(null);
    const [payment, setPayment] = useState({ amount: '', method: 'transfer' });
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try {
            setItems(await coverageService.listByPatient(patientId));
        } catch {
            setError('No se pudieron cargar las coberturas.');
        }
    }, [patientId]);

    useEffect(() => { load(); }, [load]);
    useEffect(() => {
        api.get('/insurances').then(r => setInsurances(r.data || [])).catch(() => setInsurances([]));
    }, []);

    const openNew = () => { setForm(EMPTY); setEditing('new'); setPaying(null); setError(''); setNotice(''); };
    const openEdit = (c) => {
        setForm({
            payer_type: c.payer_type, payer_id: String(c.institution_id || c.insurance_id || ''),
            doctor_id: c.doctor_id ? String(c.doctor_id) : '', coverage_mode: c.coverage_mode,
            coverage_value: c.coverage_value ?? '', agreed_price: c.agreed_price ?? '',
            max_appointments: c.max_appointments ?? '', valid_from: toInputDate(c.valid_from),
            valid_until: toInputDate(c.valid_until), affiliate_number: c.affiliate_number || '',
            notes: c.notes || '', priority: c.priority || 1,
            services: String(c.services || '').split(',').filter(Boolean)
        });
        setEditing(c); setPaying(null); setError(''); setNotice('');
    };
    const set = (field, value) => setForm(prev => ({ ...prev, [field]: value }));
    const toggleService = (s) => set('services', form.services.includes(s) ? form.services.filter(x => x !== s) : [...form.services, s]);

    const save = async () => {
        setBusy(true); setError('');
        try {
            if (editing === 'new') await coverageService.create(patientId, form);
            else await coverageService.update(editing.id, form);
            setEditing(null);
            setNotice('Cobertura guardada. Se aplica a los turnos que se den desde ahora.');
            await load();
        } catch (e) {
            setError(e.response?.data?.error || 'No se pudo guardar la cobertura.');
        } finally { setBusy(false); }
    };

    const toggleActive = async (c) => {
        setBusy(true); setError(''); setNotice('');
        try {
            if (c.status === 'active') await coverageService.cancel(c.id); else await coverageService.reactivate(c.id);
            await load();
        } catch (e) {
            setError(e.response?.data?.error || 'No se pudo cambiar la cobertura.');
        } finally { setBusy(false); }
    };

    const pay = async () => {
        setBusy(true); setError(''); setNotice('');
        try {
            const r = await coverageService.registerPayment(paying.id, Number(payment.amount), payment.method);
            setNotice(`Pago registrado: ${formatMoney(r.applied)} imputado a turnos, saldo a favor ${formatMoney(r.balance)}.`);
            setPaying(null); setPayment({ amount: '', method: 'transfer' });
            await load();
        } catch (e) {
            setError(e.response?.data?.error || 'No se pudo registrar el pago.');
        } finally { setBusy(false); }
    };

    const payers = form.payer_type === 'insurance'
        ? insurances.filter(i => i.status !== 'inactive')
        : institutions.filter(i => i.status !== 'inactive');

    return (
        <div className={base}>
            <div className={`${base}__header`}>
                <h4 className={`${base}__title`}>
                    <Icon name="INSTITUTIONS" size="md" /> Coberturas
                </h4>
                {!editing && (
                    <Button type="button" size="sm" variant="secondary" onClick={openNew} icon={<Icon name="ADD" size="sm" />}>
                        Agregar cobertura
                    </Button>
                )}
            </div>
            <p className={`${base}__help`}>
                Quién paga por este paciente (municipio, institución u obra social). Sin cobertura vigente el
                paciente paga como particular, con su ajuste de tarifa.
            </p>

            {error && <Alert variant="warning">{error}</Alert>}
            {notice && <Alert variant="success">{notice}</Alert>}

            {!editing && items.length === 0 && <p className={`${base}__empty`}>Sin coberturas: paga como particular.</p>}

            {!editing && items.map(c => (
                <div key={c.id} className={`${base}__item ${c.status !== 'active' ? `${base}__item--inactive` : ''}`}>
                    <div className={`${base}__item-main`}>
                        <div className={`${base}__item-title`}>
                            <strong>{c.payer_name}</strong>
                            <Badge size="sm" variant={c.payer_type === 'insurance' ? 'sky' : 'indigo'}>
                                {c.payer_type === 'insurance' ? 'Obra social' : 'Institución'}
                            </Badge>
                            {c.status !== 'active' && <Badge size="sm" variant="cancelled">Dada de baja</Badge>}
                        </div>
                        <div className={`${base}__item-detail`}>
                            {describeCoverage(c)}
                            {c.agreed_price ? ` · precio convenido ${formatMoney(c.agreed_price)}` : ''}
                            {c.doctor_name ? ` · solo con ${c.doctor_name}` : ''}
                        </div>
                        <div className={`${base}__item-detail`}>
                            Turnos: {Number(c.used_appointments)}{c.max_appointments ? ` de ${c.max_appointments}` : ' (sin límite)'}
                            {' · '}vigente desde {formatDate(c.valid_from)}{c.valid_until ? ` hasta ${formatDate(c.valid_until)}` : ''}
                            {c.affiliate_number ? ` · afiliado ${c.affiliate_number}` : ''}
                        </div>
                        <div className={`${base}__item-money`}>
                            <span>Debe: <strong>{formatMoney(c.pending_debt)}</strong></span>
                            <span>Saldo a favor: <strong>{formatMoney(c.balance)}</strong></span>
                        </div>
                    </div>
                    <div className={`${base}__item-actions`}>
                        {c.status === 'active' && (
                            <Button type="button" size="sm" variant="success" disabled={busy}
                                onClick={() => { setPaying(c); setError(''); setNotice(''); }}
                                icon={<Icon name="FINANCES" size="sm" />}>Registrar pago</Button>
                        )}
                        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => openEdit(c)}
                            icon={<Icon name="EDIT" size="sm" />}>Editar</Button>
                        <Button type="button" size="sm" variant={c.status === 'active' ? 'danger' : 'secondary'} disabled={busy}
                            onClick={() => toggleActive(c)}
                            icon={<Icon name={c.status === 'active' ? 'CANCEL' : 'RESTORE'} size="sm" />}>
                            {c.status === 'active' ? 'Dar de baja' : 'Reactivar'}
                        </Button>
                    </div>
                    {paying?.id === c.id && (
                        <div className={`${base}__pay`}>
                            <p className={`${base}__help`}>
                                Lo que pague {c.payer_name} por este paciente entra hoy a la caja, se imputa a sus turnos
                                pendientes y lo que sobra queda como saldo a favor para los próximos.
                            </p>
                            <div className="patient-form__row">
                                <div className="patient-form__group">
                                    <label className="patient-form__label">Monto</label>
                                    <input type="number" min="0" step="0.01" className="patient-form__field"
                                        value={payment.amount} onChange={e => setPayment({ ...payment, amount: e.target.value })} />
                                </div>
                                <div className="patient-form__group">
                                    <label className="patient-form__label">Medio de pago</label>
                                    <select className="patient-form__field" value={payment.method}
                                        onChange={e => setPayment({ ...payment, method: e.target.value })}>
                                        {getPaymentMethods(() => null).map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div className={`${base}__form-actions`}>
                                <Button type="button" size="sm" variant="secondary" onClick={() => setPaying(null)}
                                    icon={<Icon name="CLOSE" size="sm" />}>Cancelar</Button>
                                <Button type="button" size="sm" variant="success" disabled={busy || !(Number(payment.amount) > 0)}
                                    onClick={pay} icon={<Icon name="CONFIRMED" size="sm" />}>Confirmar pago</Button>
                            </div>
                        </div>
                    )}
                </div>
            ))}

            {editing && (
                <div className={`${base}__form`}>
                    <div className="patient-form__row">
                        <div className="patient-form__group">
                            <label className="patient-form__label">Quién paga</label>
                            <select className="patient-form__field" value={form.payer_type}
                                disabled={editing !== 'new'}
                                onChange={e => setForm(prev => ({ ...prev, payer_type: e.target.value, payer_id: '' }))}>
                                <option value="institution">Institución (municipio, hospital)</option>
                                <option value="insurance">Obra social</option>
                            </select>
                        </div>
                        <div className="patient-form__group">
                            <label className="patient-form__label">{form.payer_type === 'insurance' ? 'Obra social' : 'Institución'}</label>
                            <select className="patient-form__field" value={form.payer_id}
                                disabled={editing !== 'new'} onChange={e => set('payer_id', e.target.value)}>
                                <option value="">Elegir…</option>
                                {payers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                        </div>
                    </div>

                    <div className="patient-form__row">
                        <div className="patient-form__group">
                            <label className="patient-form__label">Cuánto paga</label>
                            <select className="patient-form__field" value={form.coverage_mode} onChange={e => set('coverage_mode', e.target.value)}>
                                <option value="total">Todo</option>
                                <option value="fixed">Un monto fijo por turno</option>
                                <option value="percent">Un porcentaje</option>
                            </select>
                        </div>
                        {form.coverage_mode !== 'total' && (
                            <div className="patient-form__group">
                                <label className="patient-form__label">{form.coverage_mode === 'fixed' ? 'Monto por turno ($)' : 'Porcentaje (%)'}</label>
                                <input type="number" min="0" step={form.coverage_mode === 'fixed' ? '0.01' : '1'}
                                    max={form.coverage_mode === 'percent' ? 100 : undefined}
                                    className="patient-form__field" value={form.coverage_value}
                                    onChange={e => set('coverage_value', e.target.value)} />
                            </div>
                        )}
                        <div className="patient-form__group">
                            <label className="patient-form__label">Precio convenido ($, opcional)</label>
                            <input type="number" min="0" step="0.01" className="patient-form__field" value={form.agreed_price}
                                placeholder="Vacío = precio del médico" onChange={e => set('agreed_price', e.target.value)} />
                        </div>
                    </div>

                    <div className="patient-form__row">
                        <div className="patient-form__group">
                            <label className="patient-form__label">Médico</label>
                            <select className="patient-form__field" value={form.doctor_id} onChange={e => set('doctor_id', e.target.value)}>
                                <option value="">Cualquier médico</option>
                                {doctors.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                            </select>
                        </div>
                        <div className="patient-form__group">
                            <label className="patient-form__label">Cantidad de turnos</label>
                            <input type="number" min="1" step="1" className="patient-form__field" value={form.max_appointments}
                                placeholder="Vacío = sin límite" onChange={e => set('max_appointments', e.target.value)} />
                        </div>
                    </div>

                    <div className="patient-form__row">
                        <div className="patient-form__group">
                            <label className="patient-form__label">Desde</label>
                            <input type="date" className="patient-form__field" value={form.valid_from}
                                onChange={e => set('valid_from', e.target.value)} />
                        </div>
                        <div className="patient-form__group">
                            <label className="patient-form__label">Hasta (opcional)</label>
                            <input type="date" className="patient-form__field" value={form.valid_until}
                                onChange={e => set('valid_until', e.target.value)} />
                        </div>
                        <div className="patient-form__group">
                            <label className="patient-form__label">Nº de afiliado</label>
                            <input type="text" className="patient-form__field" value={form.affiliate_number}
                                onChange={e => set('affiliate_number', e.target.value)} />
                        </div>
                    </div>

                    <div className="patient-form__group">
                        <label className="patient-form__label">Servicios que cubre</label>
                        <div className={`${base}__services`}>
                            {SERVICES.map(s => (
                                <label key={s.value} className={`${base}__service`}>
                                    <input type="checkbox" checked={form.services.includes(s.value)} onChange={() => toggleService(s.value)} />
                                    {s.label}
                                </label>
                            ))}
                        </div>
                    </div>

                    <div className="patient-form__row">
                        <div className="patient-form__group patient-form__group--expand-3">
                            <label className="patient-form__label">Notas</label>
                            <input type="text" className="patient-form__field" value={form.notes} maxLength={255}
                                placeholder="Ej.: autorizó X por teléfono el 10/12" onChange={e => set('notes', e.target.value)} />
                        </div>
                        <div className="patient-form__group patient-form__group--expand-1">
                            <label className="patient-form__label">Orden de pago</label>
                            <input type="number" min="1" step="1" className="patient-form__field" value={form.priority}
                                onChange={e => set('priority', e.target.value)} />
                        </div>
                    </div>
                    <p className={`${base}__help`}>
                        Con más de una cobertura, la de orden 1 cubre primero y la siguiente lo que falte.
                    </p>

                    <div className={`${base}__form-actions`}>
                        <Button type="button" variant="secondary" onClick={() => setEditing(null)} icon={<Icon name="CLOSE" size="sm" />}>
                            Cancelar
                        </Button>
                        <Button type="button" variant="success" disabled={busy} onClick={save} icon={<Icon name="SAVE" size="sm" />}>
                            Guardar cobertura
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PatientCoverages;
