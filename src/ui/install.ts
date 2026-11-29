// "Install app" support. beforeinstallprompt can fire before React mounts, so we capture it at module load
// (this module is imported by the Settings screen, which is part of the initial bundle).
import { useCallback, useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // keep it for our own button instead of the browser mini-infobar
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installedNow = true;
    notify();
  });
}

function isStandalone(): boolean {
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true;
  } catch {
    /* ignore */
  }
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isIOS(): boolean {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac, but has touch points.
  return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export type InstallMode = 'installed' | 'prompt' | 'ios' | 'none';

function getMode(): InstallMode {
  if (installedNow || isStandalone()) return 'installed';
  if (deferred) return 'prompt';
  if (isIOS()) return 'ios';
  return 'none';
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  let mq: MediaQueryList | null = null;
  try {
    mq = window.matchMedia('(display-mode: standalone)');
    mq.addEventListener('change', cb);
  } catch {
    /* ignore */
  }
  return () => {
    listeners.delete(cb);
    mq?.removeEventListener('change', cb);
  };
}

/** Which install hint to show, plus a function that opens the browser's install prompt. */
export function useInstall(): { mode: InstallMode; install: () => Promise<boolean> } {
  const mode = useSyncExternalStore(subscribe, getMode, () => 'none' as InstallMode);
  const install = useCallback(async () => {
    const e = deferred;
    if (!e) return false;
    await e.prompt();
    const { outcome } = await e.userChoice;
    deferred = null; // a prompt event can only be used once
    notify();
    return outcome === 'accepted';
  }, []);
  return { mode, install };
}
