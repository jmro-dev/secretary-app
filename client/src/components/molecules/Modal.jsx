import React, { useEffect } from 'react';
import ReactDOM from 'react-dom';
import { useLanguage } from '../../context/LanguageContext';
import './Modal.css';

// Cantidad de modales abiertos: el scroll de la página se libera recién al cerrar el último
// (antes, cerrar una confirmación encima de otro modal liberaba el scroll de fondo).
let openModals = 0;

const Modal = ({ isOpen, onClose, title, children, footer, size = 'md' }) => {
    const { t } = useLanguage();

    useEffect(() => {
        if (!isOpen) return undefined;
        openModals += 1;
        document.body.style.overflow = 'hidden';
        return () => {
            openModals = Math.max(0, openModals - 1);
            if (openModals === 0) document.body.style.overflow = '';
        };
    }, [isOpen]);

    if (!isOpen) return null;

    return ReactDOM.createPortal(
        <div className="modal-overlay" onClick={onClose}>
            <div
                className={`modal-content ${size && size !== 'md' ? `modal-content--${size}` : ''}`}
                onClick={e => e.stopPropagation()}
            >
                <header className="modal-header">
                    <h3 className="modal-header__title">{title}</h3>
                    <button className="modal-close" onClick={onClose} aria-label={t('close')}>
                        &times;
                    </button>
                </header>

                <div className="modal-body">
                    {children}
                </div>

                {footer && (
                    <footer className="modal-footer">
                        {footer}
                    </footer>
                )}
            </div>
        </div>,
        document.body
    );
};

export default Modal;
