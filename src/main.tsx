import '@fontsource-variable/inter';
import './styles/app.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { watchFilter } from './filterNotice.ts';
import { watchHoveredDay } from './hoverDay.ts';
import { language } from './lib/i18n.ts';
import { queryClient } from './store/data.ts';

document.documentElement.lang = language;
watchFilter();
watchHoveredDay();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
