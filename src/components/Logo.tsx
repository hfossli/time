import { useId } from 'react';

// The Time mark: a stopwatch with the time tracked so far as a wedge. The same drawing as
// public/favicon.svg — change both together.
export function Logo({ size = 22 }: { size?: number }) {
  const gradient = useId();
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b93ff" />
          <stop offset="1" stopColor="#4a54c6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${gradient})`} />
      <rect x="13" y="3.4" width="6" height="2.8" rx="1.4" fill="#fff" />
      <path d="M15.2 6h1.6v2.6h-1.6z" fill="#fff" />
      <circle cx="16" cy="17.5" r="9" fill="none" stroke="#fff" strokeWidth="2.8" />
      <path d="M16 17.5V11.6a5.9 5.9 0 0 1 5.11 8.85z" fill="#fff" />
    </svg>
  );
}
