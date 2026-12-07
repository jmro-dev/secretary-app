const reviewService = require('../services/reviewService');
const { logAction } = require('../utils/audit');

const handleError = (res, err, context) => {
    const statusCode = err.statusCode || 500;
    if (statusCode >= 500) console.error(`[ReviewController] Error in ${context}:`, err);
    res.status(statusCode).json({
        error: statusCode >= 500 ? 'No se pudo cargar la cola de revisión.' : err.message
    });
};

exports.getSummary = async (req, res) => {
    try {
        res.json(await reviewService.getSummary());
    } catch (err) {
        handleError(res, err, 'getSummary');
    }
};

exports.listOpen = async (req, res) => {
    try {
        res.json(await reviewService.listOpen({ kind: req.query.kind }));
    } catch (err) {
        handleError(res, err, 'listOpen');
    }
};

exports.resolve = async (req, res) => {
    try {
        const result = await reviewService.resolve(req.params.id, req.body || {}, req.user.user_id);
        logAction(req, 'RESOLVE_REVIEW',
            `Aviso ${result.id} (${result.kind}) del turno ${result.appointment_id}: ${result.resolution}`);
        res.json(result);
    } catch (err) {
        handleError(res, err, 'resolve');
    }
};
