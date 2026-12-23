import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { LocaleRoot } from './i18n/LocaleRoot';
import '@fontsource-variable/onest/wght.css';
import '@fontsource-variable/unbounded/wght.css';
import './styles/tokens.css';
import './styles/base.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // SSE keeps the data fresh, so aggressive refetching is unnecessary.
      refetchOnWindowFocus: false,
      staleTime: 10_000,
      retry: 1,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <LocaleRoot>
          <App />
        </LocaleRoot>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
