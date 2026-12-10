import { useState, useEffect } from 'react';
import Badge from '../atoms/Badge';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useConfig } from '../../context/ConfigContext';
import api from '../../api/axios';
import { Link, useLocation } from 'react-router-dom';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import LanguageSelector from '../atoms/LanguageSelector';
import { ICONS } from '../../constants/icons';
import './Sidebar.css';

/**
 * Sidebar Organism.
 * Main navigation component following BEM and Atomic patterns.
 */
const Sidebar = ({ isOpen = false, onClose }) => {
    const { user, logout } = useAuth();
    const { t } = useLanguage();
    const { settings } = useConfig();
    const location = useLocation();
    const [doctors, setDoctors] = useState([]);
    const [isAdminOpen, setIsAdminOpen] = useState(() => {
        // Keep it open if one of the links inside is active
        const adminPaths = ['/profile', '/doctors', '/reports', '/institutions', '/admin/users', '/logs', '/config'];
        return adminPaths.some(path => location.pathname === path);
    });

    const fetchSidebarDoctors = () => {
        if (user && ['admin', 'secretary', 'doctor'].includes(user.role)) {
            api.get('/users/doctors')
                .then(res => setDoctors(res.data))
                .catch(err => console.error("Error fetching doctors in sidebar:", err));
        }
    };

    useEffect(() => {
        fetchSidebarDoctors();

        window.addEventListener('doctors-updated', fetchSidebarDoctors);
        return () => window.removeEventListener('doctors-updated', fetchSidebarDoctors);
    }, [user?.role]);

    // Contador de la cola "Para revisar" (migración 42). Se actualiza al resolver un aviso.
    const [reviewCount, setReviewCount] = useState(null);
    const userRole = user?.role;
    useEffect(() => {
        if (!['admin', 'secretary'].includes(userRole)) return;
        const fetchReviews = () => api.get('/reviews/summary')
            .then(res => setReviewCount(res.data.available ? res.data.total : null))
            .catch(() => setReviewCount(null));
        fetchReviews();
        const timer = setInterval(fetchReviews, 5 * 60 * 1000);
        window.addEventListener('reviews-updated', fetchReviews);
        return () => {
            clearInterval(timer);
            window.removeEventListener('reviews-updated', fetchReviews);
        };
    }, [userRole]);

    const getLinkClass = (path) => `sidebar__link ${location.pathname === path ? 'sidebar__link--active' : ''}`;

    if (!user) return null;

    return (
        <aside className={`sidebar ${isOpen ? 'sidebar--open' : ''}`}>
            <header className="sidebar__header">
                <h2 className="sidebar__title">{t('app_name')}</h2>
                {onClose && (
                    <button type="button" className="sidebar__close-btn" onClick={onClose} aria-label={t('close_menu')}>
                        <Icon name="CLOSE" size="xl" />
                    </button>
                )}
            </header>

            <nav className="sidebar__nav">
                <Link to="/dashboard" className={getLinkClass('/dashboard')}>
                    <Icon size="md" name="DASHBOARD" className="sidebar__link-icon" />
                    {t('dashboard')}
                </Link>

                {user.role !== 'admin' && (
                    <Link to="/appointments" className={getLinkClass('/appointments')}>
                        <Icon size="md" name="APPOINTMENTS" className="sidebar__link-icon" />
                        {t('appointments')}
                    </Link>
                )}

                {user.role !== 'patient' && user.role !== 'admin' && (
                    <Link to="/patients" className={getLinkClass('/patients')}>
                        <Icon size="md" name="PATIENTS" className="sidebar__link-icon" />
                        {t('patients')}
                    </Link>
                )}

                {user.role === 'secretary' && (
                    <Link to="/insurances" className={getLinkClass('/insurances')}>
                        <Icon size="md" name="INSURANCES" className="sidebar__link-icon" />
                        {t('insurances') || 'Obras Sociales'}
                    </Link>
                )}

                {settings.enable_office_rentals === 'true' && user.role !== 'admin' && (
                    <Link to="/rentals" className={getLinkClass('/rentals')}>
                        <Icon size="md" name="RENTALS" className="sidebar__link-icon" />
                        {t('office_rentals')}
                    </Link>
                )}

                {user.role !== 'admin' && (
                    <>
                        <Link to="/documents" className={getLinkClass('/documents')}>
                            <Icon size="md" name="DOCUMENTS" className="sidebar__link-icon" />
                            {t('medical_documents')}
                        </Link>
                    </>
                )}

                {user.role === 'secretary' && (
                    <Link to="/finances" className={getLinkClass('/finances')}>
                        <Icon size="md" name="FINANCES" className="sidebar__link-icon" />
                        {t('finances')}
                    </Link>
                )}



                {(user.role === 'secretary' || user.role === 'admin') && reviewCount !== null && (
                    <Link to="/reviews" className={getLinkClass('/reviews')}>
                        <Icon size="md" name="FACT_CHECK" className="sidebar__link-icon" />
                        Para revisar
                        <Badge variant="count" size="sm" className="sidebar__count">{reviewCount}</Badge>
                    </Link>
                )}

                {/* Configuration / Administration Section */}
                {(user.role === 'admin' || user.role === 'secretary') && (
                    <div className={`sidebar__section sidebar__section--collapsible ${isAdminOpen ? 'sidebar__section--open' : ''}`}>
                        <div
                            className="sidebar__section-header"
                            onClick={() => setIsAdminOpen(!isAdminOpen)}
                        >
                            <span className="sidebar__section-title">{t('administration')}</span>
                            <Icon size="md"
                                name={isAdminOpen ? 'EXPAND_LESS' : 'EXPAND_MORE'}
                                className="sidebar__section-chevron"
                            />
                        </div>

                        <div className="sidebar__section-content">
                            <Link to="/profile" className={getLinkClass('/profile')}>
                                <Icon size="md" name="PROFILE" className="sidebar__link-icon" />
                                {t('profile')}
                            </Link>

                            <Link to="/doctors" className={getLinkClass('/doctors')}>
                                <Icon size="md" name="DOCTORS" className="sidebar__link-icon" />
                                {t('doctors')}
                            </Link>

                            <Link to="/reports" className={getLinkClass('/reports')}>
                                <Icon size="md" name="REPORTS" className="sidebar__link-icon" />
                                {t('reports')}
                            </Link>

                            <Link to="/institutions" className={getLinkClass('/institutions')}>
                                <Icon size="md" name="INSTITUTIONS" className="sidebar__link-icon" />
                                {t('institutions')}
                            </Link>

                            {user.role === 'admin' && (
                                <>
                                    <Link to="/admin/users" className={getLinkClass('/admin/users')}>
                                        <Icon size="md" name="USERS" className="sidebar__link-icon" />
                                        {t('users')}
                                    </Link>
                                    <Link to="/logs" className={getLinkClass('/logs')}>
                                        <Icon size="md" name="LOGS" className="sidebar__link-icon" />
                                        {t('audit_logs')}
                                    </Link>
                                </>
                            )}

                            <Link to="/config?tab=general" className={`sidebar__link ${location.pathname === '/config' ? 'sidebar__link--active' : ''}`}>
                                <Icon size="md" name="CONFIG" className="sidebar__link-icon" />
                                {t('system_config')}
                            </Link>
                        </div>
                    </div>
                )}

                {/* Spreadsheet Links */}
                {doctors.length > 0 && (
                    <div className="sidebar__section">
                        <div className="sidebar__section-title">{t('spreadsheets') || 'Planillas'}</div>
                        {user.role === 'doctor' ? (
                            doctors
                                .filter(d => d.user_id === (user.user_id || user.id) && d.spreadsheet_id)
                                .map(d => (
                                    <a
                                        key={d.id}
                                        href={`https://docs.google.com/spreadsheets/d/${d.spreadsheet_id}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="sidebar__link"
                                    >
                                        <Icon size="md" name="SPREADSHEETS" className="sidebar__link-icon" />
                                        {t('my_spreadsheet') || 'Mi Planilla'}
                                    </a>
                                ))
                        ) : (
                            doctors
                                .filter(d => d.spreadsheet_id)
                                .map(d => (
                                    <a
                                        key={d.id}
                                        href={`https://docs.google.com/spreadsheets/d/${d.spreadsheet_id}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="sidebar__link"
                                        title={`Planilla de ${d.full_name}`}
                                    >
                                        <Icon size="md" name="SPREADSHEETS" className="sidebar__link-icon" />
                                        {d.full_name.split(' ')[0]}
                                    </a>
                                ))
                        )}
                    </div>
                )}


            </nav>

            <footer className="sidebar__footer">
                <LanguageSelector />

                <div className="sidebar-user">
                    <div className="sidebar-user__avatar">
                        {user?.username?.charAt(0)?.toUpperCase() || 'U'}
                    </div>
                    <div className="sidebar-user__info">
                        <span className="sidebar-user__name">{user.full_name || user.username}</span>
                        <span className="sidebar-user__role">{t(user.role) || user.role}</span>
                    </div>
                    <Button
                        variant="ghost"
                        size="sm-compact"
                        onClick={logout}
                        className="sidebar-user__logout"
                        title={t('sign_out')}
                        icon={<Icon name="LOGOUT" size="lg" />}
                    />
                </div>
            </footer>
        </aside>
    );
};

export default Sidebar;
