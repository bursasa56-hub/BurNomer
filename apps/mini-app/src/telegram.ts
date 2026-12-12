/** Telegram WebApp SDK glue */

export interface TelegramWebApp {
  initData: string;
  colorScheme: 'light' | 'dark';
  expand(): void;
  ready(): void;
  disableVerticalSwipes?(): void;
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

export function haptic(type: 'light' | 'medium' | 'heavy' | 'success' | 'error' = 'light'): void {
  const wa = getWebApp();
  if (!wa?.HapticFeedback) return;
  if (type === 'success' || type === 'error') {
    wa.HapticFeedback.notificationOccurred(type);
  } else {
    wa.HapticFeedback.impactOccurred(type);
  }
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
  wa.disableVerticalSwipes?.();
}
