import { BookOpenText, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { outputLanguages, type MessageKey } from '../../src/shared/i18n';
import { useLanguage } from '../../src/shared/useSettings';
import { localizedPreset } from '../../src/shared/templates';
import type { Mutate, PromptTemplate, PublicSettings, SettingsMutation } from '../../src/shared/types';

const blank: PromptTemplate = {
  id: '', name: '', systemPrompt: '', userPromptTemplate: '{{title}}\n\n{{content}}',
  isBuiltIn: false, recommendedFor: 'any',
};

export default function Templates({ settings, mutate }: { settings: PublicSettings; mutate: Mutate }) {
  const { templates, activeTemplateId } = settings;
  const { language, tr } = useLanguage();
  const [current, setDraft] = useState(templates.find(t => t.id === activeTemplateId)!);
  const draft = localizedPreset(current, language);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<MessageKey | ''>('');
  const [error, setError] = useState<MessageKey | ''>('');

  async function apply(request: SettingsMutation) {
    setError('');
    setBusy(true);
    const result = await mutate(request);
    setBusy(false);
    if ('error' in result) return setError(result.errorKey);
    if (request.type === 'set-language') return setMessage('languageSaved');
    const selected = result.templates.find(t => t.id === draft.id);
    setDraft(!draft.id && request.type === 'save-template' ? result.templates.at(-1)! : selected ?? result.templates[0]!);
    setMessage(request.type === 'save-template' ? 'templateSaved' : request.type === 'reset-templates' ? 'templatesReset' : 'templateDeleted');
  }

  function edit(next: PromptTemplate) {
    setDraft(next);
    setMessage('');
    setError('');
  }

  return (
    <section className="mt-8 border-t border-[var(--border)] pt-6">
      <h2 className="flex items-center gap-3 text-lg font-semibold">
        <BookOpenText size={20} className="accent" />{tr('templates')}
      </h2>
      <form onSubmit={e => { e.preventDefault(); void apply({ type: 'save-template', input: draft }); }}>
        <fieldset className="mt-4 grid gap-4" disabled={busy}>
          <label>{tr('outputLanguage')}<select value={settings.outputLanguage}
            onChange={e => void apply({ type: 'set-language', language: e.target.value })}>
            {outputLanguages.map(([value, label]) => <option key={value} value={value}>{tr(label)}</option>)}
          </select></label>
          <div className="flex items-center gap-1">
            <select aria-label={tr('editTemplate')} className="mt-0 flex-1" value={draft.id}
              onChange={e => edit(templates.find(t => t.id === e.target.value)!)}>
              {!draft.id && <option value="" disabled>{tr('newTemplate')}</option>}
              {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button type="button" className="icon" title={tr('addTemplate')} aria-label={tr('addTemplate')} onClick={() => edit(blank)}><Plus size={18} /></button>
            {draft.id && !draft.isBuiltIn && <button type="button" className="icon" title={tr('deleteTemplate')} aria-label={tr('deleteTemplate')}
              onClick={() => void apply({ type: 'delete-template', id: draft.id })}><Trash2 size={17} /></button>}
          </div>
          <label>{tr('templateName')}<input required value={draft.name} onChange={e => edit({ ...draft, name: e.target.value })} /></label>
          <label>{tr('systemPrompt')}<textarea rows={4} required value={draft.systemPrompt}
            onChange={e => edit({ ...draft, systemPrompt: e.target.value })} /></label>
          <label>{tr('userPrompt')}<textarea rows={5} required value={draft.userPromptTemplate}
            onChange={e => edit({ ...draft, userPromptTemplate: e.target.value })} /></label>
          <p className="muted text-xs">{tr('templateVariables')}</p>
          <div className="flex flex-wrap gap-2">
            <button className="primary" type="submit"><Save size={16} />{tr('saveTemplate')}</button>
            <button type="button" className="ghost" onClick={() => void apply({ type: 'reset-templates' })}>
              <RotateCcw size={16} />{tr('resetTemplates')}
            </button>
          </div>
          {message && <p role="status" className="accent">{tr(message)}</p>}
          {error && <p role="alert">{tr(error)}</p>}
        </fieldset>
      </form>
    </section>
  );
}
