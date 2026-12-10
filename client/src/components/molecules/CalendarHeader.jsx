import React from 'react';
import './CalendarHeader.css';
import Icon from '../atoms/Icon';

const CalendarHeader = ({
  month,
  year,
  onPrevMonth,
  onNextMonth,
  prevLabel = 'Mes anterior',
  nextLabel = 'Mes siguiente'
}) => {
  return (
    <div className="calendar-header">
      <button
        type="button"
        className="calendar-header__nav-button calendar-header__nav-button--prev"
        onClick={onPrevMonth}
        aria-label={prevLabel}
        title={prevLabel}
      >
        <Icon name="CHEVRON_LEFT" size="md" />
      </button>

      <h3 className="calendar-header__title" aria-live="polite">
        {month} {year}
      </h3>

      <button
        type="button"
        className="calendar-header__nav-button calendar-header__nav-button--next"
        onClick={onNextMonth}
        aria-label={nextLabel}
        title={nextLabel}
      >
        <Icon name="CHEVRON_RIGHT" size="md" />
      </button>
    </div>
  );
};

export default CalendarHeader;
