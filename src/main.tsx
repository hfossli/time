import '@fontsource-variable/inter';
import './styles/app.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Root } from './App.tsx';
import { watchFilter } from './filterNotice.ts';
import { watchHoveredDay } from './hoverDay.ts';
import { queryClient } from './store/data.ts';

watchFilter();
watchHoveredDay();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Root />
    </QueryClientProvider>
  </StrictMode>,
);
