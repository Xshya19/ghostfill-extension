import {
  AnimatePresence,
  LazyMotion,
  MotionConfig,
  domAnimation,
  m as motion,
} from 'framer-motion';
import { ChevronLeft } from 'lucide-react';
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { IS_GMAIL_ENABLED, isTemporaryMailAccount } from '../../config/buildProfile';
import { storageService } from '../../services/storageService';
import { EmailAccount } from '../../types';
import { createLogger } from '../../utils/logger';
import { safeSendMessage } from '../../utils/messaging';
import { t } from '../i18n';
import { viewFade, Toast, type ToastTone } from '../ui';
import AliasPanel from './components/AliasPanel';
import EmailGenerator from './components/EmailGenerator';
import Hub from './components/Hub';
import {
  AppSkeleton,
  ErrorBoundary,
  Header,
  HelpModal,
  Onboarding,
  OTPDisplay,
  PasswordGenerator,
} from './components/SharedComponents';
import { useConnectivity } from './hooks';
import { useAppStore } from './store';

const log = createLogger('App');

type AppView = 'hub' | 'email' | 'password' | 'otp' | 'aliases';
type AliasPanelTab = 'generator' | 'inbox' | 'history';

/**
 * Persistent offline notice shown above the view content (2026-11-12).
 * The last-known inbox stays readable; only network-backed actions are
 * paused. Dismissal is not offered because the state is factual, not a
 * warning — it clears itself the moment connectivity returns.
 */
const OfflineBanner: React.FC<{ online: boolean }> = ({ online }) => {
  if (online) {
    return null;
  }
  return (
    <div className="offline-banner" role="status">
      <span className="offline-banner-dot" aria-hidden="true" />
      <span className="offline-banner-text">{t('offlineBannerText')}</span>
    </div>
  );
};

function inferToastTone(message: string | null): ToastTone {
  if (!message) {
    return 'info';
  }
  const lower = message.toLowerCase();
  if (/(failed|error|unable|invalid|expired|denied)/.test(lower)) {
    return 'danger';
  }
  if (/(offline|reconnect|wait|slow|limit|cooldown|unavailable)/.test(lower)) {
    return 'warning';
  }
  if (/(copied|generated|saved|connected|opened|refreshed|cleared|updated)/.test(lower)) {
    return 'success';
  }
  return 'info';
}

const App: React.FC = () => {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const loading = useAppStore((s) => s.loading);
  const setLoading = useAppStore((s) => s.setLoading);
  const toast = useAppStore((s) => s.toast);
  const setToast = useAppStore((s) => s.setToast);
  const isFirstTime = useAppStore((s) => s.isFirstTime);
  const setIsFirstTime = useAppStore((s) => s.setIsFirstTime);
  const emailAccount = useAppStore((s) => s.emailAccount);
  const setEmailAccount = useAppStore((s) => s.setEmailAccount);
  const { online: isOnline } = useConnectivity();

  // Real Mail Provider store hooks (Gmail-only in the UI; Zoho/Outlook
  // hydration below is legacy stored-data compat and stays write-only)
  const setSelectedRealProvider = useAppStore((s) => s.setSelectedRealProvider);
  const setGmailConnected = useAppStore((s) => s.setGmailConnected);
  const setGmailProfile = useAppStore((s) => s.setGmailProfile);
  const setGmailBase = useAppStore((s) => s.setGmailBase);
  const setGmailIsManual = useAppStore((s) => s.setGmailIsManual);
  const setZohoConnected = useAppStore((s) => s.setZohoConnected);
  const setZohoProfile = useAppStore((s) => s.setZohoProfile);
  const setMicrosoftConnected = useAppStore((s) => s.setMicrosoftConnected);
  const setMicrosoftProfile = useAppStore((s) => s.setMicrosoftProfile);
  const setPreferredEmailType = useAppStore((s) => s.setPreferredEmailType);
  const setAliasHistory = useAppStore((s) => s.setAliasHistory);
  const setGmailInbox = useAppStore((s) => s.setGmailInbox);

  const [isInitialized, setIsInitialized] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [toastRevision, setToastRevision] = useState(0);
  const [toastTone, setToastTone] = useState<ToastTone | undefined>(undefined);
  const [aliasInitialTab, setAliasInitialTab] = useState<AliasPanelTab>('generator');
  const helpTriggerRef = useRef<HTMLElement | null>(null);
  const previousRouteRef = useRef({ view, isFirstTime });
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const routeChanged = previousRouteRef.current.view !== view;
    const onboardingDismissed = previousRouteRef.current.isFirstTime && !isFirstTime;
    previousRouteRef.current = { view, isFirstTime };
    if (!routeChanged && !onboardingDismissed) {
      return;
    }
    const focusTimer = setTimeout(() => {
      const main = document.getElementById('main-content');
      if (!main) {
        return;
      }
      const active = document.activeElement;
      if (!active || !main.contains(active) || active === main) {
        main.focus({ preventScroll: true });
      }
    }, 140);
    return () => clearTimeout(focusTimer);
  }, [view, isFirstTime]);

  // Track toast timeout + pause state to prevent premature dismissal while hovered
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastDurationRef = useRef<number>(3600);

  // Cleanup toast timeout on unmount
  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
        toastTimeoutRef.current = null;
      }
    };
  }, []);

  const scheduleToastDismiss = useCallback(
    (duration: number) => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
      toastTimeoutRef.current = setTimeout(() => {
        toastTimeoutRef.current = null;
        setToast(null);
        setToastTone(undefined);
      }, duration);
    },
    [setToast]
  );

  const dismissToast = useCallback(() => {
    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
      toastTimeoutRef.current = null;
    }
    setToast(null);
    setToastTone(undefined);
  }, [setToast]);

  const handleToastPause = useCallback(
    (paused: boolean) => {
      if (paused) {
        if (toastTimeoutRef.current) {
          clearTimeout(toastTimeoutRef.current);
          toastTimeoutRef.current = null;
        }
      } else if (toast) {
        scheduleToastDismiss(toastDurationRef.current);
      }
    },
    [toast, scheduleToastDismiss]
  );

  const showToast = useCallback(
    (message: string, tone?: ToastTone) => {
      const duration = Math.min(8000, Math.max(3000, message.length * 60));
      toastDurationRef.current = duration;
      setToastTone(tone);
      setToast(message);
      setToastRevision((revision) => revision + 1);
      scheduleToastDismiss(duration);
    },
    [setToast, scheduleToastDismiss]
  );

  useEffect(() => {
    if (!showHelp && helpTriggerRef.current) {
      const trigger = helpTriggerRef.current;
      helpTriggerRef.current = null;
      if (trigger.isConnected) {
        trigger.focus();
      }
    }
  }, [showHelp]);

  const handleOpenHelp = useCallback(() => {
    helpTriggerRef.current = document.activeElement as HTMLElement;
    setShowHelp(true);
  }, []);

  const safeSetView = useCallback(
    (newView: AppView, options?: { aliasTab?: AliasPanelTab }) => {
      if (!IS_GMAIL_ENABLED && newView === 'aliases') {
        setView('hub');
        return;
      }
      if (options?.aliasTab) {
        setAliasInitialTab(options.aliasTab);
      } else if (newView === 'aliases') {
        setAliasInitialTab('generator');
      }
      if (newView === 'email' && !emailAccount) {
        setView('hub');
        return;
      }
      setView(newView);
    },
    [setView, emailAccount]
  );

  const generateIdentity = useCallback(async () => {
    if (!navigator.onLine) {
      log.warn('Attempted to generate identity while offline');
      showToast(t('offlineGenerateIdentity'), 'warning');
      return;
    }

    setLoading(true);
    try {
      log.info('Generating new identity...');
      let originUrl: string | undefined;
      try {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (activeTab?.url) {
          const pageUrl = new URL(activeTab.url);
          if (pageUrl.protocol === 'https:' || pageUrl.protocol === 'http:') {
            originUrl = pageUrl.origin;
          }
        }
      } catch {
        // Generation still works when Chrome does not expose the active tab URL.
      }
      // safeSendMessage has its own retry logic — don't wrap in withRetry
      // which caused 7+ second freezes when the service worker was cold.
      const res = await safeSendMessage(
        { action: 'GENERATE_EMAIL', ...(originUrl ? { payload: { originUrl } } : {}) },
        { timeout: 45_000 }
      );
      if (!isMountedRef.current) {
        return;
      }
      if (
        res &&
        'email' in res &&
        res.email &&
        typeof res.email === 'object' &&
        'fullEmail' in res.email
      ) {
        const email = res.email as EmailAccount;
        setEmailAccount(email);
        showToast(t('newIdentityGenerated'), 'success');
      } else {
        const responseError =
          res && 'error' in res && typeof res.error === 'string' ? res.error : '';
        if (res === null || /timeout/i.test(responseError)) {
          showToast(t('serverTimeout'), 'danger');
        } else {
          showToast(t('generationFailed'), 'danger');
        }
      }
    } catch (e: unknown) {
      log.error('Exception during identity generation:', e);
      if (isMountedRef.current) {
        showToast(t('generationFailed'), 'danger');
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [showToast, setLoading, setEmailAccount]);

  useEffect(() => {
    let mounted = true;

    const initializeApp = async () => {
      try {
        let isFirst = false;
        try {
          if (typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
            const result = await chrome.storage.local.get('hasSeenOnboarding');
            isFirst = !result.hasSeenOnboarding;
          }
          if (mounted) {
            setIsFirstTime(isFirst);
          }
        } catch (e) {
          log.warn('Failed to check onboarding status', e);
          if (mounted) {
            setIsFirstTime(false);
          }
          isFirst = false;
        }

        // Hydrate Gmail-related state from storageService
        try {
          const [
            storedConnected,
            storedProfile,
            storedBase,
            storedIsManual,
            storedPreferredType,
            storedSelectedRealProvider,
            storedZohoConnected,
            storedZohoProfile,
            storedMicrosoftConnected,
            storedMicrosoftProfile,
            storedHistory,
            storedGmailInbox,
          ] = await Promise.all([
            storageService.get('gmailConnected'),
            storageService.get('gmailProfile'),
            storageService.get('gmailBase'),
            storageService.get('gmailIsManual'),
            storageService.get('preferredEmailType'),
            storageService.get('selectedRealProvider'),
            storageService.get('zohoConnected'),
            storageService.get('zohoProfile'),
            storageService.get('microsoftConnected'),
            storageService.get('microsoftProfile'),
            storageService.get('aliasHistory'),
            storageService.get('gmailInbox'),
          ]);

          if (mounted) {
            if (IS_GMAIL_ENABLED) {
              if (storedConnected !== undefined) {
                setGmailConnected(Boolean(storedConnected));
              }
              if (storedProfile !== undefined) {
                setGmailProfile(storedProfile as any);
              }
              if (storedBase !== undefined) {
                setGmailBase(storedBase as string);
              }
              if (storedIsManual !== undefined) {
                setGmailIsManual(Boolean(storedIsManual));
              }
              if (storedPreferredType !== undefined) {
                setPreferredEmailType(storedPreferredType as any);
              }
              if (storedSelectedRealProvider !== undefined) {
                setSelectedRealProvider(storedSelectedRealProvider as any);
              }
              if (storedZohoConnected !== undefined) {
                setZohoConnected(Boolean(storedZohoConnected));
              }
              if (storedZohoProfile !== undefined) {
                setZohoProfile(storedZohoProfile as any);
              }
              if (storedMicrosoftConnected !== undefined) {
                setMicrosoftConnected(Boolean(storedMicrosoftConnected));
              }
              if (storedMicrosoftProfile !== undefined) {
                setMicrosoftProfile(storedMicrosoftProfile as any);
              }
              if (Array.isArray(storedHistory)) {
                setAliasHistory(storedHistory);
              }
              if (Array.isArray(storedGmailInbox)) {
                setGmailInbox(storedGmailInbox);
              }
            } else {
              // A public package must never reactivate a saved OAuth-backed
              // account when a developer build has previously used this profile.
              setGmailConnected(false);
              setGmailProfile(null);
              setGmailBase(null);
              setGmailIsManual(false);
              setGmailInbox([]);
              setPreferredEmailType('disposable');
            }
          }
        } catch (e) {
          log.warn('Failed to hydrate Real Provider state from storageService', e);
        }

        try {
          const [storedDisposableEmail, storedCurrentEmail] = await Promise.all([
            storageService.get('disposableEmail'),
            storageService.get('currentEmail'),
          ]);
          const storedEmail = isTemporaryMailAccount(storedDisposableEmail)
            ? storedDisposableEmail
            : isTemporaryMailAccount(storedCurrentEmail)
              ? storedCurrentEmail
              : null;
          if (mounted) {
            if (storedEmail && typeof storedEmail === 'object' && 'fullEmail' in storedEmail) {
              setEmailAccount(storedEmail as EmailAccount);
            } else {
              setEmailAccount(null);
            }
          }
        } catch (e) {
          log.warn('Failed to sync initial email from storageService', e);
        }
      } catch (e) {
        log.error('Failed to initialize app', e);
      } finally {
        if (mounted) {
          setIsInitialized(true);
        }
      }
    };

    void initializeApp();

    // Listen for storage changes from background or other extension pages
    const unsubscribe = storageService.onChanged((changes) => {
      void (async () => {
        try {
          if (IS_GMAIL_ENABLED && changes.gmailConnected) {
            const val = await storageService.get('gmailConnected');
            if (mounted) {
              setGmailConnected(Boolean(val));
            }
          }
          if (IS_GMAIL_ENABLED && changes.gmailProfile) {
            const val = await storageService.get('gmailProfile');
            if (mounted) {
              setGmailProfile(val as any);
            }
          }
          if (IS_GMAIL_ENABLED && changes.gmailBase) {
            const val = await storageService.get('gmailBase');
            if (mounted) {
              setGmailBase(val as string);
            }
          }
          if (IS_GMAIL_ENABLED && changes.gmailIsManual) {
            const val = await storageService.get('gmailIsManual');
            if (mounted) {
              setGmailIsManual(Boolean(val));
            }
          }
          if (IS_GMAIL_ENABLED && changes.zohoConnected) {
            const val = await storageService.get('zohoConnected');
            if (mounted) {
              setZohoConnected(Boolean(val));
            }
          }
          if (IS_GMAIL_ENABLED && changes.zohoProfile) {
            const val = await storageService.get('zohoProfile');
            if (mounted) {
              setZohoProfile(val as any);
            }
          }
          if (IS_GMAIL_ENABLED && changes.microsoftConnected) {
            const val = await storageService.get('microsoftConnected');
            if (mounted) {
              setMicrosoftConnected(Boolean(val));
            }
          }
          if (IS_GMAIL_ENABLED && changes.microsoftProfile) {
            const val = await storageService.get('microsoftProfile');
            if (mounted) {
              setMicrosoftProfile(val as any);
            }
          }
          if (IS_GMAIL_ENABLED && changes.selectedRealProvider) {
            const val = await storageService.get('selectedRealProvider');
            if (mounted) {
              setSelectedRealProvider(val as any);
            }
          }
          if (changes.preferredEmailType) {
            const val = await storageService.get('preferredEmailType');
            if (mounted) {
              setPreferredEmailType(IS_GMAIL_ENABLED ? (val as any) : 'disposable');
            }
          }
          if (IS_GMAIL_ENABLED && changes.aliasHistory) {
            const val = await storageService.get('aliasHistory');
            if (mounted && Array.isArray(val)) {
              setAliasHistory(val);
            }
          }
          if (IS_GMAIL_ENABLED && changes.gmailInbox) {
            const val = await storageService.get('gmailInbox');
            if (mounted) {
              setGmailInbox(Array.isArray(val) ? val : []);
            }
          }
          if (changes.disposableEmail || changes.currentEmail) {
            const [storedDisposableEmail, storedCurrentEmail] = await Promise.all([
              storageService.get('disposableEmail'),
              storageService.get('currentEmail'),
            ]);
            const storedEmail = isTemporaryMailAccount(storedDisposableEmail)
              ? storedDisposableEmail
              : isTemporaryMailAccount(storedCurrentEmail)
                ? storedCurrentEmail
                : null;
            if (mounted) {
              if (storedEmail && typeof storedEmail === 'object' && 'fullEmail' in storedEmail) {
                setEmailAccount(storedEmail as EmailAccount);
              } else {
                setEmailAccount(null);
              }
            }
          }
        } catch (err) {
          log.warn('Error in storage sync listener', err);
        }
      })();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [
    setSelectedRealProvider,
    setGmailConnected,
    setGmailProfile,
    setGmailBase,
    setGmailIsManual,
    setZohoConnected,
    setZohoProfile,
    setMicrosoftConnected,
    setMicrosoftProfile,
    setPreferredEmailType,
    setAliasHistory,
    setGmailInbox,
    setEmailAccount,
  ]);

  // Route guard effect
  useEffect(() => {
    if (isInitialized && view === 'email' && !emailAccount) {
      setView('hub');
    }
  }, [isInitialized, view, emailAccount, setView]);

  const handleDismissOnboarding = useCallback(async () => {
    try {
      await chrome.storage.local.set({ hasSeenOnboarding: true });
      setIsFirstTime(false);
      // Auto-generate email on first dismiss so user has a working email immediately
      void generateIdentity();
    } catch (e) {
      log.warn('Failed to dismiss onboarding', e);
      setIsFirstTime(false);
      void generateIdentity();
    }
  }, [generateIdentity, setIsFirstTime]);

  const handleOpenSettings = useCallback(() => {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
        void chrome.runtime.openOptionsPage();
      } else if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
        window.open(chrome.runtime.getURL('options.html'), '_blank', 'noopener,noreferrer');
      } else {
        window.open(
          new URL('options.html', window.location.href).href,
          '_blank',
          'noopener,noreferrer'
        );
      }
    } catch (e) {
      log.error('Failed to open settings', e);
    }
  }, []);

  const triggerGenerateIdentity = useCallback(() => {
    // Generating a temp address requires the provider network; identity
    // fields and passwords are local, but the combined flow needs the
    // network, so fail fast with a clear reason instead of a provider
    // timeout discovered seconds later.
    if (!isOnline) {
      showToast(t('offlineReconnect'), 'warning');
      return;
    }
    void generateIdentity();
  }, [generateIdentity, isOnline, showToast]);

  const dismissOnboarding = handleDismissOnboarding;

  return (
    <div className="app" id="gf-modal-root">
      <a href="#main-content" className="skip-link">
        {t('skipToMainContent')}
      </a>
      <Toast
        message={toast}
        revision={toastRevision}
        tone={toastTone ?? inferToastTone(toast)}
        onDismiss={dismissToast}
        onPauseChange={handleToastPause}
      />
      <main className="main-content-area" id="main-content" tabIndex={-1}>
        <AnimatePresence mode="wait" initial={false}>
          {!isInitialized ? (
            <AppSkeleton key="app-skeleton" />
          ) : isFirstTime ? (
            <Onboarding key="onboarding" onDismiss={dismissOnboarding} />
          ) : null}
          {/* One presence boundary coordinates onboarding, loading, and views,
            so the next surface waits for the previous one to exit. */}
          {isInitialized && !isFirstTime && view === 'hub' && (
            <motion.div
              key="hub-view"
              variants={viewFade}
              initial="initial"
              animate="animate"
              exit="exit"
              className="app-view-container"
            >
              <Header onOpenSettings={handleOpenSettings} onOpenHelp={handleOpenHelp} />
              <OfflineBanner online={isOnline} />
              <Hub
                onNavigate={safeSetView}
                emailAccount={emailAccount}
                onGenerate={triggerGenerateIdentity}
                onToast={showToast}
              />
            </motion.div>
          )}
          {isInitialized && !isFirstTime && view === 'email' && emailAccount && (
            <motion.div
              key="email-view"
              variants={viewFade}
              initial="initial"
              animate="animate"
              exit="exit"
              className="app-view-container"
            >
              <Header onOpenSettings={handleOpenSettings} onOpenHelp={handleOpenHelp} />
              <OfflineBanner online={isOnline} />
              <div className="ghost-dashboard inbox-detailed-dashboard">
                <EmailGenerator
                  emailAccount={emailAccount}
                  onGenerate={triggerGenerateIdentity}
                  syncing={loading}
                  onToast={showToast}
                  variant="inbox"
                  onBack={() => safeSetView('hub')}
                />
              </div>
            </motion.div>
          )}
          {isInitialized &&
            !isFirstTime &&
            (view === 'password' || view === 'otp' || view === 'aliases') && (
              <motion.div
                key="detail-view"
                className="detail-view app-view-container"
                variants={viewFade}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                <div className="header detail-view-header">
                  <div className="detail-view-header-left">
                    <button
                      type="button"
                      className="icon-button detail-view-back-btn"
                      onClick={() => safeSetView('hub')}
                      aria-label={t('goBackToHub')}
                    >
                      <ChevronLeft size={18} strokeWidth={2.5} aria-hidden="true" />
                    </button>
                    <h1 className="header-title detail-view-title-text" style={{ margin: 0 }}>
                      {view === 'otp'
                        ? t('passcodeSync')
                        : view === 'aliases'
                          ? t('gmailAliasesTitle')
                          : t('vaultSettings')}
                    </h1>
                  </div>
                </div>
                <OfflineBanner online={isOnline} />

                <div className="detail-content-scroll detail-view-content">
                  {view === 'password' && (
                    <PasswordGenerator
                      onToast={showToast}
                      currentPassword={emailAccount?.password || ''}
                    />
                  )}
                  {view === 'otp' && <OTPDisplay onToast={showToast} />}
                  {view === 'aliases' && (
                    <AliasPanel initialTab={aliasInitialTab} onToast={showToast} />
                  )}
                </div>
              </motion.div>
            )}
        </AnimatePresence>
      </main>
      <HelpModal open={showHelp} onClose={() => setShowHelp(false)} />
    </div>
  );
};

const AppWithErrorBoundary: React.FC = () => (
  <ErrorBoundary>
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </LazyMotion>
  </ErrorBoundary>
);

export default AppWithErrorBoundary;
