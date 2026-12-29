import { useEffect, useState } from 'react';

function detectDarkTheme(): boolean {
  if (typeof document === 'undefined') return true;
  const root = document.documentElement;
  if (root.getAttribute('data-printing') === 'true') return false;
  const dataTheme = root.getAttribute('data-theme');
  if (dataTheme === 'light') return false;
  if (dataTheme === 'dark') return true;
  if (root.classList.contains('light')) return false;
  if (root.classList.contains('dark')) return true;
  return true;
}

export function useIsDarkTheme(): boolean {
  const [isDark, setIsDark] = useState<boolean>(detectDarkTheme);

  useEffect(() => {
    const update = () => setIsDark(detectDarkTheme());
    update();

    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'data-printing'],
    });

    return () => observer.disconnect();
  }, []);

  return isDark;
}
