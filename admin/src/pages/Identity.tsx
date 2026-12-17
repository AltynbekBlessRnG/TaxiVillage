import React, { useLayoutEffect, useState } from 'react';

const paths = {
  back: 'M20 12H4m7-7-7 7 7 7',
  next: 'm9 6 6 6-6 6',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M18 18l1.4 1.4M5 19l1-1M18 6l1-1',
  moon: 'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z',
  admin: 'M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z',
  pin: 'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 0 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  car: 'M2 17v-5l2-2 2-5h12l2 5 2 2v5H2ZM4 10h16M4 17v2h3v-2m10 0v2h3v-2M5 13.5h3m8 0h3M10 3h4',
  food: 'M2 17h20m-18 0a8 8 0 0 1 16 0M4 20h16M12 9V6m-1 0h2M7 13q1-2 3-2',
  home: 'M3 11 12 3l9 8v10h-6v-7H9v7H3Z',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2',
  money: 'M2 5h20v14H2zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM5 12h.1M19 12h.1',
  trend: 'M3 18V6m6 12v-7m6 7V8m6 10V3',
  gift: 'M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C2 9 4 2 7 3q3 0 5 6c10 0 8-7 5-6q-3 0-5 6',
  ticket: 'M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4ZM15 5v3m0 3v2m0 3v3',
  alert: 'M12 3 2 21h20ZM12 10v4m0 3v.2',
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 36 42" fill="currentColor" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M18 41C14 35 1 25 1 17a17 17 0 1 1 34 0c0 8-13 18-17 24ZM7 16l11-9 11 9-2 2-2-1v6h-5v-6h-4v6h-5v-6l-2 1Z"
        />
        <path d="M18 23c8 4-9 4 0 13" fill="none" stroke="var(--page)" strokeWidth="2.5" />
      </svg>
      <span>
        Zhetysu <em>Go</em>
      </span>
    </div>
  );
}

export function ThemeToggle() {
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem('zhetysu-admin-theme') === 'light';
    } catch {
      return false;
    }
  });
  useLayoutEffect(() => {
    const theme = light ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('zhetysu-admin-theme', theme);
    } catch {
      /* Private browsing */
    }
  }, [light]);
  return (
    <button type="button" className="theme-toggle" onClick={() => setLight(!light)}>
      <Icon name={light ? 'moon' : 'sun'} />
      {light ? 'Тёмная тема' : 'Светлая тема'}
    </button>
  );
}
