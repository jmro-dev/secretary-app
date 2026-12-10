
import React from 'react';
import Calendar from './Calendar';
import HolidayForm from '../molecules/HolidayForm';
import Icon from '../atoms/Icon';
import './CalendarSection.css';

const CalendarSection = ({
    activeTab,
    selectedDate,
    onDateSelect,
    appointments = [],
    calendarStats = {},
    holidays = [],
    onAddHoliday,
    showOutOfHours,
    className = ""
}) => {
    return (
        <div className={`calendar-section ${className}`}>
            {(activeTab === 'calendar' || activeTab === 'monthly') ? (
                <Calendar
                    selectedDate={selectedDate}
                    onDateSelect={onDateSelect}
                    appointments={appointments}
                    calendarStats={calendarStats}
                    holidays={holidays}
                    showOutOfHours={showOutOfHours}
                    variant={activeTab === 'monthly' ? 'month' : 'compact'}
                />
            ) : (
                <div className="dashboard-card holiday-card">
                    <h3 className="dashboard-card__title">
                        <Icon name="EVENT_BUSY" size="sm" />
                        Bloquear Agenda
                    </h3>
                    <p className="text-xs text-slate-500 mb-4 leading-relaxed">
                        Crea un feriado o licencia para bloquear turnos en los días seleccionados.
                    </p>
                    <HolidayForm onAdd={onAddHoliday} />
                </div>
            )}
        </div>
    );
};

export default CalendarSection;
