import { StrictMode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getError } from '@venizia/ignis-helpers/core';
import { createRoot } from 'react-dom/client';
import { App } from './app';

const queryClient = new QueryClient();

const container = document.getElementById('root');

if (!container) {
  throw getError({ message: '[main] Missing #root element in index.html' });
}

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
