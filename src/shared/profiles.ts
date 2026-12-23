import { translator, type MessageKey } from './i18n';
import type { ModelProfile, ProfileInput, PublicProfile, UiLanguage } from './types';

export function publicView({ apiKey, ...profile }: ModelProfile): PublicProfile {
  return { ...profile, hasApiKey: Boolean(apiKey) };
}

export const protocols = {
  'openai-compatible': {
    label: 'openai', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4o-mini', 'gpt-4o'],
  },
  anthropic: {
    label: 'anthropic', baseUrl: 'https://api.anthropic.com', models: ['claude-sonnet-4-6', 'claude-haiku-4-5'],
  },
  gemini: {
    label: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com',
    models: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],
  },
} as const;

export function validateBaseUrl(value: string) {
  const url = URL.parse(value);
  return !!url && /^https?:$/.test(url.protocol) && !url.username && !url.password && !/[?#]/.test(value);
}

function normalizeBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, '');
}

export function sameEndpoint(existing: Pick<ModelProfile, 'baseUrl' | 'protocol'>, baseUrl: string, protocol: ModelProfile['protocol']) {
  return existing.protocol === protocol && normalizeBaseUrl(existing.baseUrl) === normalizeBaseUrl(baseUrl);
}

export function isLocalhostUrl(baseUrl: string) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(URL.parse(baseUrl)?.hostname ?? '');
}

export function requiresApiKey(baseUrl: string, protocol: ModelProfile['protocol']) {
  return protocol !== 'openai-compatible' || !isLocalhostUrl(baseUrl);
}

export function resolveProfile(input: ProfileInput, existing?: ModelProfile): ModelProfile | MessageKey {
  const name = (input.name ?? existing?.name ?? '').trim();
  const protocol = input.protocol ?? existing?.protocol;
  const maxContextChars = input.maxContextChars ?? existing?.maxContextChars;
  if (!name || !protocol || !Object.hasOwn(protocols, protocol)) return 'invalidProfile';
  if (!maxContextChars || !Number.isSafeInteger(maxContextChars) || maxContextChars < 1) return 'invalidContext';
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  if (!validateBaseUrl(baseUrl)) return 'invalidUrl';
  const model = input.model.trim();
  if (!model) return 'missingModel';
  const key = input.apiKey.trim();
  if (!key && existing?.apiKey && !sameEndpoint(existing, baseUrl, protocol)) return 'reenterKey';
  const apiKey = key || existing?.apiKey || '';
  if ((!apiKey && requiresApiKey(baseUrl, protocol)) || /\s/.test(apiKey)) return 'invalidKey';
  return {
    id: input.id ?? existing?.id ?? '', name, protocol, maxContextChars, baseUrl, model, apiKey,
    includeUsage: input.includeUsage, omitSamplingParams: input.omitSamplingParams,
    thinkingEnabled: input.thinkingEnabled, thinkingBudget: input.thinkingBudget, thinkingLevel: input.thinkingLevel,
  };
}

export function profileName(name: string, language: UiLanguage) {
  const tr = translator(language);
  const other = translator(language === 'en' ? 'zh-CN' : 'en');
  const suffix = ` ${other('copySuffix')}`;
  let copies = '';
  while (name.endsWith(suffix)) {
    name = name.slice(0, -suffix.length);
    copies += ` ${tr('copySuffix')}`;
  }
  for (const { label } of Object.values(protocols)) {
    if (name === other(label)) return tr(label) + copies;
  }
  return name + copies;
}

export function newProfile(protocol: ModelProfile['protocol'], language?: UiLanguage) {
  const { label, baseUrl, models } = protocols[protocol];
  return { name: translator(language)(label), protocol, baseUrl, model: models[0], maxContextChars: 64000 };
}

export const providerPresets = [
  { name: 'OpenAI', protocol: 'openai-compatible', baseUrl: protocols['openai-compatible'].baseUrl, model: protocols['openai-compatible'].models[0] },
  { name: 'DeepSeek', protocol: 'openai-compatible', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-flash' },
  { name: 'OpenRouter', protocol: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  { name: 'SiliconFlow', protocol: 'openai-compatible', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen3-8B' },
  { name: 'Anthropic', protocol: 'anthropic', baseUrl: protocols.anthropic.baseUrl, model: protocols.anthropic.models[0] },
  { name: 'Gemini', protocol: 'gemini', baseUrl: protocols.gemini.baseUrl, model: protocols.gemini.models[0] },
  { name: 'Ollama', protocol: 'openai-compatible', baseUrl: 'http://localhost:11434/v1', model: 'llama3.2' },
] as const;
