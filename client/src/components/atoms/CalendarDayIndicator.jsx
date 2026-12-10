import React from 'react';
import './CalendarDayIndicator.css';

/**
 * Contadores del día en una grilla 2x2:
 * arriba, en horario (libres | ocupados); abajo, fuera de horario
 * (libres | sobreturnos). La fila de abajo se dibuja siempre (invisible
 * si no se pide) para que la celda no cambie de alto al prender el switch.
 * Con showLabels (vista Mensual) cada número lleva su texto.
 */
const CalendarDayIndicator = ({
  count,
  bookedInCount,
  bookedOutCount,
  freeInCount,
  freeOutCount,
  isHoliday,
  showOutOfHours = false,
  showLabels = false,
  t
}) => {
  if (count === 0 && !isHoliday && !freeInCount && !freeOutCount) {
    return null;
  }

  const translate = (key, fallback) => {
    const value = t && t(key);
    return value && value !== key ? value : fallback;
  };

  const labels = {
    freeIn: translate('cal_free_label', 'libres'),
    bookedIn: translate('cal_booked_label', 'ocup.'),
    freeOut: translate('cal_free_extra_label', 'libres f/h'),
    bookedOut: translate('cal_booked_extra_label', 'sobret.')
  };
  const titles = {
    freeIn: translate('cal_legend_free', 'Libres en horario'),
    bookedIn: translate('cal_legend_booked', 'Ocupados en horario'),
    freeOut: translate('cal_legend_free_extra', 'Libres fuera de horario'),
    bookedOut: translate('cal_legend_booked_extra', 'Sobreturnos')
  };

  const renderBadge = (kind, modifier, value) => {
    const n = value || 0;
    return (
      <div
        className={`calendar-day-indicator__appointment-badge calendar-day-indicator__appointment-badge--${modifier} ${n === 0 ? 'calendar-day-indicator__appointment-badge--zero' : ''}`}
        title={`${titles[kind]}: ${n}`}
      >
        <span className="calendar-day-indicator__count">{n}</span>
        {showLabels && <span className="calendar-day-indicator__label">{labels[kind]}</span>}
      </div>
    );
  };

  return (
    <div className={`calendar-day-indicator ${showLabels ? 'calendar-day-indicator--labeled' : ''}`}>
      <div className="calendar-day-indicator__grid">
        <div className="calendar-day-indicator__row calendar-day-indicator__row--in-hours">
          {renderBadge('freeIn', 'free-normal', freeInCount)}
          {renderBadge('bookedIn', 'booked-normal', bookedInCount)}
        </div>

        <div
          className={`calendar-day-indicator__row calendar-day-indicator__row--out-hours ${!showOutOfHours ? 'calendar-day-indicator__row--hidden' : ''}`}
          aria-hidden={!showOutOfHours || undefined}
        >
          {renderBadge('freeOut', 'free-extra', freeOutCount)}
          {renderBadge('bookedOut', 'booked-extra', bookedOutCount)}
        </div>
      </div>
    </div>
  );
};

export default CalendarDayIndicator;
