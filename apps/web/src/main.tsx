import * as Direction from '@radix-ui/react-direction';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { createQueryClient } from './app/query-client';
import './index.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('عنصر #root غير موجود في index.html');
}

createRoot(container).render(
  <StrictMode>
    <Direction.Provider dir="rtl">
      <QueryClientProvider client={createQueryClient()}>
        <App />
      </QueryClientProvider>
    </Direction.Provider>
  </StrictMode>,
);
