// ─────────────────────────────────────────────────────────────────────
// Shared email-verification session reset helper.
//
// Consolidates the multi-store teardown performed whenever the user
// switches email address, rotates a Gmail alias, or changes email mode
// so popup, content FABs, notifications, and link history stay in sync.
// ─────────────────────────────────────────────────────────────────────

import { linkService } from '../services/linkService';
import { otpService } from '../services/otpService';
import { storageService } from '../services/storageService';
import { resetNotificationSession } from './notifications';

let gmailInboxFetchSeq = 0;

/** Advance and return the monotonic Gmail inbox fetch sequence counter. */
export function nextGmailInboxFetchSeq(): number {
  gmailInboxFetchSeq += 1;
  return gmailInboxFetchSeq;
}

/** Return the active Gmail inbox fetch sequence number. */
export function getGmailInboxFetchSeq(): number {
  return gmailInboxFetchSeq;
}

/** Invalidate any in-flight Gmail inbox fetch results from persisting stale data. */
export function invalidateGmailInboxFetches(): void {
  gmailInboxFetchSeq += 1;
}

/**
 * Reset transient OTP/link/inbox/notification state across stores and tabs
 * when starting a fresh email session. Accepts `resetEmailSession` to keep
 * background polling ownership acyclic.
 */
export async function resetVerificationSession(
  resetEmailSession: () => Promise<void>
): Promise<void> {
  // 1. Clear stale OTP so old codes cannot fire on the new email session.
  await otpService.clearLastOTP();

  // 2. Reset pending work, active waiters, and circuit breaker state.
  await resetEmailSession();

  // 3. Clear notification dedup cache so new-session alerts are not dropped.
  resetNotificationSession();

  // 4. Clear link activation history/queue so old verification links do not replay.
  linkService.clearHistory();

  // 5. Clear cached inboxes immediately so UI views show a clean slate.
  await storageService.set('inbox', []);
  invalidateGmailInboxFetches();
  await storageService.set('gmailInbox', []);
  await storageService.set('gmailSyncState', {});

  // 6. Broadcast RESET_STATE to all content scripts so FAB badges clear.
  if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
    chrome.tabs.query({}, (tabs) => {
      for (const tab of tabs) {
        if (tab.id) {
          chrome.tabs.sendMessage(tab.id, { action: 'RESET_STATE' }).catch(() => {
            // Ignore — tab may not have a content script (about:, chrome:, etc.).
          });
        }
      }
    });
  }
}
