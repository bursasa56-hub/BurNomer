/** Telegram WebApp SDK glue */

export interface TelegramWebApp {
  initData: string;
  colorScheme: 'light' | 'dark';
  expand(): void;
  ready(): void;
  disableVerticalSwipes?(): void;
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

export function setupTelegram(): void {
  const wa = getWebApp();
  if (!wa) return;
  wa.ready();
  wa.expand();
  wa.disableVerticalSwipes?.();
}
