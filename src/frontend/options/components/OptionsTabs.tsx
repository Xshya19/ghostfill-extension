// Options Settings Tabs Component Collection
// Merged: GeneralTab, PasswordTab, EmailTab, AutomationTab, PrivacyTab, AdvancedTab, AboutTab, ProviderHealthMeter

import {
  Palette,
  Bell,
  Save,
  Lock,
  Zap,
  Keyboard,
  AlertTriangle,
  Info,
  Database,
  Check,
  Inbox,
  Mail,
  X,
  ExternalLink,
} from 'lucide-react';
import React, { useState, useEffect, useRef } from 'react';

import { IS_GMAIL_ENABLED } from '../../../config/buildProfile';
import { storageService } from '../../../services/storageService';
import { UserSettings } from '../../../types/storage.types';
import { APP_VERSION } from '../../../utils/core';
import { requestCustomEndpointPermission } from '../../../utils/customEndpoint';
import {
  checkExtensionUpdate,
  EXTENSION_RELEASES_URL,
  type ExtensionUpdate,
} from '../../../utils/extensionUpdate';
import { createLogger } from '../../../utils/logger';
import {
  MAX_SETTINGS_IMPORT_BYTES,
  normalizeImportedSettings,
} from '../../../utils/settingsImport';
import { t } from '../../i18n';
import { GmailLogo } from '../../popup/components/ProviderLogos';
import { GhostLogo } from '../../popup/components/SharedComponents';
import { Button } from '../../ui';

import { CustomSelect, SettingsSection, ToggleSwitch } from './OptionsUI';

const log = createLogger('OptionsTabs');
const GMAIL_CLIENT_ID_PATTERN = /^[a-z0-9-]+\.apps\.googleusercontent\.com$/i;
const SAVE_FEEDBACK_MS = 1800;

// Single source of truth for the preferred-service picker. Brand names stay
// untranslated; the short taglines next to them are localized through the
// emailService* keys. Exported ids feed OptionsApp's validation before saving
// (a service the backend zod enum doesn't know would otherwise fail as
// "backend rejected").
export const EMAIL_SERVICE_IDS = [
  'driftz',
  'catchmail',
  'throwawaymail',
  'mailtm',
  'tempmailplus',
  'maildrop',
  'guerrilla',
  'yopmail',
  'mailgw',
  'mailinator',
  'custom',
] as const;

export type EmailServiceId = (typeof EMAIL_SERVICE_IDS)[number];

const EMAIL_SERVICE_BRAND_NAMES: Readonly<Record<EmailServiceId, string>> = {
  driftz: 'Driftz.net',
  catchmail: 'CatchMail.io',
  throwawaymail: 'Throwawaymail.app',
  mailtm: 'Mail.tm',
  tempmailplus: 'Tempmail.plus',
  maildrop: 'Maildrop.cc',
  guerrilla: 'Guerrilla Mail',
  yopmail: 'YOPmail',
  mailgw: 'Mail.gw',
  mailinator: 'Mailinator',
  custom: 'Custom',
};

const EMAIL_SERVICE_PICKER_LABEL_KEYS: Readonly<Record<EmailServiceId, string>> = {
  driftz: 'emailServiceDriftz',
  catchmail: 'emailServiceCatchmail',
  throwawaymail: 'emailServiceThrowawaymail',
  mailtm: 'emailServiceMailTm',
  tempmailplus: 'emailServiceTempmailPlus',
  maildrop: 'emailServiceMaildrop',
  guerrilla: 'emailServiceGuerrilla',
  yopmail: 'emailServiceYopmail',
  mailgw: 'emailServiceMailGw',
  mailinator: 'emailServiceMailinator',
  custom: 'emailServiceCustom',
};

export interface EmailServiceOption {
  value: string;
  label: string;
}

/** Localized picker options (brands stay as-is; taglines are translated). */
export const getEmailServiceOptions = (): EmailServiceOption[] =>
  EMAIL_SERVICE_IDS.map((value) => ({
    value,
    label: t(EMAIL_SERVICE_PICKER_LABEL_KEYS[value]),
  }));

/** Localized plain name for health pills; brands stay as-is. */
export const getEmailServiceLabel = (service: string): string =>
  service.toLowerCase() === 'custom'
    ? t('emailServiceCustomPlain')
    : (EMAIL_SERVICE_BRAND_NAMES[service.toLowerCase() as EmailServiceId] ?? service);

const HEALTH_PROVIDER_NAMES = new Set<string>(EMAIL_SERVICE_IDS);

// ─── Provider Health Meter Component ──────────────────────────────────────────
interface ProviderHealthStatus {
  name: string;
  successRate: number;
  consecutiveFailures: number;
  avgResponseTime: number;
  circuitOpen: boolean;
}

export const ProviderHealthMeter: React.FC = () => {
  const [healthData, setHealthData] = useState<ProviderHealthStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const fetchHealth = () => {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        try {
          chrome.runtime.sendMessage({ action: 'GET_PROVIDER_HEALTH' }, (res) => {
            if (!isMounted) {
              return;
            }
            if (chrome.runtime.lastError) {
              setError(chrome.runtime.lastError.message ?? t('unableToReachServiceWorker'));
              setHealthData([]);
            } else if (res && res.success && Array.isArray(res.health)) {
              setHealthData(res.health);
              setError(null);
            } else {
              setError(t('healthNoProviderData'));
            }
            setLoading(false);
          });
        } catch (e) {
          if (!isMounted) {
            return;
          }
          setError(e instanceof Error ? e.message : t('unknownError'));
          setLoading(false);
        }
      } else {
        setError(t('serviceWorkerUnavailable'));
        setLoading(false);
      }
    };

    fetchHealth();
    const interval = setInterval(() => {
      if (document.hidden) {
        return;
      }
      fetchHealth();
    }, 10000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  if (loading) {
    return (
      <div
        className="provider-health-meter"
        role="status"
        aria-label={t('loadingProviderHealth')}
        aria-busy="true"
      >
        <h3 className="health-title">{t('providerHealthTitle')}</h3>
        <div className="health-grid">
          {[0, 1, 2].map((i) => (
            <div key={i} className="health-pill-card">
              <span className="about-skeleton-row" style={{ width: '60%' }} />
              <span className="about-skeleton-row" style={{ width: '30%' }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // A missing health report is an empty state, not a failure: the service
  // worker simply hasn't recorded a call yet on a fresh profile. Only a real
  // transport error earns the red treatment — and it keeps its message
  // instead of collapsing into the empty text.
  if (error && healthData.length === 0) {
    return (
      <div className="provider-health-meter">
        <h3 className="health-title">{t('providerHealthTitle')}</h3>
        <p className="health-empty" role="alert">
          {t('healthLoadFailed', [error])}
        </p>
      </div>
    );
  }

  if (healthData.length === 0) {
    return (
      <div className="provider-health-meter">
        <h3 className="health-title">{t('providerHealthTitle')}</h3>
        <div className="health-grid">
          {EMAIL_SERVICE_IDS.map((value) => (
            <div key={value} className="health-pill-card" title={t('healthNoCallsRecorded')}>
              <div className="health-provider-info">
                <span className="health-provider-name">{getEmailServiceLabel(value)}</span>
                <span className="health-status-label health-status-unknown">
                  {t('healthNotChecked')}
                </span>
              </div>
              <div className="health-status-group">
                <span className="health-percent">—</span>
                <span className="health-dot health-status-unknown" aria-hidden="true" />
              </div>
            </div>
          ))}
        </div>
        <p className="health-hint">{t('healthHintGenerateEmail')}</p>
      </div>
    );
  }

  return (
    <div className="provider-health-meter">
      <h3 className="health-title">{t('providerHealthTitle')}</h3>
      <div className="health-grid">
        {healthData
          .filter((h) => HEALTH_PROVIDER_NAMES.has(h.name))
          .map((h) => {
            const pct = Math.round(h.successRate * 100);
            const isWarning =
              (h.successRate <= 0.7 && h.successRate > 0 && !h.circuitOpen) ||
              h.consecutiveFailures > 0;
            const isDead = h.circuitOpen || h.successRate === 0;

            let statusClass = 'health-status-good';
            let statusText = t('healthHealthy');
            if (isDead) {
              statusClass = 'health-status-dead';
              statusText = h.circuitOpen ? t('healthCoolingDown') : t('healthOffline');
            } else if (isWarning) {
              statusClass = 'health-status-warning';
              statusText = t('healthDegraded');
            }

            const ms = Math.round(h.avgResponseTime);
            const detail =
              t('healthDetail', [
                getEmailServiceLabel(h.name),
                statusText,
                String(pct),
                String(ms),
              ]) +
              (h.consecutiveFailures > 0
                ? ` · ${
                    h.consecutiveFailures === 1
                      ? t('healthFailureOne', [String(h.consecutiveFailures)])
                      : t('healthFailureMany', [String(h.consecutiveFailures)])
                  }`
                : '');

            return (
              <div key={h.name} className="health-pill-card" title={detail}>
                <div className="health-provider-info">
                  <span className="health-provider-name" title={h.name}>
                    {getEmailServiceLabel(h.name)}
                  </span>
                  <span className={`health-status-label ${statusClass}`}>{statusText}</span>
                </div>
                <div className="health-status-group">
                  <span className="health-percent" aria-label={detail}>
                    {pct}% · {ms}ms
                  </span>
                  <span className={`health-dot ${statusClass}`} aria-hidden="true" />
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
};

// ─── General Tab Component ───────────────────────────────────────────────────
interface GeneralTabProps {
  settings: UserSettings;
  onSettingChange: (key: keyof UserSettings, value: UserSettings[keyof UserSettings]) => void;
}

export const GeneralTab: React.FC<GeneralTabProps> = ({ settings, onSettingChange }) => {
  const [tutorialReplayStatus, setTutorialReplayStatus] = useState<'idle' | 'success' | 'error'>(
    'idle'
  );
  const tutorialReplayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (tutorialReplayTimerRef.current) {
        clearTimeout(tutorialReplayTimerRef.current);
      }
    },
    []
  );

  const replayOnboarding = async (): Promise<void> => {
    setTutorialReplayStatus('idle');
    try {
      if (typeof chrome === 'undefined' || !chrome.storage?.local?.set) {
        throw new Error('Extension storage is unavailable');
      }
      await chrome.storage.local.set({ hasSeenOnboarding: false });
      setTutorialReplayStatus('success');
    } catch (error) {
      log.error('Failed to enable onboarding replay', error);
      setTutorialReplayStatus('error');
    }
    if (tutorialReplayTimerRef.current) {
      clearTimeout(tutorialReplayTimerRef.current);
    }
    tutorialReplayTimerRef.current = setTimeout(() => setTutorialReplayStatus('idle'), 4000);
  };

  return (
    <div>
      <SettingsSection id="appearance" title={t('appearanceSection')} icon={<Palette size={18} />}>
        <div className="setting-item">
          <div className="setting-info">
            <label id="dark-mode-label" htmlFor="dark-mode">
              {t('darkMode')}
            </label>
            <p>{t('darkModeDescription')}</p>
          </div>
          <CustomSelect
            id="dark-mode"
            ariaLabel={t('darkMode')}
            ariaDescribedBy="dark-mode-description"
            value={String(settings.darkMode)}
            onChange={(val) =>
              onSettingChange('darkMode', val === 'system' ? 'system' : val === 'true')
            }
            options={[
              { value: 'system', label: t('themeSystem') },
              { value: 'false', label: t('themeLight') },
              { value: 'true', label: t('themeDark') },
            ]}
          />
          <span id="dark-mode-description" className="sr-only">
            {t('darkModeAriaDescription')}
          </span>
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label id="show-floating-button-label" htmlFor="show-floating-button">
              {t('floatingButton')}
            </label>
            <p>{t('floatingButtonDescription')}</p>
          </div>
          <ToggleSwitch
            id="show-floating-button"
            checked={settings.showFloatingButton}
            onChange={(checked) => onSettingChange('showFloatingButton', checked)}
            ariaLabel={t('floatingButtonAriaLabel')}
            ariaLabelledBy="show-floating-button-label"
          />
        </div>

        {/*
          Button-position picker REMOVED (was here): the floating button is
          field-anchored by SmartPositioner (content/floatingButton.ts) — it
          docks to the focused input, so a global Right/Left side has no
          meaning and the control was a no-op. The stored
          `floatingButtonPosition` key is retained in types + validation for
          backward compat with existing profiles.
        */}
      </SettingsSection>

      <SettingsSection
        id="notifications"
        title={t('notificationsSection')}
        icon={<Bell size={18} />}
      >
        <div className="setting-item">
          <div className="setting-info">
            <label id="notifications-label" htmlFor="notifications-toggle">
              {t('desktopNotifications')}
            </label>
            <p>{t('desktopNotificationsDescription')}</p>
          </div>
          <ToggleSwitch
            id="notifications-toggle"
            checked={settings.notifications}
            onChange={(checked) => onSettingChange('notifications', checked)}
            ariaLabel={t('desktopNotificationsAriaLabel')}
            ariaLabelledBy="notifications-label"
          />
        </div>
      </SettingsSection>

      <SettingsSection id="app-data" title={t('appDataSection')} icon={<Save size={18} />}>
        <div className="setting-item setting-item-col">
          <div className="setting-info setting-info-mb-8">
            <label>{t('applicationTutorial')}</label>
            <p>{t('applicationTutorialDescription')}</p>
          </div>
          <div className="tutorial-replay-row">
            <Button size="sm" type="button" onClick={() => void replayOnboarding()}>
              {t('replayOnboarding')}
            </Button>
            <span
              className={`tutorial-replay-status${tutorialReplayStatus === 'error' ? ' is-error' : ''}`}
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              {tutorialReplayStatus === 'success'
                ? t('tutorialReplayComplete')
                : tutorialReplayStatus === 'error'
                  ? t('tutorialReplayFailed')
                  : ''}
            </span>
          </div>
        </div>
      </SettingsSection>
    </div>
  );
};

// ─── Password Tab Component ──────────────────────────────────────────────────
interface PasswordTabProps {
  settings: UserSettings;
  onPasswordDefaultChange: (
    key: keyof UserSettings['passwordDefaults'],
    value: UserSettings['passwordDefaults'][keyof UserSettings['passwordDefaults']]
  ) => void;
  fieldHasError: (field: string) => boolean;
  getFieldError: (field: string) => string | undefined;
  onFieldBlur: (field: string) => void;
}

export const PasswordTab: React.FC<PasswordTabProps> = ({
  settings,
  onPasswordDefaultChange,
  fieldHasError,
  getFieldError,
  onFieldBlur,
}) => {
  const hasCharacterType =
    settings.passwordDefaults.uppercase ||
    settings.passwordDefaults.lowercase ||
    settings.passwordDefaults.numbers ||
    settings.passwordDefaults.symbols;

  return (
    <div>
      <SettingsSection
        id="password-defaults"
        title={t('passwordDefaultsSection')}
        icon={<Lock size={18} />}
      >
        <div className="setting-item">
          <div className="setting-info">
            <label htmlFor="password-length">{t('defaultLength')}</label>
            <p>{t('defaultLengthDescription')}</p>
          </div>
          <input
            id="password-length"
            type="number"
            min="8"
            max="128"
            value={
              Number.isFinite(settings.passwordDefaults.length)
                ? settings.passwordDefaults.length
                : ''
            }
            onChange={(e) =>
              onPasswordDefaultChange(
                'length',
                e.target.value.trim() === '' ? Number.NaN : Number(e.target.value)
              )
            }
            onBlur={() => onFieldBlur('passwordDefaults.length')}
            aria-invalid={fieldHasError('passwordDefaults.length')}
            aria-describedby={
              fieldHasError('passwordDefaults.length')
                ? 'password-length-error'
                : 'password-length-desc'
            }
          />
          <span id="password-length-desc" className="sr-only">
            {t('defaultLengthAriaDescription')}
          </span>
          {fieldHasError('passwordDefaults.length') && (
            <span id="password-length-error" className="field-error" role="alert">
              {getFieldError('passwordDefaults.length')}
            </span>
          )}
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label id="uppercase-label" htmlFor="password-uppercase">
              {t('uppercaseLetters')}
            </label>
            <p>{t('uppercaseLettersDescription')}</p>
          </div>
          <ToggleSwitch
            id="password-uppercase"
            checked={settings.passwordDefaults.uppercase}
            onChange={(checked) => onPasswordDefaultChange('uppercase', checked)}
            ariaLabel={t('uppercaseLettersAriaLabel')}
            ariaLabelledBy="uppercase-label"
          />
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label id="lowercase-label" htmlFor="password-lowercase">
              {t('lowercaseLetters')}
            </label>
            <p>{t('lowercaseLettersDescription')}</p>
          </div>
          <ToggleSwitch
            id="password-lowercase"
            checked={settings.passwordDefaults.lowercase}
            onChange={(checked) => onPasswordDefaultChange('lowercase', checked)}
            ariaLabel={t('lowercaseLettersAriaLabel')}
            ariaLabelledBy="lowercase-label"
          />
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label id="numbers-label" htmlFor="password-numbers">
              {t('numbers')}
            </label>
            <p>{t('numbersDescription')}</p>
          </div>
          <ToggleSwitch
            id="password-numbers"
            checked={settings.passwordDefaults.numbers}
            onChange={(checked) => onPasswordDefaultChange('numbers', checked)}
            ariaLabel={t('numbersAriaLabel')}
            ariaLabelledBy="numbers-label"
          />
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label id="symbols-label" htmlFor="password-symbols">
              {t('symbols')}
            </label>
            <p>{t('symbolsDescription')}</p>
          </div>
          <ToggleSwitch
            id="password-symbols"
            checked={settings.passwordDefaults.symbols}
            onChange={(checked) => onPasswordDefaultChange('symbols', checked)}
            ariaLabel={t('symbolsAriaLabel')}
            ariaLabelledBy="symbols-label"
          />
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label id="exclude-ambiguous-label" htmlFor="password-exclude-ambiguous">
              {t('excludeAmbiguous')}
            </label>
            <p>{t('excludeAmbiguousDescription')}</p>
          </div>
          <ToggleSwitch
            id="password-exclude-ambiguous"
            checked={settings.passwordDefaults.excludeAmbiguous}
            onChange={(checked) => onPasswordDefaultChange('excludeAmbiguous', checked)}
            ariaLabel={t('excludeAmbiguousAriaLabel')}
            ariaLabelledBy="exclude-ambiguous-label"
          />
        </div>
        {!hasCharacterType && (
          <p
            className="password-character-error"
            id="password-character-error"
            role="alert"
            tabIndex={-1}
          >
            {t('passwordCharacterTypeRequired')}
          </p>
        )}
      </SettingsSection>
    </div>
  );
};

// ─── Email Tab Component ─────────────────────────────────────────────────────
interface EmailTabProps {
  settings: UserSettings;
  onSettingChange: (key: keyof UserSettings, value: UserSettings[keyof UserSettings]) => void;
  sessionSecrets: { customDomainKey: string };
  onSessionSecretChange: (key: 'customDomainKey', value: string) => void;
  customDomainKeyError?: string | undefined;
  fieldHasError: (field: string) => boolean;
  getFieldError: (field: string) => string | undefined;
  onFieldBlur: (field: string) => void;
}

export const EmailTab: React.FC<EmailTabProps> = ({
  settings,
  onSettingChange,
  sessionSecrets,
  onSessionSecretChange,
  customDomainKeyError,
  fieldHasError,
  getFieldError,
  onFieldBlur,
}) => {
  const [gmailClientId, setGmailClientId] = useState('');
  const [savedGmailClientId, setSavedGmailClientId] = useState('');
  const [endpointAccess, setEndpointAccess] = useState<{
    endpoint: string;
    message: string;
  } | null>(null);
  const allowEndpointAccess = async (): Promise<void> => {
    const endpoint = settings.customDomainUrl?.trim() ?? '';
    try {
      const granted = await requestCustomEndpointPermission(endpoint);
      setEndpointAccess({
        endpoint,
        message: granted ? t('endpointAccessAllowed') : t('endpointAccessDenied'),
      });
    } catch (error) {
      setEndpointAccess({
        endpoint,
        message: error instanceof Error ? error.message : t('endpointAccessFailed'),
      });
    }
  };
  const [gmailClientIdError, setGmailClientIdError] = useState<string | null>(null);
  const [gmailClientIdSaveStatus, setGmailClientIdSaveStatus] = useState<
    'idle' | 'saving' | 'saved'
  >('idle');
  const gmailSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    void storageService
      .get('gmailClientId')
      .then((value) => {
        if (!cancelled) {
          const loaded = typeof value === 'string' ? value : '';
          setGmailClientId(loaded);
          setSavedGmailClientId(loaded);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      if (gmailSaveTimerRef.current !== null) {
        window.clearTimeout(gmailSaveTimerRef.current);
      }
    };
  }, []);

  const saveGmailClientId = async (): Promise<void> => {
    const nextClientId = gmailClientId.trim();
    setGmailClientIdError(null);

    if (nextClientId && !GMAIL_CLIENT_ID_PATTERN.test(nextClientId)) {
      setGmailClientIdError(t('gmailClientIdInvalid'));
      return;
    }

    setGmailClientIdSaveStatus('saving');
    try {
      await storageService.set('gmailClientId', nextClientId);
      setGmailClientId(nextClientId);
      setSavedGmailClientId(nextClientId);
      setGmailClientIdSaveStatus('saved');
      if (gmailSaveTimerRef.current !== null) {
        window.clearTimeout(gmailSaveTimerRef.current);
      }
      gmailSaveTimerRef.current = window.setTimeout(
        () => setGmailClientIdSaveStatus('idle'),
        SAVE_FEEDBACK_MS
      );
    } catch {
      setGmailClientIdSaveStatus('idle');
      setGmailClientIdError(t('gmailClientIdSaveFailed'));
    }
  };

  return (
    <div>
      <SettingsSection
        id="email-service"
        title={t('emailServiceSection')}
        icon={<Mail size={18} />}
      >
        <div className="setting-item">
          <div className="setting-info">
            <label
              id="preferred-email-service-label"
              htmlFor="preferred-email-service"
              className="fs-15-fw-600"
            >
              {t('preferredEmailService')}
            </label>
            <p>{t('preferredEmailServiceDescription')}</p>
            {settings.preferredEmailService === 'driftz' && (
              <p>
                {t('driftzNotePart1')} <strong>bbjbinin.mn</strong> {t('driftzNotePart2')}
              </p>
            )}
          </div>
          <div className="email-service-select">
            <CustomSelect
              id="preferred-email-service"
              ariaLabel={t('preferredEmailService')}
              ariaDescribedBy={
                fieldHasError('preferredEmailService') ? 'preferred-email-service-error' : undefined
              }
              ariaInvalid={fieldHasError('preferredEmailService')}
              value={settings.preferredEmailService}
              onChange={(val) =>
                onSettingChange(
                  'preferredEmailService',
                  val as UserSettings['preferredEmailService']
                )
              }
              options={getEmailServiceOptions()}
            />
          </div>
          {fieldHasError('preferredEmailService') && (
            <span id="preferred-email-service-error" className="field-error" role="alert">
              {getFieldError('preferredEmailService')}
            </span>
          )}
        </div>

        <ProviderHealthMeter />

        {settings.preferredEmailService === 'custom' && (
          <div
            className="custom-domain-container"
            role="group"
            aria-label={t('customDomainSettingsAriaLabel')}
          >
            <div className="setting-item vertical-group">
              <div className="setting-info w-full">
                <label htmlFor="custom-domain">{t('customEmailDomain')}</label>
              </div>
              <input
                id="custom-domain"
                type="text"
                spellCheck={false}
                placeholder={t('customEmailDomainPlaceholder')}
                value={settings.customDomain || ''}
                onChange={(e) => onSettingChange('customDomain', e.target.value)}
                onBlur={() => onFieldBlur('customDomain')}
                aria-invalid={fieldHasError('customDomain')}
                aria-describedby={fieldHasError('customDomain') ? 'custom-domain-error' : undefined}
              />
              {fieldHasError('customDomain') && (
                <span id="custom-domain-error" className="field-error" role="alert">
                  {getFieldError('customDomain')}
                </span>
              )}
            </div>

            <div className="setting-item vertical-group">
              <div className="setting-info w-full">
                <label htmlFor="custom-domain-url">{t('apiEndpointLabel')}</label>
              </div>
              <input
                id="custom-domain-url"
                type="url"
                spellCheck={false}
                placeholder="https://my-worker.workers.dev/api"
                value={settings.customDomainUrl || ''}
                onChange={(e) => onSettingChange('customDomainUrl', e.target.value)}
                onBlur={() => onFieldBlur('customDomainUrl')}
                aria-invalid={fieldHasError('customDomainUrl')}
                aria-describedby={
                  fieldHasError('customDomainUrl') ? 'custom-domain-url-error' : undefined
                }
              />
              {fieldHasError('customDomainUrl') && (
                <span id="custom-domain-url-error" className="field-error" role="alert">
                  {getFieldError('customDomainUrl')}
                </span>
              )}
              <p className="setting-description">{t('customEndpointAllowHint')}</p>
              <div className="endpoint-access-row">
                <Button
                  size="sm"
                  type="button"
                  disabled={!settings.customDomainUrl?.trim()}
                  onClick={() => void allowEndpointAccess()}
                >
                  {t('allowEndpointAccess')}
                </Button>
                <span className="endpoint-access-status" role="status" aria-live="polite">
                  {endpointAccess && endpointAccess.endpoint === settings.customDomainUrl?.trim()
                    ? endpointAccess.message
                    : ''}
                </span>
              </div>
            </div>

            <div className="setting-item vertical-group">
              <div className="setting-info w-full">
                <label htmlFor="custom-domain-key">
                  {t('apiKeyLabel')}
                  <span id="custom-domain-key-note" className="security-note">
                    {t('apiKeySecurityNote')}
                  </span>
                </label>
              </div>
              <input
                id="custom-domain-key"
                type="password"
                spellCheck={false}
                placeholder={t('secretTokenPlaceholder')}
                value={sessionSecrets.customDomainKey}
                onChange={(e) => onSessionSecretChange('customDomainKey', e.target.value)}
                aria-invalid={Boolean(customDomainKeyError)}
                aria-describedby={
                  customDomainKeyError ? 'custom-domain-key-error' : 'custom-domain-key-note'
                }
                autoComplete="off"
              />
              {customDomainKeyError && (
                <span id="custom-domain-key-error" className="field-error" role="alert">
                  {customDomainKeyError}
                </span>
              )}
            </div>
          </div>
        )}
      </SettingsSection>

      {IS_GMAIL_ENABLED && (
        <SettingsSection
          id="gmail-oauth"
          title={t('gmailOauthSection')}
          icon={<GmailLogo size={18} />}
        >
          <div className="setting-item vertical-group">
            <div className="setting-info w-full">
              <label htmlFor="gmail-client-id" className="fs-15-fw-600">
                {t('oauthClientId')}
                <span
                  className={`client-id-status-badge ${savedGmailClientId ? 'client-id-status-badge--configured' : 'client-id-status-badge--none'}`}
                >
                  {savedGmailClientId ? t('clientIdConfigured') : t('clientIdNotConfigured')}
                </span>
                {gmailClientId.trim() !== savedGmailClientId && (
                  <span className="client-id-status-badge">{t('gmailClientIdUnsaved')}</span>
                )}
              </label>
              <p>{t('gmailClientIdHint')}</p>
            </div>
            <input
              id="gmail-client-id"
              type="text"
              inputMode="text"
              spellCheck={false}
              autoComplete="off"
              placeholder="1234567890-example.apps.googleusercontent.com"
              value={gmailClientId}
              onChange={(e) => {
                setGmailClientId(e.target.value);
                setGmailClientIdError(null);
                setGmailClientIdSaveStatus('idle');
              }}
              aria-invalid={!!gmailClientIdError}
              aria-describedby={gmailClientIdError ? 'gmail-client-id-error' : undefined}
            />
            {gmailClientIdError && (
              <span id="gmail-client-id-error" className="field-error" role="alert">
                {gmailClientIdError}
              </span>
            )}
            <div className="gmail-client-id-actions">
              <Button
                type="button"
                variant="primary"
                size="sm"
                className={
                  gmailClientIdSaveStatus === 'saving'
                    ? 'save-btn--saving'
                    : gmailClientIdSaveStatus === 'saved'
                      ? 'save-btn--saved'
                      : ''
                }
                onClick={() => void saveGmailClientId()}
                disabled={gmailClientIdSaveStatus === 'saving'}
              >
                {gmailClientIdSaveStatus === 'saved' ? <Check size={16} /> : <Save size={16} />}
                <span>
                  {gmailClientIdSaveStatus === 'saved' ? t('saveStateSaved') : t('saveAction')}
                </span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const prevDraft = gmailClientId;
                  setGmailClientId('');
                  setGmailClientIdError(null);
                  setGmailClientIdSaveStatus('saving');
                  void storageService
                    .set('gmailClientId', '')
                    .then(() => {
                      setSavedGmailClientId('');
                      setGmailClientIdSaveStatus('saved');
                      if (gmailSaveTimerRef.current !== null) {
                        window.clearTimeout(gmailSaveTimerRef.current);
                      }
                      gmailSaveTimerRef.current = window.setTimeout(
                        () => setGmailClientIdSaveStatus('idle'),
                        SAVE_FEEDBACK_MS
                      );
                    })
                    .catch(() => {
                      setGmailClientId(prevDraft);
                      setGmailClientIdSaveStatus('idle');
                      setGmailClientIdError(t('gmailClientIdClearFailed'));
                    });
                }}
                disabled={gmailClientIdSaveStatus === 'saving'}
              >
                <X size={16} />
                <span>{t('clearAction')}</span>
              </Button>
            </div>
          </div>
        </SettingsSection>
      )}

      <SettingsSection
        id="inbox-polling"
        title={t('inboxPollingSection')}
        icon={<Inbox size={18} />}
      >
        <div className="setting-item">
          <div className="setting-info">
            <label id="auto-check-label" htmlFor="auto-check-inbox">
              {t('autoCheckInbox')}
            </label>
            <p>{t('autoCheckInboxDescription')}</p>
          </div>
          <ToggleSwitch
            id="auto-check-inbox"
            checked={settings.autoCheckInbox}
            onChange={(checked) => onSettingChange('autoCheckInbox', checked)}
            ariaLabel={t('autoCheckInbox')}
            ariaLabelledBy="auto-check-label"
          />
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label htmlFor="check-interval">{t('checkInterval')}</label>
            <p>{t('checkIntervalDescription')}</p>
          </div>
          <input
            id="check-interval"
            type="number"
            min="3"
            max="60"
            value={
              Number.isFinite(settings.checkIntervalSeconds) ? settings.checkIntervalSeconds : ''
            }
            onChange={(e) =>
              onSettingChange(
                'checkIntervalSeconds',
                e.target.value.trim() === '' ? Number.NaN : Number(e.target.value)
              )
            }
            onBlur={() => onFieldBlur('checkIntervalSeconds')}
            aria-invalid={fieldHasError('checkIntervalSeconds')}
            aria-describedby={
              fieldHasError('checkIntervalSeconds') ? 'check-interval-error' : 'check-interval-desc'
            }
          />
          <span id="check-interval-desc" className="sr-only">
            {t('checkIntervalAriaDescription')}
          </span>
          {fieldHasError('checkIntervalSeconds') && (
            <span id="check-interval-error" className="field-error" role="alert">
              {getFieldError('checkIntervalSeconds')}
            </span>
          )}
        </div>
      </SettingsSection>
    </div>
  );
};

// ─── Automation Tab Component ────────────────────────────────────────────────
interface CommandInfo {
  name: string;
  shortcut: string;
  description: string;
}

interface AutomationTabProps {
  settings: UserSettings;
  onSettingChange: (key: keyof UserSettings, value: UserSettings[keyof UserSettings]) => void;
}

// Descriptions are intentionally empty: the Chrome-enumerated command
// description (manifest-provided, English) wins when available; otherwise the
// localized default renders via COMMAND_LABEL_KEYS below.
const FALLBACK_COMMANDS: CommandInfo[] = [
  { name: '_execute_action', shortcut: 'Alt+Shift+E', description: '' },
  { name: 'generate-email', shortcut: 'Alt+Shift+M', description: '' },
  { name: 'generate-password', shortcut: 'Alt+Shift+G', description: '' },
  { name: 'auto-fill', shortcut: 'Alt+Shift+F', description: '' },
];

const COMMAND_ORDER = ['_execute_action', 'generate-email', 'generate-password', 'auto-fill'];

const COMMAND_LABEL_KEYS: Record<string, string> = {
  _execute_action: 'shortcutOpenGhostFill',
  'generate-email': 'shortcutGenerateEmail',
  'generate-password': 'shortcutGeneratePassword',
  'auto-fill': 'shortcutAutofillForm',
};

export const AutomationTab: React.FC<AutomationTabProps> = ({ settings, onSettingChange }) => {
  const [commands, setCommands] = useState<CommandInfo[]>(FALLBACK_COMMANDS);

  useEffect(() => {
    let cancelled = false;
    if (typeof chrome === 'undefined' || typeof chrome.commands?.getAll !== 'function') {
      return () => {
        cancelled = true;
      };
    }

    void chrome.commands
      .getAll()
      .then((cmds) => {
        if (cancelled) {
          return;
        }
        const byName = new Map(cmds.map((c) => [c.name, c]));
        const ordered = COMMAND_ORDER.map((name) => {
          const info = byName.get(name);
          return {
            name,
            shortcut: info?.shortcut || t('notAssigned'),
            description: info?.description || '',
          } as CommandInfo;
        });
        setCommands(ordered);
      })
      .catch(() => {
        // The manifest defaults remain a complete, useful fallback if Chrome
        // cannot enumerate commands (for example in a standalone preview).
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <SettingsSection id="auto-fill" title={t('autofillSection')} icon={<Zap size={18} />}>
        <div className="setting-item">
          <div className="setting-info">
            <label id="auto-fill-otp-label" htmlFor="auto-fill-otp">
              {t('autofillOTP')}
            </label>
            <p>{t('autofillOTPDescription')}</p>
          </div>
          <ToggleSwitch
            id="auto-fill-otp"
            checked={settings.autoFillOTP}
            onChange={(checked) => onSettingChange('autoFillOTP', checked)}
            ariaLabel={t('autofillOTPAriaLabel')}
            ariaLabelledBy="auto-fill-otp-label"
          />
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label id="auto-confirm-links-label" htmlFor="auto-confirm-links">
              {t('autoOpenVerificationLinks')}
            </label>
            <p id="auto-confirm-links-description">{t('autoOpenVerificationLinksDescription')}</p>
            <span id="auto-confirm-links-risk-note" className="security-note">
              {t('autoConfirmLinksRiskNote')}
            </span>
          </div>
          <ToggleSwitch
            id="auto-confirm-links"
            checked={settings.autoConfirmLinks}
            onChange={(checked) => onSettingChange('autoConfirmLinks', checked)}
            ariaLabel={t('autoOpenVerificationLinksAriaLabel')}
            ariaLabelledBy="auto-confirm-links-label"
            ariaDescribedBy="auto-confirm-links-description auto-confirm-links-risk-note"
          />
        </div>
      </SettingsSection>

      <SettingsSection id="shortcuts" title={t('shortcutsSection')} icon={<Keyboard size={18} />}>
        <div className="setting-item">
          <div className="setting-info">
            <label id="keyboard-shortcuts-label" htmlFor="keyboard-shortcuts">
              {t('enableShortcuts')}
            </label>
            <p>{t('enableShortcutsDescription')}</p>
          </div>
          <ToggleSwitch
            id="keyboard-shortcuts"
            checked={settings.keyboardShortcuts}
            onChange={(checked) => onSettingChange('keyboardShortcuts', checked)}
            ariaLabel={t('enableShortcutsAriaLabel')}
            ariaLabelledBy="keyboard-shortcuts-label"
          />
        </div>

        <div
          className="shortcut-reference"
          role="group"
          aria-label={t('shortcutReferenceAriaLabel')}
        >
          <div className="shortcut-reference-header">
            <h3 className="shortcut-reference-title">{t('quickReference')}</h3>
            <Button
              size="sm"
              type="button"
              onClick={() => {
                if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
                  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
                }
              }}
            >
              {t('configureInChrome')}
            </Button>
          </div>
          <div className="shortcut-list">
            {commands.map((cmd) => {
              const chordParts = cmd.shortcut.includes('+')
                ? cmd.shortcut
                    .split('+')
                    .map((part) => part.trim())
                    .filter(Boolean)
                : null;
              return (
                <div className="shortcut-row" key={cmd.name}>
                  <span className="shortcut-action">
                    {cmd.description || t(COMMAND_LABEL_KEYS[cmd.name] ?? '') || cmd.name}
                  </span>
                  {chordParts ? (
                    <span className="shortcut-keys shortcut-keys-group">
                      {chordParts.map((part, partIdx) => (
                        <React.Fragment key={`${cmd.name}-${part}-${partIdx}`}>
                          {partIdx > 0 && (
                            <span className="shortcut-plus" aria-hidden="true">
                              +
                            </span>
                          )}
                          <kbd>{part}</kbd>
                        </React.Fragment>
                      ))}
                    </span>
                  ) : (
                    <kbd className="shortcut-keys">{cmd.shortcut}</kbd>
                  )}
                </div>
              );
            })}
          </div>
          <p className="shortcut-note">{t('customizeShortcutsNote')}</p>
        </div>
      </SettingsSection>
    </div>
  );
};

// ─── Privacy Tab Component ───────────────────────────────────────────────────
interface PrivacyTabProps {
  settings: UserSettings;
  onSettingChange: (key: keyof UserSettings, value: UserSettings[keyof UserSettings]) => void;
  fieldHasError: (field: string) => boolean;
  getFieldError: (field: string) => string | undefined;
  onFieldBlur: (field: string) => void;
}

export const PrivacyTab: React.FC<PrivacyTabProps> = ({
  settings,
  onSettingChange,
  fieldHasError,
  getFieldError,
  onFieldBlur,
}) => {
  return (
    <div>
      <SettingsSection id="history" title={t('historyDataSection')} icon={<Lock size={18} />}>
        <div className="setting-item">
          <div className="setting-info">
            <label id="save-history-label" htmlFor="save-history">
              {t('saveHistory')}
            </label>
            <p>{t('saveHistoryDescription')}</p>
          </div>
          <ToggleSwitch
            id="save-history"
            checked={settings.saveHistory}
            onChange={(checked) => onSettingChange('saveHistory', checked)}
            ariaLabel={t('saveHistoryAriaLabel')}
            ariaLabelledBy="save-history-label"
          />
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label htmlFor="history-retention">{t('historyRetention')}</label>
            <p>{t('historyRetentionDescription')}</p>
          </div>
          <input
            id="history-retention"
            type="number"
            min="1"
            max="365"
            value={
              Number.isFinite(settings.historyRetentionDays) ? settings.historyRetentionDays : ''
            }
            onChange={(e) =>
              onSettingChange(
                'historyRetentionDays',
                e.target.value.trim() === '' ? Number.NaN : Number(e.target.value)
              )
            }
            onBlur={() => onFieldBlur('historyRetentionDays')}
            aria-invalid={fieldHasError('historyRetentionDays')}
            aria-describedby={
              fieldHasError('historyRetentionDays')
                ? 'history-retention-error'
                : 'history-retention-desc'
            }
          />
          <span id="history-retention-desc" className="sr-only">
            {t('historyRetentionAriaDescription')}
          </span>
          {fieldHasError('historyRetentionDays') && (
            <span id="history-retention-error" className="field-error" role="alert">
              {getFieldError('historyRetentionDays')}
            </span>
          )}
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <label id="clear-on-close-label" htmlFor="clear-on-close">
              {t('clearOnClose')}
            </label>
            <p>{t('clearOnCloseDescription')}</p>
          </div>
          <ToggleSwitch
            id="clear-on-close"
            checked={settings.clearOnClose}
            onChange={(checked) => onSettingChange('clearOnClose', checked)}
            ariaLabel={t('clearOnCloseAriaLabel')}
            ariaLabelledBy="clear-on-close-label"
          />
        </div>
      </SettingsSection>
    </div>
  );
};

// ─── Advanced Tab Component ──────────────────────────────────────────────────
interface AdvancedTabProps {
  settings: UserSettings;
  onSettingChange: (key: keyof UserSettings, value: UserSettings[keyof UserSettings]) => void;
  onReset: () => void;
  onClearData: () => void;
  onSettingsImport: (imported: UserSettings) => void;
  onError?: (msg: string) => void;
}

export const AdvancedTab: React.FC<AdvancedTabProps> = ({
  settings,
  onSettingChange,
  onReset,
  onClearData,
  onSettingsImport,
  onError,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = () => {
    try {
      const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ghostfill-settings-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      log.error('Export failed:', err);
    }
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }

    if (file.size > MAX_SETTINGS_IMPORT_BYTES) {
      onError?.(t('settingsFileTooLarge'));
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const raw = event.target?.result;
        if (typeof raw !== 'string') {
          throw new Error('Settings file was not readable text');
        }
        const merged = normalizeImportedSettings(JSON.parse(raw));
        if (!merged) {
          throw new Error('Settings file must contain a JSON object');
        }

        onSettingsImport(merged);
      } catch (err) {
        log.error('Import failed:', err);
        if (onError) {
          onError(t('invalidSettingsFile'));
        } else {
          log.warn('Invalid settings file. Please select a valid GhostFill settings JSON.');
        }
      }
    };
    reader.onerror = () => {
      if (onError) {
        onError(t('settingsFileUnreadable'));
      } else {
        log.warn('GhostFill could not read that settings file.');
      }
    };
    reader.readAsText(file);

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div>
      <SettingsSection id="debugging" title={t('debuggingSection')} icon={<Info size={18} />}>
        <div className="setting-item">
          <div className="setting-info">
            <label id="debug-mode-label" htmlFor="debug-mode" className="fs-15-fw-600">
              {t('debugLogging')}
            </label>
            <p>{t('debugLoggingDescription')}</p>
            <p>{t('debugLoggingMaskedNote')}</p>
          </div>
          <ToggleSwitch
            id="debug-mode"
            checked={settings.debugMode}
            onChange={(value) => onSettingChange('debugMode', value)}
            ariaLabelledBy="debug-mode-label"
          />
        </div>
        <div className="setting-item vertical-group">
          <div className="setting-info w-full">
            <span className="fs-15-fw-600">{t('viewTheLogs')}</span>
            <p>
              {t('debugLogsInboxPart1')}
              <code>chrome://extensions</code>
              {t('debugLogsInboxPart2')}
              <strong>service worker</strong>
              {t('debugLogsInboxPart3')}
              <strong>Console</strong>.
            </p>
            <p>
              {t('debugLogsFieldPart1')}
              <strong>Console</strong>.
            </p>
            <p>
              {t('debugLogsFilterPart1')}
              <code>GhostFill</code>
              {t('debugLogsFilterPart2')}
              <strong>Preserve log</strong>
              {t('debugLogsFilterPart3')}
            </p>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection id="backup" title={t('backupRestoreSection')} icon={<Save size={18} />}>
        <div className="setting-item">
          <div className="setting-info">
            <span className="fs-15-fw-600">{t('exportSettings')}</span>
            <p>{t('exportSettingsDescription')}</p>
          </div>
          <Button size="sm" type="button" onClick={handleExport}>
            {t('exportAction')}
          </Button>
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <span className="fs-15-fw-600" id="import-settings-label">
              {t('importSettings')}
            </span>
            <p>{t('importSettingsDescription')}</p>
          </div>
          <button
            type="button"
            className="gf-btn gf-btn--sm import-btn"
            onClick={() => fileInputRef.current?.click()}
            aria-labelledby="import-settings-label"
          >
            {t('importAction')}
          </button>
          <input
            ref={fileInputRef}
            id="import-settings"
            type="file"
            accept=".json"
            onChange={handleImport}
            className="sr-only"
            aria-hidden="true"
            tabIndex={-1}
          />
        </div>
      </SettingsSection>

      <SettingsSection
        id="danger-zone"
        title={t('dangerZone')}
        icon={<AlertTriangle size={18} />}
        variant="danger"
      >
        <div className="setting-item">
          <div className="setting-info">
            <span className="fs-15-fw-600">{t('resetSettingsAction')}</span>
            <p>{t('resetSettingsDescription')}</p>
          </div>
          <Button
            size="sm"
            onClick={onReset}
            type="button"
            aria-label={t('resetAllSettingsAriaLabel')}
          >
            {t('resetLabel')}
          </Button>
        </div>

        <div className="setting-item">
          <div className="setting-info">
            <span className="fs-15-fw-600">{t('clearAllDataAction')}</span>
            <p>{t('deleteAllDataDescription')}</p>
          </div>
          <Button
            variant="danger"
            size="sm"
            onClick={onClearData}
            type="button"
            aria-label={t('clearAllStoredDataAriaLabel')}
          >
            {t('clearData')}
          </Button>
        </div>
      </SettingsSection>
    </div>
  );
};

// ─── About Tab Component ─────────────────────────────────────────────────────
interface AboutTabProps {
  onFlushSave?: () => Promise<void> | void;
}

export const AboutTab: React.FC<AboutTabProps> = ({ onFlushSave }) => {
  const version = APP_VERSION;
  const [storageUsage, setStorageUsage] = useState<{ used: number; quota: number } | null>(null);
  const [update, setUpdate] = useState<ExtensionUpdate | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [updateError, setUpdateError] = useState('');
  const updateRequest = useRef<AbortController | null>(null);

  useEffect(() => () => updateRequest.current?.abort(), []);

  /** Flush pending option saves before triggering an extension reload. */
  const handleReloadExtension = (): void => {
    if (reloading) {
      return;
    }
    if (!onFlushSave) {
      chrome.runtime?.reload?.();
      return;
    }
    setReloading(true);
    void Promise.resolve(onFlushSave())
      .catch((error) => {
        log.error('Failed to flush pending settings before reload', error);
      })
      .finally(() => {
        setReloading(false);
        chrome.runtime?.reload?.();
      });
  };

  const handleCheckUpdate = async () => {
    updateRequest.current?.abort();
    const controller = new AbortController();
    updateRequest.current = controller;
    setCheckingUpdate(true);
    setUpdateError('');
    setUpdate(null);
    try {
      const result = await checkExtensionUpdate(version, controller.signal);
      if (!controller.signal.aborted) {
        setUpdate(result);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setUpdateError(
          error instanceof Error && !/fetch|network|timeout|timed out/i.test(error.message)
            ? error.message
            : t('updateCheckFailed')
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setCheckingUpdate(false);
      }
    }
  };

  const updateMessage = checkingUpdate
    ? t('checkingUpdateMessage')
    : update?.status === 'available'
      ? t('updateAvailable', [update.version, version])
      : update?.status === 'ahead'
        ? t('updateAhead', [version, update.version])
        : update?.status === 'current'
          ? t('updateCurrent', [version])
          : t('updateCheckPrompt');

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local?.getBytesInUse) {
      setStorageUsage({ used: 0, quota: 10 * 1024 * 1024 });
      return;
    }
    chrome.storage.local.getBytesInUse(null, (bytes) => {
      setStorageUsage({
        used: bytes,
        quota: 10 * 1024 * 1024,
      });
    });
  }, []);

  const formatBytes = (bytes: number): string => {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const usagePercent = storageUsage
    ? Math.min((storageUsage.used / storageUsage.quota) * 100, 100)
    : 0;

  return (
    <div>
      <SettingsSection id="extension-info" title="GhostFill" icon={<Info size={18} />}>
        <div className="about-hero">
          <div className="about-hero-brand">
            <div className="about-logo-badge" aria-hidden="true">
              <GhostLogo size={36} />
            </div>
            <div className="about-version">
              <span className="version-badge">{t('versionBadge', [version])}</span>
            </div>
          </div>
          <p className="about-tagline">
            {t('aboutTagline')}
            <br />
            {t('aboutTaglineSub')}
          </p>
        </div>

        <div className="about-links">
          <a
            href="https://github.com/Xshya19/ghostfill-extension"
            target="_blank"
            rel="noopener noreferrer"
            className="about-link"
          >
            {t('sourceOnGithub')}
            <ExternalLink size={16} aria-hidden="true" />
          </a>
          <a
            href="https://github.com/Xshya19/ghostfill-extension/issues"
            target="_blank"
            rel="noopener noreferrer"
            className="about-link"
          >
            {t('reportAnIssue')}
            <ExternalLink size={16} aria-hidden="true" />
          </a>
          <a
            href="https://github.com/Xshya19/ghostfill-extension/blob/main/LICENSE"
            target="_blank"
            rel="noopener noreferrer"
            className="about-link"
          >
            {t('mitLicense')}
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        </div>
      </SettingsSection>

      <SettingsSection
        id="extension-updates"
        title={t('updatesSection')}
        icon={<ExternalLink size={18} />}
      >
        <div className="setting-item">
          <div className="setting-info">
            <span className="fs-15-fw-600">{t('installedVersion', [version])}</span>
            <p role="status" aria-live="polite">
              {updateMessage}
            </p>
            {updateError && <p role="alert">{updateError}</p>}
          </div>
          <Button
            type="button"
            size="sm"
            disabled={checkingUpdate}
            aria-busy={checkingUpdate}
            onClick={handleCheckUpdate}
          >
            {checkingUpdate ? t('checkingEllipsis') : t('checkForUpdates')}
          </Button>
        </div>
        <div className="about-links">
          {update?.status === 'available' && IS_GMAIL_ENABLED && (
            <>
              <a
                href={update.zipUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="about-link"
              >
                {t('downloadVersionZip', [update.version])}
                <ExternalLink size={16} aria-hidden="true" />
              </a>
              <a
                href={update.checksumUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="about-link"
              >
                {t('downloadMatchingChecksum')}
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            </>
          )}
          <a
            href={update?.releaseUrl ?? EXTENSION_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="about-link"
          >
            {t('viewPublishedReleases')}
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <span className="fs-15-fw-600">{t('applyUpdateThenReload')}</span>
            <p>{t('applyUpdateInstructions')}</p>
            {!IS_GMAIL_ENABLED && <p>{t('tempEmailOnlyBuildNote')}</p>}
            <p>{t('reloadAfterSignupNote')}</p>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={reloading}
            aria-busy={reloading}
            onClick={handleReloadExtension}
          >
            {t('reloadAfterUpdating')}
          </Button>
        </div>
      </SettingsSection>

      <SettingsSection
        id="storage-usage"
        title={t('storageUsageSection')}
        icon={<Database size={18} />}
      >
        {storageUsage ? (
          <div className="storage-monitor">
            <div
              className="storage-bar-wrapper"
              role="progressbar"
              aria-valuenow={Math.round(usagePercent)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t('storageUsageSection')}
              aria-valuetext={t('storageUsedOfQuota', [
                formatBytes(storageUsage.used),
                formatBytes(storageUsage.quota),
              ])}
            >
              <div
                className={`storage-bar-fill${
                  usagePercent >= 90
                    ? ' storage-bar-fill--danger'
                    : usagePercent >= 75
                      ? ' storage-bar-fill--warn'
                      : ''
                }`}
                style={{ '--storage-progress-scale': usagePercent / 100 }}
              />
            </div>
            <div className="storage-stats">
              <span>{t('storageUsedLabel', [formatBytes(storageUsage.used)])}</span>
              <span className="storage-percent-pill" aria-hidden="true">
                {usagePercent > 0 && usagePercent < 1
                  ? `${usagePercent.toFixed(2)}%`
                  : `${Math.round(usagePercent)}%`}
              </span>
              <span>{t('storageTotalLabel', [formatBytes(storageUsage.quota)])}</span>
            </div>
          </div>
        ) : (
          <p className="text-dimmed">{t('loadingStorageInfo')}</p>
        )}
      </SettingsSection>
    </div>
  );
};
