import { useEffect } from 'react';

let innerBack: (() => void) | null = null;

/** Nested screens (a profile inside a list, a chat inside the inbox) register
 *  their own back step: the Telegram BackButton unwinds them before leaving
 *  the section. Returns true when a nested step was consumed */
export function popInnerBack(): boolean {
  const fn = innerBack;
  if (!fn) return false;
  fn();
  return true;
}

export function useInnerBack(active: boolean, onBack: () => void): void {
  useEffect(() => {
    if (!active) return;
    innerBack = onBack;
    return () => {
      if (innerBack === onBack) innerBack = null;
    };
  }, [active, onBack]);
}
