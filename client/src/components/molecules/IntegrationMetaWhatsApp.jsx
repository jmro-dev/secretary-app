import React from 'react';
import Button from '../atoms/Button';
import ConfigField from '../molecules/ConfigField';
import Icon from '../atoms/Icon';

/**
 * IntegrationMetaWhatsApp Molecule.
 * Handles the configuration of Meta Business WhatsApp API credentials.
 */
const IntegrationMetaWhatsApp = ({ settings, updateSetting, onTestMeta, loading, isAuthorized }) => {
    return (
        <div className="config-section">
            <div className="config-section__header">
                <span className="config-section__icon"><Icon name="CHAT" size="lg" /></span>
                <h3 className="config-section__title">Meta Business (WhatsApp API)</h3>
            </div>

            <div className="config-section__body">
                <p className="config-field__hint" style={{ marginBottom: '1.5rem' }}>
                    Configure las credenciales de WhatsApp Cloud API.
                </p>

                <ConfigField
                    id="meta-phone-id"
                    label="Phone Number ID"
                    value={settings.meta_phone_number_id || ''}
                    onChange={(e) => updateSetting('meta_phone_number_id', e.target.value)}
                    disabled={!isAuthorized}
                    className="font-mono text-sm"
                />

                <ConfigField
                    id="meta-token"
                    label="Access Token"
                    type="password"
                    value={settings.meta_access_token || ''}
                    onChange={(e) => updateSetting('meta_access_token', e.target.value)}
                    placeholder={settings.meta_access_token === 'MASKED_PRESENT' ? '•••••••• (Guardado)' : 'Pegar Token aquí...'}
                    disabled={!isAuthorized}
                    className="font-mono text-sm"
                />

                <div className="config-actions">
                    <Button
                        onClick={onTestMeta}
                        disabled={loading || !settings.meta_phone_number_id}
                        icon={<Icon name="SCIENCE" size="sm" />}
                    >
                        Probar Conexión
                    </Button>
                    <Button
                        variant="secondary"
                        onClick={() => window.open('https://developers.facebook.com/apps/', '_blank')}
                        icon={<Icon name="BUILD" size="sm" />}
                    >
                        Setup Guide
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default IntegrationMetaWhatsApp;
