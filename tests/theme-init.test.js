import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';

test.each([
  ['sidepanel', 'dark', false, 'dark'],
  ['options', 'light', true, 'light'],
  ['sidepanel', 'system', true, 'dark'],
])('%s 在主包加载前应用缓存主题 %s', (page, saved, systemDark, expected) => {
  const html = readFileSync(`entrypoints/${page}/index.html`, 'utf8');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const init = doc.head.querySelector('script, link[rel="stylesheet"]');
  expect(init?.matches('script[src="/theme-init.js"]:not([async],[defer],[type="module"])')).toBe(true);
  expect(doc.querySelector('script:not([src])')).toBeNull();

  localStorage.setItem('edge-ai-theme', saved);
  runInNewContext(readFileSync('public/theme-init.js', 'utf8'), {
    document: doc, localStorage, matchMedia: () => ({ matches: systemDark }),
  });
  expect(doc.documentElement.dataset.theme).toBe(expected);
  expect(doc.documentElement.style.colorScheme).toBe(expected);
});
