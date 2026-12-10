import React, { useState } from 'react';
import CalendarDayCell from '../atoms/CalendarDayCell';
import CalendarHeader from '../molecules/CalendarHeader';
import DayHeaders from '../molecules/DayHeaders';
import { useLanguage } from '../../context/LanguageContext';
import { isPastDay, isSameDay } from '../../utils/dateUtils';
import './Calendar.css';

const Calendar = ({ selectedDate, onDateSelect, appointments = [], holidays = [], calendarStats = {}, hideNavigation = false, showOutOfHours = false, variant = 'compact' }) => {
    const [viewDate, setViewDate] = useState(new Date(selectedDate || new Date()));
    const { t } = useLanguage();

    // Sync viewDate when selectedDate changes (e.g. from parent or next/prev navigation).
    // Se ajusta durante el render (patrón recomendado por React) en vez de en un efecto.
    const [syncedSelectedDate, setSyncedSelectedDate] = useState(selectedDate);
    if (selectedDate !== syncedSelectedDate) {
        setSyncedSelectedDate(selectedDate);
        if (selectedDate) {
            setViewDate(new Date(selectedDate));
        }
    }

    const getDaysInMonth = (date) => {
        const year = date.getFullYear();
        const month = date.getMonth();
        const days = new Date(year, month + 1, 0).getDate();
        const firstDay = new Date(year, month, 1).getDay();
        return { days, firstDay };
    };



    const { days, firstDay } = getDaysInMonth(viewDate);

    // Get translated arrays; default to English if missing (safety check)
    const months = t('months_array') || [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const daysOfWeek = t('days_short_array') || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    // Textos con respaldo en castellano si falta la clave
    const tr = (key, fallback) => {
        const value = t(key);
        return value && value !== key ? value : fallback;
    };

    // Para lectores de pantalla: "miércoles, 9 de diciembre, hoy, Libres en horario: 8, Ocupados en horario: 4"
    const buildDayLabel = (date, { isToday, holiday, freeIn, bookedIn, freeOut, bookedOut }) => {
        const parts = [date.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })];
        if (isToday) parts.push(tr('view_today', 'Hoy').toLowerCase());
        if (holiday) parts.push(`${tr('holiday', 'Feriado')}${holiday.description ? `: ${holiday.description}` : ''}`);
        if (freeIn !== undefined) parts.push(`${tr('cal_legend_free', 'Libres en horario')}: ${freeIn}`);
        parts.push(`${tr('cal_legend_booked', 'Ocupados en horario')}: ${bookedIn}`);
        if (showOutOfHours) {
            if (freeOut !== undefined) parts.push(`${tr('cal_legend_free_extra', 'Libres fuera de horario')}: ${freeOut}`);
            parts.push(`${tr('cal_legend_booked_extra', 'Sobreturnos')}: ${bookedOut}`);
        }
        return parts.join(', ');
    };

    const handlePrevMonth = () => {
        const newDate = new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1);
        setViewDate(newDate);
        onDateSelect(newDate);
    };

    const handleNextMonth = () => {
        const newDate = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1);
        setViewDate(newDate);
        onDateSelect(newDate);
    };

    const renderDays = () => {
        const dayElements = [];

        // Empty slots for days before start of month
        for (let i = 0; i < firstDay; i++) {
            dayElements.push(<div key={`empty-pre-${i}`} className="calendar-grid__cell calendar-grid__cell--empty"></div>);
        }

        for (let i = 1; i <= days; i++) {
            const currentDay = new Date(viewDate.getFullYear(), viewDate.getMonth(), i);
            const isSelected = selectedDate && isSameDay(new Date(selectedDate), currentDay);
            const isToday = isSameDay(new Date(), currentDay);

            // Count appointments for this day
            const dateStr = [currentDay.getFullYear(), String(currentDay.getMonth() + 1).padStart(2, '0'), String(currentDay.getDate()).padStart(2, '0')].join('-');
            const dayStats = calendarStats[dateStr] || {};

            const dayAppts = appointments.filter(appt =>
                isSameDay(appt.appointment_date, currentDay)
            );

            // Priority: Use dayStats if provided (better for summary views) 
            // otherwise compute from appointments array (better for interactive daily view)
            const bookedInCount = (dayStats.bookedIn !== undefined) ? dayStats.bookedIn : dayAppts.filter(a => !a.is_out_of_hours).length;
            const bookedOutCount = (dayStats.bookedOut !== undefined) ? dayStats.bookedOut : dayAppts.filter(a => a.is_out_of_hours).length;
            const count = (dayStats.bookedIn !== undefined && dayStats.bookedOut !== undefined) ? (dayStats.bookedIn + dayStats.bookedOut) : dayAppts.length;

            const isHolidayObj = holidays && holidays.find(h => {
                if (!h.date) return false;
                try {
                    return isSameDay(new Date(h.date), currentDay);
                } catch {
                    return false;
                }
            });

            const isPast = isPastDay(currentDay);

            dayElements.push(
                <CalendarDayCell
                    key={i}
                    day={i}
                    isSelected={isSelected}
                    isToday={isToday}
                    isPast={isPast}
                    isHoliday={!!isHolidayObj}
                    holidayDescription={isHolidayObj ? isHolidayObj.description : ''}
                    weekday={currentDay.getDay()}
                    variant={variant}
                    ariaLabel={buildDayLabel(currentDay, {
                        isToday,
                        holiday: isHolidayObj,
                        freeIn: dayStats.freeIn,
                        bookedIn: bookedInCount,
                        freeOut: dayStats.freeOut,
                        bookedOut: bookedOutCount
                    })}
                    appointmentCount={count}
                    bookedInCount={bookedInCount}
                    bookedOutCount={bookedOutCount}
                    freeInCount={dayStats.freeIn}
                    freeOutCount={dayStats.freeOut}
                    showOutOfHours={showOutOfHours}
                    onClick={() => onDateSelect(currentDay)}
                    isCurrentMonth={true}
                    t={t}
                />
            );
        }

        // Fill redundant rows to keep 6 rows (42 cells) always
        const totalCells = 42;
        const currentCount = dayElements.length;
        for (let i = 0; i < (totalCells - currentCount); i++) {
            dayElements.push(<div key={`empty-post-${i}`} className="calendar-grid__cell calendar-grid__cell--empty"></div>);
        }

        return dayElements;
    };

    return (
        <div className={`calendar-grid calendar-grid--${variant}`}>
            {!hideNavigation && (
                <CalendarHeader
                    month={months[viewDate.getMonth()]}
                    year={viewDate.getFullYear()}
                    onPrevMonth={handlePrevMonth}
                    onNextMonth={handleNextMonth}
                    prevLabel={tr('previous_month', 'Mes anterior')}
                    nextLabel={tr('next_month', 'Mes siguiente')}
                />
            )}
            {hideNavigation && (
                <div className="calendar-grid__simple-title">
                    {months[viewDate.getMonth()]} {viewDate.getFullYear()}
                </div>
            )}

            <div className="calendar-grid__main-container">
                <DayHeaders daysOfWeek={daysOfWeek} />

                <div className="calendar-grid__body">
                    {renderDays()}
                </div>
            </div>

            {/* Qué significa cada color de los contadores */}
            <ul className="calendar-legend" aria-label={tr('cal_legend_title', 'Referencias')}>
                <li className="calendar-legend__item calendar-legend__item--free">{tr('cal_legend_free', 'Libres en horario')}</li>
                <li className="calendar-legend__item calendar-legend__item--booked">{tr('cal_legend_booked', 'Ocupados en horario')}</li>
                {showOutOfHours && (
                    <>
                        <li className="calendar-legend__item calendar-legend__item--free-extra">{tr('cal_legend_free_extra', 'Libres fuera de horario')}</li>
                        <li className="calendar-legend__item calendar-legend__item--booked-extra">{tr('cal_legend_booked_extra', 'Sobreturnos')}</li>
                    </>
                )}
                <li className="calendar-legend__item calendar-legend__item--holiday">{tr('holiday', 'Feriado')}</li>
            </ul>
        </div>
    );
};

export default Calendar;
