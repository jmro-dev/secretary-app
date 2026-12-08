import React from 'react';
import Icon from '../atoms/Icon';

/**
 * AppointmentTypeSelector Molecule.
 * Toggle buttons to switch between consultation types (e.g., Presencial/Virtual).
 */
const AppointmentTypeSelector = ({ type, onChange, t }) => {
    return (
        <div className="input-group">
            <label className="form-label">Tipo de Turno</label>
            <div className="appointment-type-selector">
                <button
                    type="button"
                    className={`btn btn-sm ${type === 'consultation' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => onChange('consultation')}
                >
                    <Icon name="RENTALS" size="sm" /> Presencial
                </button>
                <button
                    type="button"
                    className={`btn btn-sm ${type === 'virtual' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => onChange('virtual')}
                >
                    <Icon name="VIRTUAL" size="sm" /> Videollamada
                </button>
            </div>
        </div>
    );
};

export default AppointmentTypeSelector;
