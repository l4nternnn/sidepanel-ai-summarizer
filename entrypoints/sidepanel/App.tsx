import { ArrowLeft, FileText, Globe, History, Monitor, Moon, Settings, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { browser, type Browser } from 'wxt/browser';
import { Language, useSettings } from '../../src/shared/useSettings';
import type { MessageKey } from '../../src/shared/i18n';
import { profileName } from '../../src/shared/profiles';
import { findPage } from '../../src/shared/history';
import { videoTarget } from '../../src/shared/url';
import type { PendingSelection, SelectionMessage, SummaryRecord, ThemeMode } from '../../src/shared/types';
import { HistoryView } from './HistoryView';
import { SelectionSummary } from './SelectionSummary';
import { Summary } from './Summary';

const THEME_ORDER: ThemeMode[] = ['system', 'light', 'dark'];

export default function Panel() {
  const [tab, setTab] = useState<Browser.tabs.Tab | null>();
  const [cached, setCached] = useState<SummaryRecord>();
  const [selection, setSelection] = useState<PendingSelection>();
  const [history, setHistory] = useState(false);
  const [cacheError, setCacheError] = useState<MessageKey | ''>('');
  const { settings, setSettings, sync, language, tr, error } = useSettings('panelTitle');
  const consumedSelection = useRef('');

  useEffect(() => {
    let disposed = false;
    async function accept(task?: PendingSelection) {
      if (!task?.id || !task.text.trim()) return;
      const [active] = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
      if (disposed || active?.id == null || active.id !== task.tabId || consumedSelection.current === task.id) return;
      consumedSelection.current = task.id;
      try {
        void browser.storage.session?.remove('pendingSelection').catch(() => {});
      } catch {
        // Ignore unimplemented session storage stub.
      }
      setHistory(false);
      setSelection(task);
    }
    try {
      void browser.storage.session?.get<{ pendingSelection?: PendingSelection }>('pendingSelection')
        .then(data => accept(data?.pendingSelection)).catch(() => {});
    } catch {
      // Ignore unimplemented session storage stub.
    }
    const listener = (message: SelectionMessage, sender: Browser.runtime.MessageSender) => {
      if (sender?.tab || (sender?.id && sender.id !== browser.runtime.id)) return;
      if (message?.type === 'selection-ready') void accept(message.task);
    };
    browser.runtime.onMessage.addListener(listener);
    return () => {
      disposed = true;
      browser.runtime.onMessage.removeListener(listener);
    };
  }, []);

  useEffect(() => {
    let revision = 0;
    let target = '';
    async function refresh() {
      const current = ++revision;
      const [active] = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
      if (current !== revision) return;
      const key = `${active?.id}:${active?.url}`;
      if (target !== key) {
        setTab(undefined);
        setCacheError('');
        const record = active?.url && /^https?:\/\//i.test(active.url)
          ? await findPage(active.url).catch(() => {
            if (current === revision) setCacheError('cacheFailed');
          }) : undefined;
        if (current !== revision) return;
        setCached(record || undefined);
        target = key;
      }
      setTab(active ?? null);
    }
    function update(_: number, changes: Browser.tabs.OnUpdatedInfo) {
      if (changes.url !== undefined || changes.title !== undefined) void refresh();
    }
    void refresh();
    browser.tabs.onActivated.addListener(refresh);
    browser.tabs.onUpdated.addListener(update);
    return () => {
      revision++;
      browser.tabs.onActivated.removeListener(refresh);
      browser.tabs.onUpdated.removeListener(update);
    };
  }, [history]);

  const theme = settings?.theme ?? 'system';
  function cycleTheme() {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length]!;
    if (settings) setSettings({ ...settings, theme: next });
    void sync({ type: 'set-theme', theme: next });
  }

  const url = tab?.url ?? '';
  const video = url && /^https?:\/\//i.test(url) ? videoTarget(new URL(url)) : undefined;
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  if (!settings && !error) return null;
  const themeTitle = tr('currentTheme', tr(theme));
  return (
    <Language value={language}><main className="panel-shell mx-auto max-w-2xl px-3 pb-6">
      <header className="panel-header flex items-center gap-1 py-2.5">
        <h1 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
          <FileText size={17} className="accent shrink-0" /><span className="truncate">{tr('panelTitle')}</span>
        </h1>
        <button className="accent ml-auto shrink-0 px-1.5 text-xs" title={tr('switchLanguage')} aria-label={tr('switchLanguage')}
          onClick={() => void sync({ type: 'set-ui-language', language: language === 'en' ? 'zh-CN' : 'en' })}>
          {language === 'en' ? 'ZH' : 'EN'}
        </button>
        <button className="accent shrink-0 px-1.5 text-xs" title={history ? tr('backPage') : tr('history')}
          aria-label={history ? tr('backPage') : tr('history')} onClick={() => {
          setSelection(undefined);
          if (history) setTab(undefined);
          setHistory(!history);
        }}>
          {history ? <ArrowLeft size={15} /> : <History size={15} />}
          <span className="max-[380px]:hidden">{history ? tr('backPage') : tr('history')}</span>
        </button>
        <button className="icon shrink-0" title={themeTitle} aria-label={themeTitle}
          onClick={cycleTheme}><ThemeIcon size={16} /></button>
        <button className="icon shrink-0" title={tr('openSettings')} aria-label={tr('openSettings')} onClick={() => void browser.runtime.openOptionsPage()}>
          <Settings size={16} />
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {settings && <div className="mt-2.5 grid grid-cols-2 gap-2">
        <label className="min-w-0 text-xs">{tr('currentModel')}
          <select value={settings.activeProfileId} onChange={e => {
            const id = e.target.value;
            setSettings({ ...settings, activeProfileId: id });
            void sync({ type: 'activate-profile', id });
          }}>
            {settings.profiles.map(p => <option key={p.id} value={p.id}>{profileName(p.name, language)}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-xs">{tr('currentTemplate')}
          <select value={settings.activeTemplateId} onChange={e => {
            const id = e.target.value;
            setSettings({ ...settings, activeTemplateId: id });
            void sync({ type: 'activate-template', id });
          }}>
            {settings.templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      </div>}
      {history ? settings && <HistoryView tab={tab} profileId={settings.activeProfileId} />
        : selection ? settings && <SelectionSummary key={selection.id} task={selection} settings={settings}
          onBack={() => setSelection(undefined)} /> : <>
      {cacheError && <p role="alert">{tr(cacheError)}</p>}
      {tab && (
        <section className="page-card my-3">
          <p className="accent text-xs font-medium">{video?.sourceType === 'youtube' ? tr('youtube') : video ? tr('bilibili') : tr('webpage')}</p>
          <h2 className="mt-0.5 line-clamp-3 text-sm font-semibold">{tab.title || cached?.title || tr('currentPage')}</h2>
          <div className="muted mt-1 flex items-center gap-1.5 text-xs">
            <Globe size={13} className="shrink-0" /><span className="truncate" title={url}>{url}</span>
          </div>
        </section>
      )}
      {tab === undefined ? <p className="muted mt-3" role="status">{tr('readingTab')}</p>
        : tab?.id != null && /^https?:\/\//i.test(url)
          ? settings && <Summary key={`${tab.id}:${url}`} tabId={tab.id} url={url} settings={settings} cached={cached} onSaved={setCached} />
          : <p role="alert">{tr('restricted')}</p>}
      </>}
    </main></Language>
  );
}
