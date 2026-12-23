import { exportHistory, importHistory, type HistoryData } from './history';
import { send } from './client';
import { isUiLanguage, translator } from './i18n';
import { resolveProfile } from './profiles';
import { presets } from './templates';
import type { BackupSettings, LocalizedError, ModelProfile, Mutate, UiLanguage } from './types';
import { normalizeUrl } from './url';

export interface Backup extends HistoryData, BackupSettings {
  version: 1;
}

export async function buildBackup(includeKeys: boolean): Promise<Backup | LocalizedError> {
  const state = await send({ type: 'get-profile' });
  if ('error' in state) return state;
  const { templates, outputLanguage, activeTemplateId, activeProfileId, theme, uiLanguage } = state;
  const backup: Backup = {
    version: 1, ...await exportHistory(), templates,
    preferences: { outputLanguage, activeTemplateId, activeProfileId, theme, uiLanguage },
  };
  if (includeKeys) {
    const result = await send({ type: 'export-profiles', includeKeys: true });
    if ('error' in result) return result;
    backup.profiles = result.profiles;
  }
  return backup;
}

export async function restoreBackup(text: string, language: UiLanguage, mutate: Mutate = send) {
  const data = parseBackup(text, language);
  const { templates, preferences, profiles } = data;
  await importHistory(data);
  const state = await mutate({ type: 'restore-settings', input: { templates, preferences, profiles } });
  return { state, counts: [data.summaries.length, data.messages.length, templates.length] };
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function filled(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim();
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function oneOf(value: unknown, choices: string[]) {
  return typeof value === 'string' && choices.includes(value);
}

function track(t: unknown) {
  return object(t) && filled(t.id) && filled(t.languageCode) && filled(t.label) && typeof t.isAuto === 'boolean'
    && Object.keys(t).every(k => ['id', 'languageCode', 'label', 'isAuto'].includes(k));
}

function common(row: unknown): row is Record<string, unknown> {
  return object(row) && filled(row.id) && filled(row.modelId) && count(row.createdAt)
    && (row.thinkingText === undefined || typeof row.thinkingText === 'string')
    && (row.usage === undefined || (object(row.usage) && Object.entries(row.usage).every(([key, value]) =>
      ['inputTokens', 'outputTokens', 'thinkingTokens', 'totalTokens'].includes(key) && count(value))));
}

function summary(row: unknown) {
  if (!common(row) || typeof row.rawUrl !== 'string') return false;
  const isSelection = row.recordType === 'selection';
  if (!isSelection) {
    if (!filled(row.rawUrl)) return false;
    const url = URL.parse(row.rawUrl);
    if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) return false;
  } else if (row.rawUrl.trim()) {
    const url = URL.parse(row.rawUrl);
    if (url && (url.username || url.password)) return false;
  }
  return oneOf(row.recordType, ['page', 'selection']) && oneOf(row.sourceType, ['webpage', 'youtube', 'bilibili', 'selection'])
    && typeof row.normalizedUrl === 'string' && typeof row.domain === 'string' && typeof row.title === 'string'
    && typeof row.extractedText === 'string' && typeof row.summaryMarkdown === 'string'
    && filled(row.profileName) && filled(row.templateId) && count(row.updatedAt)
    && (row.chunkSummaries === undefined || (Array.isArray(row.chunkSummaries) && row.chunkSummaries.every(s => typeof s === 'string')))
    && (row.activeTrackInfo === undefined || track(row.activeTrackInfo))
    && (row.trackOptions === undefined || (Array.isArray(row.trackOptions) && row.trackOptions.every(track)))
    && Object.keys(row).every(k => ['id', 'recordType', 'normalizedUrl', 'rawUrl', 'title', 'domain', 'sourceType',
      'extractedText', 'chunkSummaries', 'summaryMarkdown', 'thinkingText', 'usage', 'profileName', 'modelId',
      'templateId', 'activeTrackInfo', 'trackOptions', 'createdAt', 'updatedAt'].includes(k));
}

function profile(p: unknown) {
  if (!object(p) || !filled(p.id) || !filled(p.baseUrl) || !filled(p.name) || !filled(p.model)
    || typeof p.protocol !== 'string' || typeof p.apiKey !== 'string' || p.apiKey !== p.apiKey.trim()) return false;
  return typeof resolveProfile(p as unknown as ModelProfile) !== 'string'
    && (p.thinkingLevel === undefined || oneOf(p.thinkingLevel, ['minimal', 'low', 'medium', 'high', 'xhigh']))
    && (p.thinkingBudget === undefined || count(p.thinkingBudget))
    && ['includeUsage', 'omitSamplingParams', 'thinkingEnabled'].every(k => p[k] === undefined || typeof p[k] === 'boolean')
    && Object.keys(p).every(k => ['id', 'name', 'protocol', 'baseUrl', 'apiKey', 'model', 'maxContextChars',
      'thinkingLevel', 'thinkingBudget', 'includeUsage', 'omitSamplingParams', 'thinkingEnabled'].includes(k));
}

export function validSettings(data: unknown): data is BackupSettings {
  if (!object(data) || !object(data.preferences) || !Array.isArray(data.templates)) return false;
  const { outputLanguage, activeTemplateId, activeProfileId, theme, uiLanguage } = data.preferences;
  return filled(outputLanguage) && filled(activeTemplateId) && filled(activeProfileId)
    && (theme === undefined || oneOf(theme, ['system', 'light', 'dark']))
    && (uiLanguage === undefined || isUiLanguage(uiLanguage))
    && Object.keys(data.preferences).every(k => ['outputLanguage', 'activeTemplateId', 'activeProfileId', 'theme', 'uiLanguage'].includes(k))
    && data.templates.every(t => object(t) && filled(t.id) && filled(t.name) && filled(t.systemPrompt)
      && filled(t.userPromptTemplate) && oneOf(t.recommendedFor, ['webpage', 'selection', 'video', 'any'])
      && t.isBuiltIn === presets.some(p => p.id === t.id)
      && Object.keys(t).every(k => ['id', 'name', 'systemPrompt', 'userPromptTemplate', 'isBuiltIn', 'recommendedFor'].includes(k)))
    && (data.profiles === undefined || (Array.isArray(data.profiles) && data.profiles.every(profile)));
}

function valid(data: unknown): data is Backup {
  if (!object(data) || data.version !== 1 || !Array.isArray(data.summaries) || !data.summaries.every(summary)
    || !Array.isArray(data.messages) || !validSettings(data)) return false;
  const ids = new Set(data.summaries.map(row => row.id));
  return data.messages.every(m => common(m) && ids.has(m.recordId) && oneOf(m.role, ['user', 'assistant'])
    && typeof m.content === 'string' && Object.keys(m).every(k =>
      ['id', 'recordId', 'role', 'content', 'thinkingText', 'usage', 'modelId', 'createdAt'].includes(k)));
}

export function mergeById<T extends { id: string }>(local: T[], incoming: T[]) {
  const rows = new Map(local.map(row => [row.id, row]));
  for (const row of incoming) rows.set(row.id, row);
  return Array.from(rows.values());
}

export function parseBackup(text: string, language: UiLanguage = 'zh-CN'): Backup {
  const data: unknown = JSON.parse(text);
  if (!valid(data)) throw new Error(translator(language)('invalidBackup'));
  for (const row of data.summaries) {
    const parsed = URL.parse(row.rawUrl);
    if (parsed && /^https?:$/.test(parsed.protocol)) {
      row.normalizedUrl = normalizeUrl(row.rawUrl);
      row.domain = parsed.hostname;
    } else {
      row.normalizedUrl = row.rawUrl;
      row.domain = parsed?.hostname || translator(data.preferences.uiLanguage ?? language)('selection');
    }
  }
  return {
    version: 1, summaries: mergeById([], data.summaries), messages: mergeById([], data.messages),
    preferences: data.preferences, templates: mergeById([], data.templates),
    profiles: data.profiles && mergeById([], data.profiles),
  };
}
