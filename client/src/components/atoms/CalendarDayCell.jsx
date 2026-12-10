import React from 'react';
import CalendarDayIndicator from './CalendarDayIndicator';
import './CalendarDayCell.css';

const CalendarDayCell = ({
  day,
  isCurrentMonth = true,
  isSelected = false,
  isToday = false,
  isHoliday = false,
  holidayDescription = '',
  weekday,
  ariaLabel,
  variant = 'compact',
  appointmentCount = 0,
  bookedInCount = 0,
  bookedOutCount = 0,
  freeInCount = 0,
  freeOutCount = 0,
  showOutOfHours = false,
  onClick,
  disabled = false,
  isPast = false,
  t
}) => {
  const handleClick = () => {
    if (!disabled && onClick) {
      onClick(day);
    }
  };

  // Teclado: Enter o Espacio eligen el día, igual que el clic
  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleClick();
    }
  };

  // El orden importa: los estados de más abajo pisan a los de arriba en el CSS
  const cellClasses = [
    'calendar-day-cell',
    'calendar-day-cell--interactive',
    weekday === 0 && 'calendar-day-cell--sunday',
    weekday === 6 && 'calendar-day-cell--saturday',
    !isCurrentMonth && 'calendar-day-cell--other-month',
    isPast && 'calendar-day-cell--past',
    isHoliday && 'calendar-day-cell--holiday',
    isToday && 'calendar-day-cell--today',
    isSelected && 'calendar-day-cell--selected',
    disabled && 'calendar-day-cell--disabled'
  ].filter(Boolean).join(' ');

  const isMonth = variant === 'month';

  return (
    <div
      className={cellClasses}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-pressed={isSelected}
      aria-current={isToday ? 'date' : undefined}
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      title={isHoliday ? holidayDescription : undefined}
    >
      <div className="calendar-day-cell__content">
        <div className="calendar-day-cell__date">
          <span className="calendar-day-cell__number">{day}</span>
          {isMonth && isToday && (
            <span className="calendar-day-cell__today-marker">{(t && t('view_today')) || 'Hoy'}</span>
          )}
          {isHoliday && (
            isMonth && holidayDescription
              ? <span className="calendar-day-cell__holiday-label">{holidayDescription}</span>
              : <span className="calendar-day-cell__holiday-dot" aria-hidden="true" />
          )}
        </div>

        <CalendarDayIndicator
          count={appointmentCount}
          bookedInCount={bookedInCount}
          bookedOutCount={bookedOutCount}
          freeInCount={freeInCount}
          freeOutCount={freeOutCount}
          isHoliday={isHoliday}
          showOutOfHours={showOutOfHours}
          showLabels={isMonth}
          t={t}
        />
      </div>
    </div>
  );
};

export default CalendarDayCell;
