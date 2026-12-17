import { m as motion, AnimatePresence } from 'framer-motion';
import {
  AlertCircle,
  Mail,
  Copy,
  RefreshCw,
  Inbox,
  Clock,
  ChevronRight,
  ChevronLeft,
  Zap,
  Hash,
} from 'lucide-react';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { EmailAccount, Email } from '../../../types';
import {
  formatRelativeTime,
  copyToClipboard,
  openSafeUrl,
  contentToString,
} from '../../../utils/core';
import { getSenderLabel } from '../../../utils/emailIdentity';
import { safeSendMessage } from '../../../utils/messaging';
import { t } from '../../i18n';
import { Button, tweenSurface, type ToastTone } from '../../ui';
import { useOTPExtractor, useStorageSubscription } from '../hooks';
import { ConfirmModal, EmailAvatar, EmailViewerModal, getEmailPreview } from './SharedComponents';

const EMPTY_INBOX: Email[] = [];

/**
 * Detects text direction (e.g. RTL for Arabic/Hebrew) and returns appropriate attributes.
 */
const getLangAttr = (text: string): { dir?: 'rtl' | 'ltr'; lang?: string } | undefined => {
  if (!text) {
    return undefined;
  }
  // Match RTL characters (Arabic, Hebrew, Syriac, etc.)
  const rtlRegex =
    /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  if (rtlRegex.test(text)) {
    return { dir: 'rtl' };
  }
  return undefined;
};

function getEmailTimestamp(email: Email): number | null {
  const timestamp =
    typeof email.date === 'number' ? email.date : Date.parse(String(email.date ?? ''));
  return Number.isFinite(timestamp) && timestamp > 0 ? timestamp : null;
}

interface Props {
  onToast: (message: string, tone?: ToastTone) => void;
  emailAccount: EmailAccount | null;
  onGenerate: () => void;
  syncing: boolean;
  variant?: 'default' | 'inbox';
  onBack?: () => void;
}

const EmailGenerator: React.FC<Props> = ({
  onToast,
  emailAccount,
  onGenerate,
  syncing,
  variant = 'default',
  onBack,
}) => {
  const rawInbox = useStorageSubscription('inbox', EMPTY_INBOX);
  const inbox = Array.isArray(rawInbox) ? rawInbox : EMPTY_INBOX;
  const [checking, setChecking] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(Date.now());
  const [syncError, setSyncError] = useState<string | null>(null);
  const [copySuccess, setCopySuccess] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [timeLeft, setTimeLeft] = useState<string>('');
  const lastCheckedIdRef = useRef<string | null>(null);
  const expiredLabel = t('expiredLabel');

  // Memoize top 50 emails and asynchronously fetch their OTPs
  const latestInbox = React.useMemo(() => inbox.slice(0, 50), [inbox]);
  const { otps: emailOTPs, links: emailLinks } = useOTPExtractor(latestInbox);

  // Local email viewer state (declared after the extractor maps above —
  // the opener below reads them, so order matters).
  const [viewerEmail, setViewerEmail] = useState<Email | null>(null);
  const [viewerOtp, setViewerOtp] = useState<string | null>(null);
  const [viewerLink, setViewerLink] = useState<string | null>(null);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [viewerLoading, setViewerLoading] = useState(false);
  const viewerSeqRef = useRef(0);

  const openEmailInViewer = useCallback(
    async (item: Email) => {
      const seq = ++viewerSeqRef.current;
      const currentId = String(item.id);
      setViewerEmail(item);
      setViewerError(null);
      setViewerOtp(emailOTPs[item.id] ?? null);
      setViewerLink(emailLinks[item.id] ?? null);
      setViewerLoading(true);
      try {
        if (!emailAccount?.fullEmail || !emailAccount.fullEmail.includes('@')) {
          throw new Error(t('noActiveEmailAccount'));
        }
        const [login = '', domain = ''] = emailAccount.fullEmail.split('@');
        const res = (await safeSendMessage({
          action: 'READ_EMAIL',
          payload: { emailId: currentId, login, domain, service: emailAccount.service },
        })) as { success?: boolean; email?: Email; error?: unknown } | null;
        if (viewerSeqRef.current !== seq) {
          return;
        }
        if (res?.success && res.email) {
          const full = res.email;
          setViewerEmail((prev) => (prev && String(prev.id) === currentId ? full : prev));
          const extract = (await safeSendMessage({
            action: 'EXTRACT_OTP',
            payload: {
              subject: contentToString(full.subject ?? item.subject),
              text: contentToString(full.body ?? item.body),
              textBody: contentToString(full.body ?? item.body),
              htmlBody: contentToString((full as Email).htmlBody ?? (item as Email).htmlBody),
              source: 'popup-viewer',
              emailId: currentId,
              emailFrom: contentToString(full.from ?? item.from),
            },
          })) as { success?: boolean; otp?: unknown; link?: unknown } | null;
          if (viewerSeqRef.current !== seq) {
            return;
          }
          if (extract?.success) {
            setViewerOtp(typeof extract.otp === 'string' && extract.otp ? extract.otp : null);
            setViewerLink(typeof extract.link === 'string' && extract.link ? extract.link : null);
          }
        } else if (res?.error) {
          setViewerError(typeof res.error === 'string' ? res.error : t('couldNotLoadMessage'));
        } else {
          setViewerError(t('couldNotLoadMessage'));
        }
      } catch (err) {
        if (viewerSeqRef.current === seq) {
          setViewerError(err instanceof Error ? err.message : t('failedToLoadMessage'));
        }
      } finally {
        if (viewerSeqRef.current === seq) {
          setViewerLoading(false);
        }
      }
    },

    [emailAccount?.fullEmail, emailAccount?.service, emailOTPs, emailLinks]
  );

  const closeViewer = useCallback(() => {
    viewerSeqRef.current += 1;
    setViewerEmail(null);
    setViewerError(null);
    setViewerOtp(null);
    setViewerLink(null);
    setViewerLoading(false);
  }, []);

  const checkInbox = useCallback(
    async (showToast = true): Promise<boolean> => {
      if (!emailAccount) {
        return false;
      }
      setChecking(true);
      try {
        const response = await safeSendMessage({
          action: 'CHECK_INBOX',
          payload: { email: emailAccount.fullEmail, service: emailAccount.service },
        });
        if (response && response.success) {
          // We rely on useStorageSubscription to update the actual inbox array
          const emails =
            response && 'emails' in response && Array.isArray(response.emails)
              ? response.emails
              : [];
          setLastUpdated(Date.now());
          setSyncError(null);
          if (showToast) {
            if (emails.length > 0) {
              onToast(
                emails.length === 1
                  ? t('newEmailsFoundOne', [String(emails.length)])
                  : t('newEmailsFoundMany', [String(emails.length)]),
                'success'
              );
            } else {
              onToast(t('inboxUpToDate'), 'info');
            }
          }
          return true;
        }
        setSyncError(response?.error || t('syncFailedNoResponse'));
        if (showToast) {
          onToast(response?.error || t('syncFailedNoResponse'), 'danger');
        }
        return false;
      } catch {
        setSyncError(t('connectionLost'));
        if (showToast) {
          onToast(t('syncFailedConnectionLost'), 'danger');
        }
        return false;
      } finally {
        setChecking(false);
      }
    },
    [emailAccount, onToast]
  );

  useEffect(() => {
    if (!emailAccount || !emailAccount.expiresAt) {
      return;
    }

    const updateTimer = () => {
      const remaining = emailAccount.expiresAt - Date.now();
      if (remaining <= 0) {
        setTimeLeft(expiredLabel);
        return;
      }
      const totalMins = Math.floor(remaining / 60000);
      // Show hours for >60 minutes
      if (totalMins >= 60) {
        const hours = Math.floor(totalMins / 60);
        const mins = totalMins % 60;
        setTimeLeft(`${hours}h ${mins}m`);
        return;
      }
      const secs = Math.floor((remaining % 60000) / 1000);
      setTimeLeft(`${totalMins}:${secs < 10 ? '0' : ''}${secs}`);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [emailAccount, expiredLabel]);

  useEffect(() => {
    if (emailAccount && emailAccount.fullEmail !== lastCheckedIdRef.current) {
      // Initial check without toast
      lastCheckedIdRef.current = emailAccount.fullEmail;
      void checkInbox(false);
    }
  }, [emailAccount?.fullEmail, checkInbox]);

  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const copyEmail = useCallback(async () => {
    if (!emailAccount) {
      return;
    }
    try {
      const copied = await copyToClipboard(emailAccount.fullEmail);
      if (!copied) {
        onToast(t('copyFailed'), 'danger');
        setCopySuccess(false);
        return;
      }
      setCopySuccess(true);
      onToast(t('emailCopiedToast'), 'success');

      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = setTimeout(() => {
        setCopySuccess(false);
      }, 1500);
    } catch {
      onToast(t('copyFailed'), 'danger');
      setCopySuccess(false);
    }
  }, [emailAccount, onToast]);

  const copyCode = useCallback(
    async (code: string) => {
      const ok = await copyToClipboard(code);
      onToast(ok ? t('codeCopiedToast', [code]) : t('copyFailed'), ok ? 'success' : 'danger');
    },
    [onToast]
  );

  const openActivationLink = useCallback(
    (event: React.MouseEvent, activationLink: string) => {
      event.stopPropagation();
      onToast(t('openingActivationLinkEllipsis'), 'info');
      openSafeUrl(activationLink);
    },
    [onToast]
  );

  const handleRequestNewEmail = useCallback(() => {
    const isExpired =
      typeof emailAccount?.expiresAt === 'number' && Date.now() >= emailAccount.expiresAt;
    if (!emailAccount?.fullEmail || isExpired || inbox.length === 0) {
      onGenerate();
      return;
    }
    setShowConfirm(true);
  }, [emailAccount?.expiresAt, emailAccount?.fullEmail, inbox.length, onGenerate]);

  return (
    <div className="generator-flow email-generator-flow">
      {emailAccount ? (
        <>
          {/* Active Identity Card - HIDE IN INBOX VARIANT */}
          {variant === 'default' && (
            <motion.div className="memphis-card email-generator-card" transition={tweenSurface}>
              <div className="identity-header">
                <div className="widget-label widget-label-no-margin">
                  <div className="identity-label-icon" aria-hidden="true">
                    <Mail size={14} strokeWidth={2.5} aria-hidden="true" />
                  </div>
                  {t('activeIdentity')}
                </div>
                <div className="identity-sync-status">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={checking || syncing ? 'syncing' : 'updated'}
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -5 }}
                      transition={tweenSurface}
                      className="identity-sync-text"
                    >
                      <RefreshCw
                        size={12}
                        className={checking || syncing ? 'spin' : ''}
                        aria-hidden="true"
                      />
                      {checking
                        ? t('checkingEllipsis')
                        : syncing
                          ? t('syncingEllipsis')
                          : t('updatedRelative', [formatRelativeTime(lastUpdated)])}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>

              <div className="identity-content-wrapper">
                <div className="identity-email-info">
                  {/* Email Display - Terminal Style */}
                  <div className="terminal-prefix">
                    {emailAccount.fullEmail.split('@')[0] ?? ''}
                  </div>
                  <div className="terminal-domain">
                    @{emailAccount.fullEmail.split('@')[1] ?? ''}
                  </div>

                  {/* Status Badges */}
                  <div className="identity-status-badges">
                    <div className="identity-status-temporary">
                      <div className="identity-status-dot" />
                      {t('temporaryBadge')}
                    </div>
                    {timeLeft && (
                      <div
                        className={`identity-status-time ${timeLeft === expiredLabel ? 'identity-status-expired' : ''}`}
                      >
                        <Clock size={12} strokeWidth={2.5} aria-hidden="true" />
                        {timeLeft}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className={`copy-button ${copySuccess ? 'copy-success' : ''}`}
                  onClick={() => void copyEmail()}
                  aria-label={t('copyEmailToClipboard')}
                >
                  <Copy size={22} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
              {/* Action Buttons */}
              <div className="identity-actions-row">
                <Button
                  className="identity-action-btn"
                  onClick={handleRequestNewEmail}
                  disabled={syncing}
                >
                  <RefreshCw size={18} className={syncing ? 'spin' : ''} aria-hidden="true" />
                  {t('newEmailButton')}
                </Button>
                <Button
                  variant="primary"
                  className="identity-action-btn"
                  onClick={() => void checkInbox()}
                  disabled={checking || timeLeft === expiredLabel}
                >
                  {timeLeft === expiredLabel ? (
                    <>
                      <Clock size={18} aria-hidden="true" /> {expiredLabel}
                    </>
                  ) : (
                    <>
                      <Inbox size={18} aria-hidden="true" />
                      {checking ? t('refreshingEllipsis') : t('refreshInbox')}
                    </>
                  )}
                </Button>
              </div>
            </motion.div>
          )}

          {/* Inbox Section */}
          <div
            className={`inbox-section-wrapper${variant === 'inbox' ? ' inbox-section-wrapper--inbox hub-email-panel' : ''}`}
          >
            {variant === 'inbox' ? (
              <motion.div
                className="inbox-section email-inbox-flex"
                role="region"
                aria-label={t('recentMessages')}
                data-empty={inbox.length === 0}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={tweenSurface}
              >
                {/* Header Row - Matching Hub InboxList inbox-header-row */}
                <div className="inbox-header-row email-inbox-header">
                  <div className="inbox-title-group">
                    <button
                      type="button"
                      className="action-icon email-back-btn"
                      onClick={onBack}
                      title={t('goBack')}
                      aria-label={t('goBackToDashboard')}
                    >
                      <ChevronLeft size={18} aria-hidden="true" />
                    </button>
                    <Inbox size={16} className="inbox-title-icon" aria-hidden="true" />
                    <span className="inbox-title-text" role="heading" aria-level={2}>
                      {t('recentMessages')}
                    </span>
                    {inbox.length > 0 && (
                      <span
                        className="inbox-count"
                        aria-label={t('messagesCount', [String(inbox.length)])}
                      >
                        {inbox.length}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="action-icon"
                    onClick={() => void checkInbox()}
                    disabled={checking}
                    aria-busy={checking}
                    title={checking ? t('syncingEllipsis') : t('refreshInbox')}
                    aria-label={t('refreshInbox')}
                  >
                    <RefreshCw size={16} className={checking ? 'spin' : ''} aria-hidden="true" />
                  </button>
                </div>

                {syncError && (
                  <div className="hub-empty-state hub-empty-state--action" role="alert">
                    <AlertCircle
                      size={18}
                      strokeWidth={1.7}
                      color="var(--gf-coral)"
                      aria-hidden="true"
                    />
                    <span className="hub-empty-text">{syncError}</span>
                    <button
                      type="button"
                      className="view-all-btn"
                      onClick={() => void checkInbox(true)}
                      disabled={checking}
                    >
                      {checking ? t('retryingEllipsis') : t('retry')}
                    </button>
                  </div>
                )}

                {/* Announce meaningful inbox changes without making the full list live. */}
                <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                  {latestInbox.length > 0
                    ? latestInbox.length === 1
                      ? t('messagesInInboxOne', [String(latestInbox.length)])
                      : t('messagesInInboxMany', [String(latestInbox.length)])
                    : t('noMessagesInInbox')}
                </div>
                {/* Email List - Dashboard Style */}
                <div className="inbox-list inbox-list-scroll">
                  {latestInbox.length > 0 ? (
                    latestInbox.map((item: Email) => {
                      // Use shared utility functions
                      const verificationCode =
                        emailOTPs[item.id] !== undefined ? emailOTPs[item.id] : undefined;
                      const activationLink = emailLinks[item.id] || null;
                      const emailTimestamp = getEmailTimestamp(item);
                      const preview = getEmailPreview(item.snippet || item.textBody || item.body);
                      const senderLabel = getSenderLabel(
                        item.from,
                        item.subject,
                        activationLink,
                        item.htmlBody || item.textBody || item.body || item.snippet
                      );

                      return (
                        <div key={item.id} className="inbox-item" data-unread={!item.read}>
                          <EmailAvatar
                            from={item.from}
                            subject={item.subject}
                            website={activationLink}
                            content={item.htmlBody || item.textBody || item.body || item.snippet}
                            className="inbox-item-avatar"
                          />
                          <div className="inbox-item-content">
                            <div className="inbox-item-header">
                              <span className="inbox-item-from" {...getLangAttr(item.from)}>
                                {!item.read && (
                                  <span className="inbox-unread-dot" aria-hidden="true" />
                                )}
                                <span className="inbox-sender-name">{senderLabel}</span>
                              </span>
                              <span className="inbox-item-date">
                                {emailTimestamp === null
                                  ? t('dateUnavailable')
                                  : formatRelativeTime(emailTimestamp)}
                              </span>
                            </div>
                            <div className="inbox-item-subject" {...getLangAttr(item.subject)}>
                              {item.subject}
                            </div>
                            {preview && !verificationCode && !activationLink && (
                              <div className="inbox-item-preview">{preview}</div>
                            )}

                            {/* Capsule Badges for OTP and Links */}
                            <div className="inbox-badges-row">
                              {verificationCode && (
                                <motion.button
                                  type="button"
                                  className="otp-badge"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void copyCode(verificationCode);
                                  }}
                                  aria-label={t('copyVerificationCode', [verificationCode])}
                                >
                                  <span className="inbox-action-label" aria-hidden="true">
                                    {t('codeLabel')}
                                  </span>
                                  <span className="otp-badge-code">{verificationCode}</span>
                                  <Copy size={12} aria-hidden="true" />
                                </motion.button>
                              )}
                              {activationLink && (
                                <button
                                  type="button"
                                  className="link-badge"
                                  onClick={(e) => void openActivationLink(e, activationLink)}
                                  aria-label={t('openVerificationLinkAriaLabel')}
                                >
                                  <span className="otp-badge-code">{t('openLink')}</span>
                                  <ChevronRight size={12} aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="inbox-item-open-button"
                            aria-label={t('openEmailFrom', [
                              t(item.read ? 'openEmail' : 'openUnreadEmail'),
                              senderLabel,
                              item.subject,
                            ])}
                            onClick={() => void openEmailInViewer(item)}
                          >
                            <ChevronRight
                              size={14}
                              className="inbox-item-open-chevron"
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      );
                    })
                  ) : (
                    <div className="hub-empty-state hub-empty-state--ready">
                      <span className="inbox-empty-art" aria-hidden="true">
                        <Inbox size={26} strokeWidth={1.4} />
                      </span>
                      <span className="hub-empty-copy">
                        <strong>{t('inboxWaitingTitle')}</strong>
                        <span>{t('inboxWaitingDescription')}</span>
                      </span>
                    </div>
                  )}
                </div>
              </motion.div>
            ) : (
              <>
                <div className="inbox-header-row">
                  <div className="inbox-title-group">
                    <Inbox size={16} className="inbox-title-icon" aria-hidden="true" />
                    <span className="inbox-title-text" role="heading" aria-level={2}>
                      {t('recentMessages')}
                    </span>
                    {inbox.length > 0 && (
                      <span
                        className="inbox-count"
                        aria-label={t('messagesCount', [String(inbox.length)])}
                      >
                        {inbox.length}
                      </span>
                    )}
                  </div>
                </div>
                {syncError && (
                  <div className="hub-empty-state hub-empty-state--action" role="alert">
                    <AlertCircle
                      size={18}
                      strokeWidth={1.7}
                      color="var(--gf-coral)"
                      aria-hidden="true"
                    />
                    <span className="hub-empty-text">{syncError}</span>
                    <button
                      type="button"
                      className="view-all-btn"
                      onClick={() => void checkInbox(true)}
                      disabled={checking}
                    >
                      {checking ? t('retryingEllipsis') : t('retry')}
                    </button>
                  </div>
                )}
                <div className="inbox-list-default">
                  {inbox.length > 0 ? (
                    inbox.slice(0, 50).map((item: Email) => {
                      // Use intelligently extracted payload maps
                      const verificationCode = emailOTPs[item.id] || null;
                      const activationLink = emailLinks[item.id] || null;
                      const emailTimestamp = getEmailTimestamp(item);
                      const senderLabel = getSenderLabel(
                        item.from,
                        item.subject,
                        activationLink,
                        item.htmlBody || item.textBody || item.body || item.snippet
                      );

                      return (
                        <div key={item.id} className="inbox-item-default">
                          {/* Avatar */}
                          <EmailAvatar
                            from={item.from}
                            subject={item.subject}
                            website={activationLink}
                            content={item.htmlBody || item.textBody || item.body || item.snippet}
                            className="inbox-item-avatar"
                          >
                            {!item.read && (
                              <div className="unread-dot" title={t('unread')} aria-hidden="true" />
                            )}
                          </EmailAvatar>

                          {/* Content */}
                          <div className="inbox-content-default">
                            <div className="inbox-header-default">
                              <div
                                className="inbox-from-default truncate"
                                {...getLangAttr(item.from)}
                              >
                                {senderLabel}
                              </div>
                              <div className="inbox-date-default">
                                {emailTimestamp === null
                                  ? t('dateUnavailable')
                                  : formatRelativeTime(emailTimestamp)}
                              </div>
                            </div>
                            <div
                              className="inbox-subject-default truncate"
                              {...getLangAttr(item.subject)}
                            >
                              {item.subject}
                            </div>

                            {/* Capsule Badges */}
                            <div className="inbox-badges-default">
                              {verificationCode && (
                                <motion.button
                                  type="button"
                                  className="otp-badge"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void copyCode(verificationCode);
                                  }}
                                  aria-label={t('copyVerificationCode', [verificationCode])}
                                >
                                  <Hash size={12} aria-hidden="true" />
                                  <span className="otp-badge-code">{verificationCode}</span>
                                  <Copy size={12} aria-hidden="true" />
                                </motion.button>
                              )}
                              {activationLink && (
                                <button
                                  type="button"
                                  className="link-badge"
                                  onClick={(e) => void openActivationLink(e, activationLink)}
                                  aria-label={t('openVerificationLinkAriaLabel')}
                                >
                                  {t('verifyLink')}
                                  <ChevronRight size={12} aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            className="inbox-item-open-button"
                            aria-label={t('openEmailFrom', [
                              t(item.read ? 'openEmail' : 'openUnreadEmail'),
                              senderLabel,
                              item.subject,
                            ])}
                            onClick={() => void openEmailInViewer(item)}
                          >
                            <ChevronRight
                              size={14}
                              className="inbox-item-open-chevron"
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      );
                    })
                  ) : (
                    <div className="inbox-empty-card">
                      <div className="inbox-empty-container">
                        <div className="inbox-empty-icon">
                          <Inbox size={32} strokeWidth={1.5} className="email-empty-icon" />
                        </div>
                        <div className="inbox-empty-title">{t('inboxIsEmpty')}</div>
                        <div className="inbox-empty-desc">{t('messagesWillAppear')}</div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="memphis-card missing-identity-card">
          <div className="missing-identity-icon-box">
            <Mail size={52} color="var(--gf-primary)" className="icon-faded" />
          </div>
          <h3 className="missing-identity-title">{t('identityRequired')}</h3>
          <p className="no-identity-desc">{t('generateIdentityMessage')}</p>
          <Button
            variant="primary"
            className="generate-identity-btn"
            onClick={onGenerate}
            loading={syncing}
            leftIcon={<Zap size={18} fill="white" />}
          >
            {syncing ? t('syncingIdentity') : t('generateIdentity')}
          </Button>
        </div>
      )}

      <ConfirmModal
        isOpen={showConfirm}
        title={t('confirmGenerateEmailTitle')}
        message={t('confirmGenerateEmailMessage')}
        confirmText={t('generateEmailConfirm')}
        cancelText={t('cancel')}
        onConfirm={() => {
          setShowConfirm(false);
          onGenerate();
        }}
        onCancel={() => setShowConfirm(false)}
        isDestructive={true}
      />

      <EmailViewerModal
        messageKey={viewerEmail ? String(viewerEmail.id) : null}
        message={
          viewerEmail
            ? {
                subject: viewerEmail.subject,
                from: viewerEmail.from,
                date: viewerEmail.date,
                snippet: viewerEmail.snippet,
                body: viewerEmail.body,
                textBody: viewerEmail.textBody,
                htmlBody: viewerEmail.htmlBody,
                otp: viewerOtp,
                link: viewerLink,
              }
            : null
        }
        loading={viewerLoading}
        error={viewerError}
        onClose={closeViewer}
        onToast={onToast}
      />
    </div>
  );
};

export default EmailGenerator;
