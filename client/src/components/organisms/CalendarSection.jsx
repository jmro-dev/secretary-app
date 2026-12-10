
import React from 'react';
import Calendar from './Calendar';
import HolidayForm from '../molecules/HolidayForm';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import PatientSearchSelect from '../molecules/PatientSearchSelect';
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
    // New props for moved header
    onSearchPatientId,
    searchPatientId,
    onCreatePatient,
    onSyncDayToGoogle,
    className = ""
}) => {
    return (
        <div className={`calendar-section ${className}`}>
            {(activeTab === 'calendar' || activeTab === 'monthly') ? (
                <>
                    <Calendar
                        selectedDate={selectedDate}
                        onDateSelect={onDateSelect}
                        appointments={appointments}
                        calendarStats={calendarStats}
                        holidays={holidays}
                        showOutOfHours={showOutOfHours}
                        variant={activeTab === 'monthly' ? 'month' : 'compact'}
                    />

                    {activeTab === 'calendar' && (
                        <div className="flex flex-col gap-5 mt-5">
                            <div className="dashboard-card">
                                <h3 className="dashboard-card__title">
                                    <Icon name="HISTORY" size="sm" />
                                    Buscar Historial
                                </h3>
                                <div className="calendar-section__filter-group">
                                    <PatientSearchSelect
                                        value={searchPatientId}
                                        placeholder="Nombre o DNI..."
                                        onChange={onSearchPatientId}
                                        onCreatePatient={onCreatePatient}
                                    />
                                </div>
                            </div>

                            <div className="dashboard-card">
                                <h3 className="dashboard-card__title">
                                    <Icon name="BUILD" size="sm" />
                                    Herramientas
                                </h3>
                                <div className="flex gap-2">
                                    <Button
                                        variant="outline"
                                        onClick={() => onSyncDayToGoogle && onSyncDayToGoogle()}
                                        className="flex-1 justify-center"
                                        icon={<Icon name="SYNC" size="md" />}
                                    >
                                        Sincronizar Google Calendar
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}
                </>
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
