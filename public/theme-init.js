(() => {
  let mode = 'system';
  try {
    const saved = localStorage.getItem('edge-ai-theme');
    if (saved === 'light' || saved === 'dark') mode = saved;
  } catch {
    // Follow the system when storage is unavailable.
  }
  const theme = mode === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode;
  const root = document.documentElement;
  root.dataset.themeMode = mode;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
})();
