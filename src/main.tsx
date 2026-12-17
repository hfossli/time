import '@fontsource-variable/inter';
import '@fontsource-variable/archivo/wdth.css';
import './styles/app.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { watchFilter } from './filterNotice.ts';
import { watchHoveredDay } from './hoverDay.ts';
import { queryClient } from './store/data.ts';

watchFilter();
watchHoveredDay();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
