// Copyright (c) 2026 Ajinkya Naik. All rights reserved. See LICENSE.
// "Install as an app" support: the service worker, and the browser's install prompt.
import { useEffect, useState } from 'react';
import { inAppBrowser } from './InAppBanner.jsx';

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
// iPadOS reports itself as a Mac, so also check for touch.
export const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
// Safari is the only iOS browser that can add a web app to the home screen... on iOS 16.4+ others can too,
// but they show the same Share > Add to Home Screen steps, so one set of instructions covers them.
// Phones and tablets only: on laptops and desktops the app is never offered.
export const isMobile = isIOS || /Android|Mobi/i.test(ua);
export const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

// Chrome, Edge and Samsung Internet fire this once, often before React has rendered, so it is caught here.
let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach(f => f());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; notify(); });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; notify(); });
}
let installed = false;

// "Not now" hides the offer for a week. On iPhone, reading the steps hides it for a month, since iOS
// can't tell a website whether it was added to the Home Screen.
const DISMISS_KEY = 'pmpml-install-hidden-until';
const dismissed = () => { try { return Date.now() < Number(localStorage.getItem(DISMISS_KEY) || 0); } catch { return false; } };
export function hideInstall(days) {
  try { localStorage.setItem(DISMISS_KEY, String(Date.now() + days * 864e5)); } catch { /* private mode */ }
  notify();
}

export function registerServiceWorker() {
  // Only in built copies: in the dev server it would cache files that change on every save.
  if (import.meta.env.MODE !== 'production' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

// What the install button should do: 'prompt' (the browser's own dialog), 'ios' (show the Share steps), or null.
export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick(n => n + 1); listeners.add(f); return () => listeners.delete(f); }, []);
  if (!isMobile || installed || inAppBrowser || standalone() || dismissed()) return { mode: null };
  if (deferred) return {
    mode: 'prompt',
    install: async () => {
      const e = deferred; deferred = null; notify();
      try { await e.prompt(); await e.userChoice; } catch { /* closed, or not allowed */ }
    },
  };
  if (isIOS) return { mode: 'ios' };
  return { mode: null };
}
