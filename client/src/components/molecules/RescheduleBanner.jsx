import React from 'react';
import Icon from '../atoms/Icon';

const RescheduleBanner = ({ rescheduleAppt, onExit, t }) => {
    if (!rescheduleAppt) return null;

    return (
        <div className="reschedule-banner-container">
            <div>
                <Icon name="EVENT_REPEAT" size="sm" /> {t('rescheduling_mode')}: <strong>{rescheduleAppt.patient_name}</strong>. {t('reschedule_instruction')}
            </div>
            <button
                type="button"
                className="reschedule-exit-btn"
                onClick={(e) => {
                    e.preventDefault();
                    onExit();
                }}
            >
                {t('exit_reschedule')}
            </button>
        </div>
    );
};

export default RescheduleBanner;
