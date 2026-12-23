(() => {
  let saved = null;
  try {
    const raw = localStorage.getItem('terraco.theme');
    if (raw === 'dark' || raw === 'light') saved = raw;
  } catch {}
  const dark = saved ? saved === 'dark' : Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#12131a' : '#faf9f7');
})();
