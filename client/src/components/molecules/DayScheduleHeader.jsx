import React from 'react';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import Switch from '../atoms/Switch';
import { formatDate } from '../../utils/dateUtils';

/**
 * DayScheduleHeader Molecule.
 * Una franja compacta: navegación del día, resumen y controles de vista.
 */
const DayScheduleHeader = ({
    date,
    holiday,
    summary,
    showOutOfHours,
    setShowOutOfHours,
    showCancelled,
    setShowCancelled,
    onPrevDay,
    onToday,
    onNextDay,
    onPrint,
    onSync,
    t
}) => {
    const plural = (n, one, many) => `${n} ${n === 1 ? t(one) : t(many)}`;

    return (
        <header className="day-schedule__header">
            <div className="day-schedule__bar">
                <div className="day-schedule__nav">
                    <Button
                        variant="ghost"
                        size="sm-compact"
                        onClick={onPrevDay}
                        title={t('prev_day')}
                        icon={<Icon name="CHEVRON_LEFT" size="lg" />}
                    />
                    <h3 className="day-schedule__title">
                        {formatDate(date, { weekday: true, monthName: true, hideYear: true })}
                    </h3>
                    <Button
                        variant="ghost"
                        size="sm-compact"
                        onClick={onNextDay}
                        title={t('next_day')}
                        icon={<Icon name="CHEVRON_RIGHT" size="lg" />}
                    />
                    <Button
                        variant="ghost"
                        size="sm-compact"
                        onClick={onToday}
                        className="day-schedule__today-btn"
                    >
                        {t('view_today')}
                    </Button>
                </div>

                {summary && (
                    <div className="day-schedule__summary" aria-live="polite">
                        <span className="day-schedule__count day-schedule__count--booked">
                            {plural(summary.booked, 'appt_one', 'appt_many')}
                        </span>
                        <span className="day-schedule__count day-schedule__count--free">
                            {plural(summary.free, 'free_one', 'free_many')}
                        </span>
                    </div>
                )}
            </div>

            {holiday && (
                <span className="day-schedule__holiday-badge">
                    <Icon name="EVENT_BUSY" size="sm" /> {holiday.description}
                </span>
            )}

            <div className="day-schedule__toolbar">
                <div className="day-schedule__controls">
                    <Switch
                        label={t('show_out_of_hours')}
                        checked={showOutOfHours}
                        onChange={setShowOutOfHours}
                    />
                    <Switch
                        label={t('show_cancelled')}
                        checked={showCancelled}
                        onChange={setShowCancelled}
                    />
                </div>

                <div className="day-schedule__actions">
                    {onSync && (
                        <Button
                            variant="ghost"
                            size="sm-compact"
                            onClick={onSync}
                            className="day-schedule__print-btn"
                            title="Sincronizar este día con Google Calendar"
                            icon={<Icon name="SYNC" size="sm" />}
                        >
                            Google Calendar
                        </Button>
                    )}
                    <Button
                        variant="ghost"
                        size="sm-compact"
                        onClick={onPrint}
                        className="day-schedule__print-btn"
                        title={t('print_list_tooltip')}
                        icon={<Icon name="PRINT" size="sm" />}
                    >
                        {t('print')}
                    </Button>
                </div>
            </div>
        </header>
    );
};

export default DayScheduleHeader;
