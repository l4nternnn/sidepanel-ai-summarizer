import { Check, Copy, Eye, EyeOff, PlugZap, Plus, Save, SlidersHorizontal, Star, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { send } from '../../src/shared/client';
import { newProfile, profileName, protocols, providerPresets, requiresApiKey, sameEndpoint } from '../../src/shared/profiles';
import { formatNotice, translator, type MessageKey, type Notice } from '../../src/shared/i18n';
import { Language, useLanguage, useSettings } from '../../src/shared/useSettings';
import type { ModelProfile, Mutate, PublicProfile, PublicSettings, SettingsMutation, ThemeMode, UiLanguage } from '../../src/shared/types';
import Templates from './Templates';
import BackupSection from './Backup';

function blank(language: UiLanguage): PublicProfile {
  return { ...newProfile('openai-compatible', language), id: '', hasApiKey: false };
}

function draftName({ name, protocol }: PublicProfile, language: UiLanguage) {
  const label = protocols[protocol].label;
  return name === translator(language === 'en' ? 'zh-CN' : 'en')(label) ? translator(language)(label) : name;
}

function Profiles({ settings, mutate }: { settings: PublicSettings; mutate: Mutate }) {
  const { language, tr } = useLanguage();
  const [draft, setDraft] = useState(() => ({ ...settings.profile, name: draftName(settings.profile, language), apiKey: '' }));
  useEffect(() => {
    setDraft(current => ({ ...current, name: draftName(current, language) }));
  }, [language]);
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [probe, setProbe] = useState<Notice>();
  const [saved, setSaved] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<MessageKey | ''>('');
  const { id, protocol, name } = draft;

  function select(profile: PublicProfile) {
    setProbe(undefined);
    setDraft({ ...profile, name: draftName(profile, language), apiKey: '' });
    setVisible(false);
    setDeleting(false);
    setError('');
    setSaved(false);
  }

  async function apply(request: SettingsMutation) {
    setProbe(undefined);
    setError('');
    setSaving(true);
    const result = await mutate(request);
    setSaving(false);
    if ('error' in result) return setError(result.errorKey);
    if (request.type === 'activate-profile') return;
    const added = request.type === 'copy-profile' || !id;
    select(added ? result.profiles.at(-1)! : result.profiles.find(p => p.id === id) ?? result.profile);
    setSaved(request.type === 'save-profile');
  }

  function edit(fields: Partial<ModelProfile>) {
    setProbe(undefined);
    setDraft({ ...draft, ...fields });
    setError('');
    setSaved(false);
  }

  const input: ModelProfile = {
    id, protocol, name, baseUrl: draft.baseUrl, model: draft.model, apiKey: draft.apiKey,
    maxContextChars: draft.maxContextChars,
    ...(protocol === 'openai-compatible'
      ? { includeUsage: draft.includeUsage ?? true, omitSamplingParams: draft.omitSamplingParams ?? true }
      : { thinkingEnabled: draft.thinkingEnabled ?? false, ...(protocol === 'anthropic'
        ? { thinkingBudget: draft.thinkingBudget ?? 2048 } : { thinkingLevel: draft.thinkingLevel }) }),
  };
  async function testDraft() {
    setTesting(true);
    setProbe(undefined);
    setError('');
    setSaved(false);
    const result = await send({ type: 'test-connection', input });
    setTesting(false);
    if ('error' in result) return setError(result.errorKey);
    setProbe(result.ok ? { key: 'connected', values: [result.latencyMs] } : result.notice);
  }

  const toggle = visible ? tr('hideKey') : tr('showKey');
  const keyRequired = requiresApiKey(draft.baseUrl, protocol);
  const stored = settings.profiles.find(p => p.id === id);
  const keepKey = stored?.hasApiKey && sameEndpoint(stored, draft.baseUrl, protocol);
  return (
    <fieldset disabled={saving || testing} className="mt-5">
      <div className="flex items-center gap-1">
        <select className="mt-0 flex-1" aria-label={tr('editProfile')} value={id}
          onChange={e => select(settings.profiles.find(p => p.id === e.target.value)!)}>
          {!id && <option value="" disabled>{tr('newModel')}</option>}
          {settings.profiles.map(p => <option key={p.id} value={p.id}>{profileName(p.name, language)}</option>)}
        </select>
        <button className="icon" title={tr('addProfile')} aria-label={tr('addProfile')} onClick={() => select(blank(language))}><Plus size={18} /></button>
        <button className="icon" title={tr('copyProfile')} aria-label={tr('copyProfile')} disabled={!id}
          onClick={() => void apply({ type: 'copy-profile', id })}><Copy size={17} /></button>
        <button className="icon" title={tr('deleteProfile')} aria-label={tr('deleteProfile')} disabled={!id}
          onClick={() => setDeleting(true)}><Trash2 size={17} /></button>
      </div>
      <div className="my-3 flex flex-wrap items-center gap-2">
        {deleting ? <>
          <button className="secondary" onClick={() => void apply({ type: 'delete-profile', id })}>{tr('confirmDelete')}</button>
          <button onClick={() => setDeleting(false)}>{tr('cancel')}</button>
        </> : id === settings.activeProfileId
          ? <span className="accent flex items-center gap-2 py-2"><Star size={15} fill="currentColor" />{tr('defaultModel')}</span>
          : id && <button className="accent" onClick={() => void apply({ type: 'activate-profile', id })}>
            <Star size={15} />{tr('makeDefault')}
          </button>}
      </div>
      <form className="grid gap-4" onSubmit={event => {
        event.preventDefault();
        void apply({ type: 'save-profile', input });
      }}>
        <label>{tr('providerPreset')}<select value="" onChange={e => {
          const preset = providerPresets.find(p => p.name === e.target.value)!;
          const initial = stored?.id === 'default' && !stored.hasApiKey && stored.baseUrl === protocols['openai-compatible'].baseUrl;
          select({ ...blank(language), ...preset, id: initial ? id : '' });
        }}>
          <option value="" disabled>{tr('choosePreset')}</option>
          {providerPresets.map(p => <option key={p.name} value={p.name}>
            {p.name === 'Ollama' ? tr('ollamaLocal') : p.name}
          </option>)}
        </select></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label>{tr('modelName')}<input name="name" value={draft.name}
            onChange={e => edit({ name: e.target.value })} required /></label>
          <label>{tr('protocol')}<select value={protocol} onChange={e => {
            const next = newProfile(e.target.value as ModelProfile['protocol'], language);
            select({ ...draft, ...next, name: name === tr(protocols[protocol].label) ? next.name : name });
          }}>
            {Object.entries(protocols).map(([key, p]) => <option value={key} key={key}>{tr(p.label)}</option>)}
          </select></label>
        </div>
        <label>Base URL<input type="url" name="baseUrl" value={draft.baseUrl}
          onChange={e => edit({ baseUrl: e.target.value })} required spellCheck={false} /></label>
        <div>
          <label htmlFor="api-key">API Key</label>
          <div className="relative">
            <input id="api-key" name="apiKey" type={visible ? 'text' : 'password'} autoComplete="off"
              value={draft.apiKey} onChange={e => edit({ apiKey: e.target.value })}
              spellCheck={false} required={keyRequired && !keepKey}
              onInvalid={() => { if (stored?.hasApiKey && !keepKey) setError('reenterKey'); }}
              placeholder={keepKey ? tr('keySaved') : keyRequired ? tr('enterKey') : tr('optionalKey')} />
            <button className="icon absolute top-1 right-1" type="button" title={toggle}
              aria-label={toggle} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          <p className="muted mt-1.5 text-xs">{tr('keyWarning')}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label>Model ID<input name="model" value={draft.model} onChange={e => edit({ model: e.target.value })}
            list="models" required spellCheck={false} /></label>
          <datalist id="models">{protocols[protocol].models.map(model => <option key={model} value={model} />)}</datalist>
          <label>{tr('maxContext')}<input name="maxContextChars" type="number" min="1" value={draft.maxContextChars || ''}
            onChange={e => edit({ maxContextChars: Number(e.target.value) })} required /></label>
        </div>
        {protocol === 'openai-compatible' ? <>
          <label><input type="checkbox" name="includeUsage" checked={draft.includeUsage ?? true}
            onChange={e => edit({ includeUsage: e.target.checked })} />{tr('includeUsage')}</label>
          <label><input type="checkbox" name="omitSamplingParams" checked={draft.omitSamplingParams ?? true}
            onChange={e => edit({ omitSamplingParams: e.target.checked })} />{tr('omitSampling')}</label>
        </> : <>
          <label><input type="checkbox" name="thinkingEnabled" checked={draft.thinkingEnabled ?? false}
            onChange={e => edit({ thinkingEnabled: e.target.checked })} />{tr('enableThinking')}</label>
          {protocol === 'anthropic'
            ? <label>{tr('thinkingBudget')}<input name="thinkingBudget" type="number" min="1024" value={(draft.thinkingBudget ?? 2048) || ''}
              onChange={e => edit({ thinkingBudget: Number(e.target.value) })} required /></label>
            : <label>{tr('thinkingLevel')}<select name="thinkingLevel" value={draft.thinkingLevel ?? ''}
              onChange={e => edit({ thinkingLevel: e.target.value as ModelProfile['thinkingLevel'] || undefined })}>
              <option value="">{tr('modelDefault')}</option>
              {(['minimal', 'low', 'medium', 'high', 'xhigh'] as const).map(level => <option key={level} value={level}>{tr(level)}</option>)}
            </select></label>}
        </>}
        <div className="flex flex-wrap items-center gap-3">
          <button className="primary" type="submit"><Save size={16} />{tr('saveSettings')}</button>
          <button className="ghost" type="button" onClick={() => void testDraft()}>
            <PlugZap size={16} />{tr(testing ? 'testingConnection' : 'testConnection')}
          </button>
          {saved && <span role="status" className="accent flex items-center gap-1"><Check size={16} />{tr('settingsSaved')}</span>}
        </div>
      </form>
      {probe && <p role={probe.key === 'connected' ? 'status' : 'alert'} className="mt-2 text-sm">
        {formatNotice(language, probe)}
      </p>}
      {error && <p role="alert">{tr(error)}</p>}
    </fieldset>
  );
}

export default function Options() {
  const { settings, mutate, sync, language, tr, error } = useSettings('optionsTitle');
  const [revision, setRevision] = useState(0);
  if (!settings && !error) return null;
  return (
    <Language value={language}><main className="mx-auto max-w-xl px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-3 text-xl font-semibold">
          <SlidersHorizontal size={21} className="accent" />{tr('modelSettings')}
        </h1>
        {settings && <div className="flex flex-wrap gap-3">
          <label className="text-xs">{tr('uiLanguage')}
            <select className="h-8 text-xs" value={language}
              onChange={e => void sync({ type: 'set-ui-language', language: e.target.value as UiLanguage })}>
              <option value="zh-CN">{tr('chineseUI')}</option>
              <option value="en">English</option>
            </select>
          </label>
          <label className="text-xs">{tr('theme')}
            <select className="h-8 min-w-28 text-xs" aria-label={tr('theme')} value={settings.theme}
              onChange={e => void sync({ type: 'set-theme', theme: e.target.value as ThemeMode })}>
              <option value="system">{tr('system')}</option>
              <option value="light">{tr('light')}</option>
              <option value="dark">{tr('dark')}</option>
            </select>
          </label>
        </div>}
      </div>
      {settings && <>
        <Profiles key={`profiles-${revision}`} settings={settings} mutate={mutate} />
        <Templates key={`templates-${revision}`} settings={settings} mutate={mutate} />
        <BackupSection mutate={mutate} restored={() => setRevision(n => n + 1)} />
      </>}
      {error && <p role="alert">{error}</p>}
    </main></Language>
  );
}
