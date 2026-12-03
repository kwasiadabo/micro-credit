import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import '@fontsource-variable/inter';
import '@fontsource-variable/montserrat';
import './index.css';
import { AuthProvider } from './lib/auth.jsx';
import App from './App.jsx';
import DocumentViewer from './components/DocumentViewer.jsx';
import { startClientContext } from './lib/clientContext.js';

startClientContext(); // device and (if allowed) location, recorded with each action in the audit log

// The service worker (offline app shell for the field app) runs only in the built app, not under the dev server.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: (n, err) => n < 2 && err?.status >= 500, refetchOnWindowFocus: false } },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
          <DocumentViewer />
          {/* Phones/tablets: top, clear of the bottom tab bar and thumb zone; desktop: bottom-right, clear of page actions. */}
          <Toaster richColors position={typeof window !== 'undefined' && window.innerWidth < 1024 ? 'top-center' : 'bottom-right'} closeButton />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
