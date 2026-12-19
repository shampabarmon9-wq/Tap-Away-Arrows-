import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const w = window as unknown as {
  Capacitor?: { isNativePlatform?: () => boolean };
};
const isNativeCapacitor = Boolean(
  w.Capacitor && (typeof w.Capacitor.isNativePlatform !== 'function' || w.Capacitor.isNativePlatform())
);

if ('serviceWorker' in navigator) {
  if (isNativeCapacitor) {
    // Inside Android APK: remove any stale SW/caches so new APK builds always run fresh code
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => r.unregister().catch(() => {})))
      .catch(() => {});
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => keys.forEach((k) => caches.delete(k).catch(() => {})))
        .catch(() => {});
    }
  } else if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
