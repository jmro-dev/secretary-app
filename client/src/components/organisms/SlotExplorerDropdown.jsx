import React, { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../atoms/Icon';
import { useLanguage } from '../../context/LanguageContext';
import './SlotExplorerDropdown.css';

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * Panel desplegable de "Próximo Libre".
 * Muestra en orden todos los horarios libres que devuelve la base
 * (sp_get_free_slots), empezando por el más próximo: meses arriba para saltar,
 * días a la izquierda y horarios a la derecha. Un clic en el horario lo elige.
 */
const SlotExplorerDropdown = ({
    isOpen,
    onClose,
    anchorRef,
    loading,
    nextSlotData,
    includeOutOfHours,
    onToggleOutOfHours,
    onSelect,
    onWhatsApp,
    onJumpToMonth,
    onLoadMore,
    hasMore
}) => {
    const { t } = useLanguage();
    const panelRef = useRef(null);
    const listRef = useRef(null);
    const sidebarRef = useRef(null);
    const [activeDay, setActiveDay] = useState(null);

    const monthNames = useMemo(() => {
        const translated = t('months_short_array');
        return Array.isArray(translated) ? translated : MONTHS_SHORT;
    }, [t]);

    const navMonths = useMemo(() => {
        const now = new Date();
        return Array.from({ length: 8 }).map((_, i) => {
            const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
            return { label: monthNames[d.getMonth()], month: d.getMonth(), year: d.getFullYear(), isCurrent: i === 0 };
        });
    }, [monthNames]);

    const days = useMemo(
        () => (nextSlotData?.results || []).filter(d => d.slots?.length > 0),
        [nextSlotData]
    );

    // Keep the highlighted day valid when the results change
    const currentDay = days.find(d => d.date === activeDay) ? activeDay : days[0]?.date || null;
    const currentMonth = currentDay ? Number(currentDay.slice(5, 7)) - 1 : null;
    const currentYear = currentDay ? Number(currentDay.slice(0, 4)) : null;

    // Close with Escape or a click outside the panel and its button
    useEffect(() => {
        if (!isOpen) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        const onDown = (e) => {
            if (panelRef.current?.contains(e.target)) return;
            if (anchorRef?.current?.contains(e.target)) return;
            onClose();
        };
        document.addEventListener('keydown', onKey);
        document.addEventListener('mousedown', onDown);
        return () => {
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('mousedown', onDown);
        };
    }, [isOpen, onClose, anchorRef]);

    // Keep the active day visible in the sidebar
    useEffect(() => {
        const sidebar = sidebarRef.current;
        if (!sidebar || !currentDay) return;
        const item = sidebar.querySelector(`[data-sidebar-day="${currentDay}"]`);
        if (item && typeof sidebar.scrollTo === 'function') {
            sidebar.scrollTo({ top: item.offsetTop - sidebar.clientHeight / 2 + item.clientHeight / 2, behavior: 'smooth' });
        }
    }, [currentDay]);

    if (!isOpen) return null;

    const dayLabel = (dateStr) => {
        const d = new Date(dateStr + 'T12:00:00');
        return `${d.getDate()} ${monthNames[d.getMonth()]}`;
    };

    const handleScroll = () => {
        const list = listRef.current;
        if (!list) return;
        let current = currentDay;
        for (const header of list.querySelectorAll('[data-day]')) {
            if (header.offsetTop <= list.scrollTop + 10) current = header.getAttribute('data-day');
        }
        if (current && current !== activeDay) setActiveDay(current);
        // Near the end of the list, bring the next batch of dates
        if (hasMore && !loading && list.scrollTop + list.clientHeight >= list.scrollHeight - 80) {
            onLoadMore();
        }
    };

    const scrollToDay = (dateStr) => {
        const list = listRef.current;
        const header = list?.querySelector(`[data-day="${dateStr}"]`);
        if (header) list.scrollTo({ top: header.offsetTop, behavior: 'smooth' });
        setActiveDay(dateStr);
    };

    const jumpToMonth = (m) => {
        setActiveDay(null);
        listRef.current?.scrollTo({ top: 0 });
        onJumpToMonth(m.isCurrent ? null : `${m.year}-${String(m.month + 1).padStart(2, '0')}-01`);
    };

    const slotTag = (slot) => {
        if (slot.is_break) return <span className="slot-explorer__tag slot-explorer__tag--break">{t('slot_tag_break')}</span>;
        if (slot.is_out_of_hours) return <span className="slot-explorer__tag slot-explorer__tag--extra">{t('slot_tag_extra')}</span>;
        return null;
    };

    return (
        <div className="slot-explorer" ref={panelRef} role="dialog" aria-label={t('find_next_free')}>
            <label className="slot-explorer__toggle">
                <input
                    type="checkbox"
                    checked={includeOutOfHours}
                    onChange={(e) => onToggleOutOfHours(e.target.checked)}
                />
                <Icon name="lock_open" size="1rem" />
                {t('include_overtime')}
            </label>

            <nav className="slot-explorer__months">
                {navMonths.map(m => (
                    <button
                        type="button"
                        key={`${m.year}-${m.month}`}
                        className={`slot-explorer__month ${currentMonth === m.month && currentYear === m.year ? 'slot-explorer__month--active' : ''}`}
                        onClick={() => jumpToMonth(m)}
                    >
                        {m.label}
                    </button>
                ))}
            </nav>

            <div className="slot-explorer__body">
                {loading && days.length === 0 ? (
                    <div className="slot-explorer__empty">{t('loading')}</div>
                ) : days.length === 0 ? (
                    <div className="slot-explorer__empty">{t('no_slots_found')}</div>
                ) : (
                    <>
                        <div className="slot-explorer__days" ref={sidebarRef}>
                            {days.map(d => (
                                <button
                                    type="button"
                                    key={d.date}
                                    data-sidebar-day={d.date}
                                    className={`slot-explorer__day ${currentDay === d.date ? 'slot-explorer__day--active' : ''}`}
                                    onClick={() => scrollToDay(d.date)}
                                >
                                    {dayLabel(d.date)}
                                </button>
                            ))}
                        </div>

                        <div className="slot-explorer__list" ref={listRef} onScroll={handleScroll}>
                            {days.map(d => (
                                <section key={d.date} className="slot-explorer__group">
                                    <h4 className="slot-explorer__group-title" data-day={d.date}>{d.dayName}</h4>
                                    {d.slots.map(slot => (
                                        <div
                                            key={slot.iso}
                                            className={`slot-explorer__slot ${slot.is_out_of_hours || slot.is_break ? 'slot-explorer__slot--extra' : ''}`}
                                        >
                                            <button
                                                type="button"
                                                className="slot-explorer__pick"
                                                onClick={() => onSelect(slot.iso, slot.is_out_of_hours)}
                                            >
                                                <span className="slot-explorer__time">{slot.time} hs</span>
                                                {slotTag(slot)}
                                                <span className="slot-explorer__choose">{t('select_short')}</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="slot-explorer__wa"
                                                onClick={() => onWhatsApp(slot)}
                                                title={t('send_whatsapp_slot')}
                                                aria-label={t('send_whatsapp_slot')}
                                            >
                                                <Icon name="chat" size="1.1rem" />
                                            </button>
                                        </div>
                                    ))}
                                </section>
                            ))}

                            {hasMore && (
                                <button
                                    type="button"
                                    className="slot-explorer__more"
                                    onClick={onLoadMore}
                                    disabled={loading}
                                >
                                    {loading ? t('loading') : t('load_more_dates')}
                                </button>
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

export default SlotExplorerDropdown;
