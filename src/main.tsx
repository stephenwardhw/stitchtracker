import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (import.meta.env.DEV) {
  // Clean up any stale dev-sw.js registrations left from previous sessions so Firefox does not loop
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const reg of regs) {
          const url = reg.active?.scriptURL || reg.installing?.scriptURL || reg.waiting?.scriptURL || '';
          if (url.includes('dev-sw.js')) {
            void reg.unregister();
          }
        }
      })
      .catch(() => {});
  }
} else {
  registerSW({ immediate: false });
}

createRoot(document.getElementById('root')!).render(<App />);
