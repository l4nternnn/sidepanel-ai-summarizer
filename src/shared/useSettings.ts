import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { browser, type Browser } from 'wxt/browser';
import { send } from './client';
import { translator, type MessageKey } from './i18n';
import { publicView } from './profiles';
import { watchSystemTheme } from './theme';
import type { Mutate, PublicSettings, SettingsRequest, UiLanguage } from './types';

const keys = ['profiles', 'activeProfileId', 'templates', 'activeTemplateId', 'outputLanguage', 'theme', 'uiLanguage'] as const;

// Storage and runtime messages can serialize flat profile/template fields in different orders.
function matches(value: unknown, expected: unknown) {
  if (!Array.isArray(value) || !Array.isArray(expected)) return value === expected;
  return value.length === expected.length && value.every((row, index) => {
    const other = expected[index];
    return row && other && Object.keys({ ...row, ...other }).every(key => row[key] === other[key]);
  });
}

export const Language = createContext<UiLanguage>('zh-CN');
const cacheKey = 'edge-ai-ui-language';

function cachedLanguage(): UiLanguage {
  try {
    return localStorage.getItem(cacheKey) === 'en' ? 'en' : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

export function useLanguage() {
  const language = useContext(Language);
  return { language, tr: translator(language) };
}

export function useSettings(title: 'optionsTitle' | 'panelTitle') {
  const [settings, setSettings] = useState<PublicSettings>();
  const [error, setError] = useState<MessageKey>();
  const version = useRef(0);
  const writing = useRef(0);
  const latest = useRef<PublicSettings | undefined>(undefined);
  const pending = useRef(new Map<typeof keys[number], unknown>());
  const [initialLanguage] = useState(cachedLanguage);
  const language = settings?.uiLanguage ?? initialLanguage;
  const tr = translator(language);

  function reconcile() {
    if (writing.current) return;
    const changed = [...pending.current].some(([key, value]) => !latest.current || !matches(value, latest.current[key]));
    pending.current.clear();
    if (changed) refresh();
  }

  async function sync(request: SettingsRequest, reportError = true) {
    const write = request.type !== 'get-profile';
    if (write) writing.current++;
    const current = ++version.current;
    const result = await send(request);
    if (current === version.current) {
      if ('error' in result) {
        if (reportError) setError(result.errorKey);
      } else {
        latest.current = result;
        setError(undefined);
        setSettings(result);
      }
    }
    if (write) {
      writing.current--;
      reconcile();
    }
    return result;
  }

  const mutate: Mutate = request => sync(request, false);

  function refresh() {
    if (!writing.current) void sync({ type: 'get-profile' });
  }

  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.title = translator(language)(title);
  }, [language, title]);
  useEffect(() => {
    if (!settings?.uiLanguage) return;
    try {
      localStorage.setItem(cacheKey, settings.uiLanguage);
    } catch {
      // The background setting remains authoritative when the page cache is unavailable.
    }
  }, [settings?.uiLanguage]);
  useEffect(() => settings?.theme ? watchSystemTheme(settings.theme) : undefined, [settings?.theme]);
  useEffect(() => {
    function changed(changes: Record<string, Browser.storage.StorageChange>, areaName: string) {
      if (areaName !== 'local') return;
      // onChanged may arrive before or after the write response. Never queue raw keys.
      for (const key of keys) {
        const change = changes[key];
        if (!change) continue;
        const value = change.newValue;
        pending.current.set(key, key === 'profiles' && Array.isArray(value) ? value.map(publicView) : value);
      }
      reconcile();
    }
    refresh();
    window.addEventListener('focus', refresh);
    browser.storage.onChanged.addListener(changed);
    return () => {
      window.removeEventListener('focus', refresh);
      browser.storage.onChanged.removeListener(changed);
    };
  }, []);

  return { settings, setSettings, sync, mutate, language, tr, error: error && tr(error) };
}
