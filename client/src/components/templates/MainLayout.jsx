import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Sidebar from '../organisms/Sidebar';
import ReviewNudge from '../molecules/ReviewNudge';
import CashDeliveryReminder from '../molecules/CashDeliveryReminder';
import Icon from '../atoms/Icon';
import { useLanguage } from '../../context/LanguageContext';
import './MainLayout.css';

const MainLayout = ({ children, wide = false }) => {
    const { t } = useLanguage();
    const location = useLocation();
    // Solo se usa en pantallas angostas (celular): la barra lateral se abre como panel.
    // Se guarda la pantalla donde se abrió: al cambiar de pantalla queda cerrado solo.
    const [menuOpenAt, setMenuOpenAt] = useState(null);
    const menuOpen = menuOpenAt === location.pathname;
    const setMenuOpen = (open) => setMenuOpenAt(open ? location.pathname : null);

    useEffect(() => {
        if (!menuOpen) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') setMenuOpenAt(null); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [menuOpen]);

    return (
        <div className={`app-layout ${menuOpen ? 'app-layout--menu-open' : ''}`}>
            <header className="mobile-topbar">
                <button
                    type="button"
                    className="mobile-topbar__menu-btn"
                    onClick={() => setMenuOpen(true)}
                    aria-label={t('open_menu')}
                    aria-expanded={menuOpen}
                >
                    <Icon name="MENU" size="xl" />
                </button>
                <span className="mobile-topbar__title">{t('app_name')}</span>
            </header>
            <Sidebar isOpen={menuOpen} onClose={() => setMenuOpen(false)} />
            {menuOpen && <div className="app-layout__backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
            <main className={`main-content ${wide ? 'dashboard-wide' : ''}`}>
                {children}
            </main>
            <ReviewNudge />
            <CashDeliveryReminder />
        </div>
    );
};

export default MainLayout;
