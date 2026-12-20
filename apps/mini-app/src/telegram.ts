/** Telegram WebApp SDK glue */
import { unlockSounds } from './sounds';

export interface TelegramWebApp {
  initData: string;
  /** Unsigned payload of the t.me/bot?startapp=... deep link (referrals) */
  initDataUnsafe?: { start_param?: string };
  colorScheme: 'light' | 'dark';
  expand(): void;
  ready(): void;
  disableVerticalSwipes?(): void;
  openInvoice?(url: string, callback?: (status: InvoiceStatus) => void): void;
  openTelegramLink?(url: string): void;
  BackButton?: {
    isVisible: boolean;
    show(): void;
    hide(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
  };
}

export type InvoiceStatus = 'paid' | 'failed' | 'pending' | 'cancelled' | 'closed';

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function getWebApp(): TelegramWebApp | null {
  return window.Telegram?.WebApp ?? null;
}

export function getInitData(): string {
  return getWebApp()?.initData ?? '';
}

/** startapp payload of this launch (ref_<tgId> for referral links) */
export function getStartParam(): string {
  return getWebApp()?.initDataUnsafe?.start_param ?? '';
}

export function haptic(type: 'light' | 'medium' | 'heavy' | 'success' | 'error' = 'light'): void {
  // every tap may unlock SFX playback for iOS WebViews
  unlockSounds();
  const wa = getWebApp();
  if (!wa?.HapticFeedback) return;
  if (type === 'success' || type === 'error') {
    wa.HapticFeedback.notificationOccurred(type);
  } else {
    wa.HapticFeedback.impactOccurred(type);
  }
}

/** Open a Telegram Stars invoice; resolves with the final status.
 *  Outside Telegram (browser dev) it resolves with 'cancelled'. */
export function openInvoice(url: string): Promise<InvoiceStatus> {
  return new Promise((resolve) => {
    const wa = getWebApp();
    if (!wa?.openInvoice) {
      resolve('cancelled');
      return;
    }
    let settled = false;
    const finish = (status: InvoiceStatus) => {
      if (settled) return;
      settled = true;
      resolve(status);
    };
    wa.openInvoice(url, (status) => finish(status));
  });
}

/** Open a t.me link inside Telegram (gift pages, chats). Falls back to a new tab */
export function openTelegramLink(url: string): void {
  const wa = getWebApp();
  if (wa?.openTelegramLink) {
    wa.openTelegramLink(url);
    return;
  }
  window.open(url, '_blank');
}

/** Show Telegram BackButton wired to cb; returns a cleanup fn */
export function useBackButtonImpl(show: boolean, cb: () => void): () => void {
  const wa = getWebApp();
  const bb = wa?.BackButton;
  if (!bb) return () => {};
  if (show) {
    bb.onClick(cb);
    bb.show();
    return () => {
      bb.offClick(cb);
      bb.hide();
    };
  }
  bb.hide();
  return () => {};
}

export function setupTelegram(): void {
  const wa = getWebApp();
  if (!wa) return;
  wa.ready();
  wa.expand();
  // disableVerticalSwipes() BREAKS page scrolling on Android Telegram builds
  // (the parent consumes the vertical gesture) — apply it on iOS only, where
  // it correctly disables the swipe-to-close gesture
  const isIOS = /iPad|iPhone|iPod/i.test(navigator.userAgent);
  if (isIOS) wa.disableVerticalSwipes?.();
}
