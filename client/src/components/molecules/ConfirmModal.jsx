import React, { useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import Modal from './Modal';
import Button from '../atoms/Button';
import './ConfirmModal.css';

/**
 * Confirmación / aviso / pregunta con texto (lo abre ModalContext).
 * Usa el Modal común: mismo fondo, bordes, animación y botones que el resto.
 */
const ConfirmModal = ({
    isOpen,
    title,
    message,
    type = 'confirm',
    initialValue = '',
    onConfirm,
    onCancel
}) => {
    const { t } = useLanguage();
    const [inputValue, setInputValue] = useState(initialValue);
    // Al abrirse con otro valor inicial, se reinicia el campo (sin efecto aparte).
    const [lastInitial, setLastInitial] = useState(initialValue);
    if (isOpen && initialValue !== lastInitial) {
        setLastInitial(initialValue);
        setInputValue(initialValue);
    }

    const handleConfirm = (e) => {
        if (e) e.preventDefault();
        onConfirm(type === 'prompt' ? inputValue : true);
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onCancel}
            size="sm"
            title={title || (type === 'alert' ? t('alert') : t('confirm'))}
            footer={(
                <>
                    {type !== 'alert' && (
                        <Button variant="secondary" onClick={onCancel}>{t('cancel')}</Button>
                    )}
                    <Button variant="primary" onClick={handleConfirm}>{t('accept')}</Button>
                </>
            )}
        >
            <p className="confirm-modal__text">{message}</p>
            {type === 'prompt' && (
                <form onSubmit={handleConfirm} className="confirm-modal__form">
                    <input
                        autoFocus
                        type="text"
                        className="input-field"
                        value={inputValue}
                        onChange={(e) => setInputValue(e.target.value)}
                    />
                </form>
            )}
        </Modal>
    );
};

export default ConfirmModal;
