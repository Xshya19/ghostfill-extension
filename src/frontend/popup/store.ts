import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { storageService } from '../../services/storageService';
import { EmailAccount } from '../../types';
import { GmailMessage, GmailProfile, AliasHistoryItem } from '../../types/email.types';

// Advanced State Management for GhostFill 3.0
// Persisted state using Zustand
export interface AppState {
  view: 'hub' | 'email' | 'password' | 'otp' | 'aliases';
  setView: (view: 'hub' | 'email' | 'password' | 'otp' | 'aliases') => void;
  emailAccount: EmailAccount | null;
  setEmailAccount: (email: EmailAccount | null) => void;
  loading: boolean;
  setLoading: (loading: boolean) => void;
  toast: string | null;
  setToast: (toast: string | null) => void;
  isFirstTime: boolean;
  setIsFirstTime: (isFirstTime: boolean) => void;

  // Gmail Alias Feature states
  gmailBase: string | null;
  setGmailBase: (email: string | null) => void;
  aliasHistory: AliasHistoryItem[];
  setAliasHistory: (history: AliasHistoryItem[]) => void;
  addAliasToHistory: (item: AliasHistoryItem) => void;
  clearAliasHistory: () => void;
  gmailAliasType: 'combined';
  setGmailAliasType: (type: 'combined') => void;
  preferredEmailType: 'disposable' | 'gmail' | 'zoho' | 'microsoft';
  setPreferredEmailType: (type: 'disposable' | 'gmail' | 'zoho' | 'microsoft') => void;

  // Selected Real Email Provider (Gmail, Zoho Mail, Microsoft Outlook)
  selectedRealProvider: 'gmail' | 'zoho' | 'microsoft';
  setSelectedRealProvider: (provider: 'gmail' | 'zoho' | 'microsoft') => void;

  // Gmail OAuth2 connection states
  gmailConnected: boolean;
  setGmailConnected: (connected: boolean) => void;
  gmailProfile: GmailProfile | null;
  setGmailProfile: (profile: GmailProfile | null) => void;
  gmailInbox: GmailMessage[];
  setGmailInbox: (messages: GmailMessage[]) => void;
  gmailInboxLoading: boolean;
  setGmailInboxLoading: (loading: boolean) => void;
  gmailInboxError: string | null;
  setGmailInboxError: (error: string | null) => void;
  gmailIsManual: boolean;
  setGmailIsManual: (isManual: boolean) => void;

  // Zoho Mail connection states
  zohoConnected: boolean;
  setZohoConnected: (connected: boolean) => void;
  zohoProfile: { accountId: string; email: string; displayName: string } | null;
  setZohoProfile: (
    profile: { accountId: string; email: string; displayName: string } | null
  ) => void;

  // Microsoft Outlook connection states
  microsoftConnected: boolean;
  setMicrosoftConnected: (connected: boolean) => void;
  microsoftProfile: { userId: string; email: string; displayName: string } | null;
  setMicrosoftProfile: (
    profile: { userId: string; email: string; displayName: string } | null
  ) => void;

  // Current tab hostname (read once on mount by Hub)
  currentTabHostname: string | null;
  setCurrentTabHostname: (hostname: string | null) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      view: 'hub',
      setView: (view) => set((state) => (state.view === view ? state : { view })),
      emailAccount: null,
      setEmailAccount: (emailAccount) =>
        set((state) => (state.emailAccount === emailAccount ? state : { emailAccount })),
      loading: false,
      setLoading: (loading) => set((state) => (state.loading === loading ? state : { loading })),
      toast: null,
      setToast: (toast) => set((state) => (state.toast === toast ? state : { toast })),
      isFirstTime: false,
      setIsFirstTime: (isFirstTime) =>
        set((state) => (state.isFirstTime === isFirstTime ? state : { isFirstTime })),

      // Gmail Alias initial states
      gmailBase: null,
      setGmailBase: (gmailBase) =>
        set((state) => (state.gmailBase === gmailBase ? state : { gmailBase })),
      aliasHistory: [],
      setAliasHistory: (aliasHistory) =>
        set((state) => (state.aliasHistory === aliasHistory ? state : { aliasHistory })),
      addAliasToHistory: (item) => {
        const current = get().aliasHistory;
        if (current.some((h) => h.alias === item.alias && h.website === item.website)) {
          return;
        }
        const MAX_HISTORY = 500;
        const updated = [item, ...current].slice(0, MAX_HISTORY);
        set({ aliasHistory: updated });
        void storageService.set('aliasHistory', updated);
      },
      clearAliasHistory: () => {
        set({ aliasHistory: [] });
        void storageService.set('aliasHistory', []);
      },
      gmailAliasType: 'combined',
      setGmailAliasType: () =>
        set((state) =>
          state.gmailAliasType === 'combined' ? state : { gmailAliasType: 'combined' }
        ),
      preferredEmailType: 'disposable',
      setPreferredEmailType: (preferredEmailType) =>
        set((state) =>
          state.preferredEmailType === preferredEmailType ? state : { preferredEmailType }
        ),

      // Selected Real Provider
      selectedRealProvider: 'gmail',
      setSelectedRealProvider: (selectedRealProvider) =>
        set((state) =>
          state.selectedRealProvider === selectedRealProvider ? state : { selectedRealProvider }
        ),

      // Gmail OAuth2 initial states
      gmailConnected: false,
      setGmailConnected: (gmailConnected) =>
        set((state) => (state.gmailConnected === gmailConnected ? state : { gmailConnected })),
      gmailProfile: null,
      setGmailProfile: (gmailProfile) =>
        set((state) => (state.gmailProfile === gmailProfile ? state : { gmailProfile })),
      gmailInbox: [],
      setGmailInbox: (gmailInbox) =>
        set((state) => (state.gmailInbox === gmailInbox ? state : { gmailInbox })),
      gmailInboxLoading: false,
      setGmailInboxLoading: (gmailInboxLoading) =>
        set((state) =>
          state.gmailInboxLoading === gmailInboxLoading ? state : { gmailInboxLoading }
        ),
      gmailInboxError: null,
      setGmailInboxError: (gmailInboxError) =>
        set((state) => (state.gmailInboxError === gmailInboxError ? state : { gmailInboxError })),
      gmailIsManual: false,
      setGmailIsManual: (gmailIsManual) =>
        set((state) => (state.gmailIsManual === gmailIsManual ? state : { gmailIsManual })),

      // Zoho Mail initial states
      zohoConnected: false,
      setZohoConnected: (zohoConnected) =>
        set((state) => (state.zohoConnected === zohoConnected ? state : { zohoConnected })),
      zohoProfile: null,
      setZohoProfile: (zohoProfile) =>
        set((state) => (state.zohoProfile === zohoProfile ? state : { zohoProfile })),

      // Microsoft Outlook initial states
      microsoftConnected: false,
      setMicrosoftConnected: (microsoftConnected) =>
        set((state) =>
          state.microsoftConnected === microsoftConnected ? state : { microsoftConnected }
        ),
      microsoftProfile: null,
      setMicrosoftProfile: (microsoftProfile) =>
        set((state) =>
          state.microsoftProfile === microsoftProfile ? state : { microsoftProfile }
        ),

      // Current tab hostname
      currentTabHostname: null,
      setCurrentTabHostname: (currentTabHostname) =>
        set((state) =>
          state.currentTabHostname === currentTabHostname ? state : { currentTabHostname }
        ),
    }),
    {
      name: 'ghostfill-popup-state',
      version: 2,
      migrate: (persistedState) => {
        const state = persistedState as Partial<AppState> | undefined;
        return {
          view: 'hub',
          isFirstTime: state?.isFirstTime ?? false,
        };
      },
      partialize: (state) => ({
        isFirstTime: state.isFirstTime,
      }),
    }
  )
);
