const coverageService = require('../services/finance/coverageService');

const fail = (res, err) => {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error(err);
    return res.status(500).json({ error: 'Error del servidor' });
};

exports.listByPatient = async (req, res) => {
    try { res.json(await coverageService.listByPatient(req.params.patientId)); } catch (e) { fail(res, e); }
};
exports.create = async (req, res) => {
    try { res.status(201).json(await coverageService.create(req.params.patientId, req.body, req.user?.id)); } catch (e) { fail(res, e); }
};
exports.update = async (req, res) => {
    try { res.json(await coverageService.update(req.params.id, req.body)); } catch (e) { fail(res, e); }
};
exports.cancel = async (req, res) => {
    try { res.json(await coverageService.setActive(req.params.id, false)); } catch (e) { fail(res, e); }
};
exports.reactivate = async (req, res) => {
    try { res.json(await coverageService.setActive(req.params.id, true)); } catch (e) { fail(res, e); }
};
exports.registerPayment = async (req, res) => {
    try { res.json(await coverageService.registerPayment(req.params.id, req.body.amount, req.body.method)); } catch (e) { fail(res, e); }
};
