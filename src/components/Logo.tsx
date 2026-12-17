import { useId } from 'react';

// The Logo: a slice of the day pulled out of the clock face — tracked time. Same drawing as
// public/favicon.svg (keep them in step).
export function Logo({ size = 20 }: { size?: number }) {
  const id = useId();
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b93ff" />
          <stop offset="1" stopColor="#4a54c6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <path d="M16 16L22.01 22.01A8.5 8.5 0 1 1 16 7.5Z" fill="#fff" fillOpacity=".3" />
      <path d="M17.11 15.54V6.04A9.5 9.5 0 0 1 23.83 22.26Z" fill="#fff" />
    </svg>
  );
}
