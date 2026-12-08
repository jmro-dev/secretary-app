import React from 'react';
import Button from '../atoms/Button';
import ConfigField from '../molecules/ConfigField';
import StatusIndicator from '../atoms/StatusIndicator';
import Alert from '../atoms/Alert';
import Icon from '../atoms/Icon';

/**
 * IntegrationRemoteAccess Molecule.
 * Manages remote access methods including Cloudflare Tunnel and DuckDNS.
 */
const IntegrationRemoteAccess = ({ settings, updateSetting, onRefreshTunnel, loading, isAuthorized }) => {
    const method = settings.remote_access_method || 'none';

    return (
        <div className="config-section">
            <div className="config-section__header">
                <span className="config-section__icon"><Icon name="LANGUAGE" size="lg" /></span>
                <h3 className="config-section__title">Acceso Remoto (Internet)</h3>
            </div>

            <div className="config-section__body">
                <p className="config-field__hint" style={{ marginBottom: '1.5rem' }}>
                    Elija cómo desea acceder a la aplicación cuando no esté en el consultorio.
                </p>

                <div className="config-field">
                    <label className="config-field__label">Método de Acceso</label>
                    <select
                        className="input-field"
                        value={method}
                        onChange={(e) => updateSetting('remote_access_method', e.target.value)}
                        disabled={!isAuthorized}
                    >
                        <option value="duckdns">DuckDNS (Requiere configuración de Router / Port Forwarding)</option>
                        <option value="none">Deshabilitado (Solo acceso local)</option>
                    </select>
                </div>

                <div className="config-section__divider"></div>



                {method === 'duckdns' && (
                    <div className="animate-fadeIn">
                        <div className="config-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                            <ConfigField
                                id="duckdns-domain"
                                label="Subdominio DuckDNS"
                                value={settings.duckdns_domain || ''}
                                onChange={(e) => updateSetting('duckdns_domain', e.target.value)}
                                placeholder="ej: mi-consultorio"
                                hint="No incluya '.duckdns.org'"
                                disabled={!isAuthorized}
                            />
                            <ConfigField
                                id="duckdns-token"
                                label="Token de DuckDNS"
                                type="password"
                                value={settings.duckdns_token || ''}
                                onChange={(e) => updateSetting('duckdns_token', e.target.value)}
                                placeholder={settings.duckdns_token === 'MASKED_PRESENT' ? '••••••••' : 'Pegar token...'}
                                disabled={!isAuthorized}
                            />
                        </div>

                        <div className="config-flex config-flex--gap-2" style={{ marginTop: '1rem', alignItems: 'center' }}>
                            <div className="config-url-display" style={{ flex: 1, margin: 0 }}>
                                URL: {settings.duckdns_domain ? `http://${settings.duckdns_domain}.duckdns.org` : 'Configure su dominio'}
                            </div>
                            <Button
                                size="sm"
                                variant="secondary"
                                onClick={onRefreshTunnel}
                                disabled={loading || !settings.duckdns_domain || !settings.duckdns_token}
                                icon={<Icon name="SYNC" size="sm" />}
                            >
                                Renovar IP
                            </Button>
                        </div>

                        <div className="config-section__divider"></div>

                        <div className="config-guide">
                            <h4 style={{ marginBottom: '0.75rem', color: 'var(--gray-800)' }}><Icon name="MENU_BOOK" size="sm" /> Guía de Configuración DuckDNS</h4>
                            <ol className="config-guide__list" style={{ paddingLeft: '1.25rem', fontSize: '0.875rem', color: 'var(--gray-600)', lineHeight: '1.6' }}>
                                <li>Registre un subdominio gratuito en <a href="https://www.duckdns.org" target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">duckdns.org</a>.</li>
                                <li>Copie el <b>Token</b> y el <b>Subdominio</b> en los campos de arriba.</li>
                                <li>Lo más importante: Debe configurar el <b>Port Forwarding</b> en su Router.</li>
                                <li>Reenvíe el puerto externo <b>80</b> (o el que prefiera) a la IP local del servidor en el puerto <b>5173</b> (Dev) o <b>3001</b> (Prod).</li>
                                <li>Asegúrese de que el servidor tenga una IP local fija (estática).</li>
                            </ol>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default IntegrationRemoteAccess;
