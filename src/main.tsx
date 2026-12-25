import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/jetbrains-mono';
import './styles/index.css';
import App from './App';
import { useAppStore } from './store/useAppStore';

// PWA shortcut deep links (/index.html?view=search|library|profile) → route.
const shortcut = new URLSearchParams(window.location.search).get('view');
if (shortcut === 'home' || shortcut === 'search' || shortcut === 'library' || shortcut === 'profile') {
  useAppStore.getState().navigate(shortcut);
  window.history.replaceState(null, '', window.location.pathname);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline shell: register the service worker in production builds only.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .catch((err) => console.warn('[AR MUSIC] Service worker registration failed', err));
  });
}
