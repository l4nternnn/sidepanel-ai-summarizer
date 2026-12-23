import { Database, Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { buildBackup, restoreBackup } from '../../src/shared/backup';
import { downloadBlob } from '../../src/shared/download';
import { formatNotice, type MessageKey, type Notice } from '../../src/shared/i18n';
import type { Mutate } from '../../src/shared/types';
import { useLanguage } from '../../src/shared/useSettings';

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export default function BackupSection({ mutate, restored }: { mutate: Mutate; restored: () => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [includeKeys, setIncludeKeys] = useState(false);
  const [busy, setBusy] = useState(false);
  const { language, tr } = useLanguage();
  const [message, setMessage] = useState<Notice>();
  const [error, setError] = useState<MessageKey>();
  const [reason, setReason] = useState<MessageKey>();

  function begin() {
    setMessage(undefined);
    setError(undefined);
    setReason(undefined);
    setBusy(true);
  }

  async function download() {
    begin();
    try {
      const backup = await buildBackup(includeKeys);
      if ('error' in backup) return setError(backup.errorKey);
      const file = new Blob([JSON.stringify(backup)], { type: 'application/json' });
      downloadBlob(file, `edge-ai-${new Date().toISOString().slice(0, 10)}${includeKeys ? '-private' : ''}.json`);
      setMessage({ key: 'exported', values: [backup.summaries.length, backup.messages.length] });
    } catch {
      setError('exportFailed');
    } finally {
      setBusy(false);
    }
  }

  async function restore(file: File) {
    begin();
    try {
      const { state, counts } = await restoreBackup(await readFile(file), language, mutate);
      if ('error' in state) {
        setReason(state.errorKey);
        return setError('restoreFailed');
      }
      restored();
      setMessage({ key: 'imported', values: counts });
    } catch {
      setError('importFailed');
    } finally {
      setBusy(false);
    }
  }

  return <section className="mt-8 border-t border-[var(--border)] pt-6">
    <h2 className="flex items-center gap-3 text-lg font-semibold">
      <Database size={20} className="accent" />{tr('backup')}
    </h2>
    <fieldset disabled={busy} className="mt-4 grid gap-3">
      <label><input type="checkbox" checked={includeKeys} onChange={e => setIncludeKeys(e.target.checked)} />
        {tr('includeKeys')}</label>
      {includeKeys && <p className="notice text-sm">{tr('backupWarning')}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="primary" onClick={() => void download()}><Download size={16} />{tr('exportBackup')}</button>
        <button className="ghost" onClick={() => picker.current?.click()}><Upload size={16} />{tr('importBackup')}</button>
        <input ref={picker} hidden type="file" accept=".json,application/json" aria-label={tr('importBackup')} onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void restore(file);
        }} />
      </div>
      {message && <p role="status" className="accent">{tr(message.key, ...message.values ?? [])}</p>}
      {error && <p role="alert">{formatNotice(language, { key: error, hint: reason })}</p>}
    </fieldset>
  </section>;
}
