import { browser } from 'wxt/browser';
import { mergeById, validSettings } from './backup';
import { newProfile, profileName, publicView, requiresApiKey, resolveProfile } from './profiles';
import { localizedPreset, presetsFor } from './templates';
import { isUiLanguage, localizedError, translator, type MessageKey } from './i18n';
import { isThemeMode } from './theme';
import type { ModelProfile, ProfileInput, PublicSettings, SettingsRequest, SettingsResponse, ThemeMode } from './types';

function defaults(language: PublicSettings['uiLanguage']): ModelProfile {
  return { ...newProfile('openai-compatible', language), id: 'default', apiKey: '' };
}

interface Settings extends Omit<PublicSettings, 'profile' | 'profiles'> {
  profiles: ModelProfile[];
}

export async function readUiLanguage() {
  const { uiLanguage } = await browser.storage.local.get('uiLanguage');
  return isUiLanguage(uiLanguage) ? uiLanguage : 'zh-CN';
}

// Only the service worker imports this module. Write the new list before removing the legacy key.
async function load(readOnly = false): Promise<Settings> {
  const stored = await browser.storage.local.get<Partial<Settings> & { profile?: ModelProfile }>(
    ['profile', 'profiles', 'activeProfileId', 'templates', 'activeTemplateId', 'outputLanguage', 'theme', 'uiLanguage'],
  );
  const uiLanguage = isUiLanguage(stored.uiLanguage) ? stored.uiLanguage : 'zh-CN';
  const profiles = stored.profiles?.length ? stored.profiles : [stored.profile ?? defaults(uiLanguage)];
  const activeProfileId = profiles.find(p => p.id === stored.activeProfileId)?.id ?? profiles[0]!.id;
  const templates = stored.templates?.length
    ? stored.templates.map(t => localizedPreset(t, uiLanguage)) : [...presetsFor(uiLanguage)];
  const activeTemplateId = templates.find(t => t.id === stored.activeTemplateId)?.id ?? templates[0]!.id;
  const theme: ThemeMode = isThemeMode(stored.theme) ? stored.theme : 'system';
  const state: Settings = {
    profiles, activeProfileId, templates, activeTemplateId, uiLanguage,
    outputLanguage: stored.outputLanguage || '简体中文', theme,
  };
  if (readOnly) return state;
  if (!stored.outputLanguage || !stored.profiles?.length || stored.activeProfileId !== activeProfileId ||
    !stored.templates?.length || stored.activeTemplateId !== activeTemplateId || stored.theme !== theme ||
    stored.uiLanguage !== uiLanguage || templates.some((t, i) => t.name !== stored.templates?.[i]?.name)) {
    await browser.storage.local.set(state);
  }
  if (stored.profile) await browser.storage.local.remove('profile');
  return state;
}

export async function readDraftProfile(id?: string) {
  if (id === '') return;
  await pending;
  const state = await load(true);
  return state.profiles.find(p => p.id === (id ?? state.activeProfileId));
}

export async function readSelection(profileId?: string, templateId?: string) {
  await pending;
  const state = await load();
  return {
    profile: state.profiles.find(p => p.id === (profileId ?? state.activeProfileId)),
    template: state.templates.find(t => t.id === (templateId ?? state.activeTemplateId)),
    outputLanguage: state.outputLanguage,
    uiLanguage: state.uiLanguage,
  };
}

export async function exportProfiles() {
  await pending;
  const { profiles } = await load();
  return { profiles: profiles.filter(p => p.apiKey || !requiresApiKey(p.baseUrl, p.protocol)) };
}

function saveProfile(state: Settings, input: ProfileInput): MessageKey | undefined {
  const id = input.id ?? state.activeProfileId;
  const current = id ? state.profiles.find(p => p.id === id) : undefined;
  if (id && !current) return 'modelDeleted';
  const profile = resolveProfile(input, current);
  if (typeof profile === 'string') return profile;
  if (current) state.profiles = state.profiles.map(p => p.id === id ? profile : p);
  else state.profiles.push({ ...profile, id: crypto.randomUUID() });
}

// Serialize read-modify-write across options and panel messages.
let pending = Promise.resolve();
export function settings(request: SettingsRequest): Promise<SettingsResponse> {
  const result = pending.then(() => update(request));
  pending = result.then(() => {}, () => {});
  return result;
}

async function update(request: SettingsRequest): Promise<SettingsResponse> {
  const state = await load();
  const fail = (key: MessageKey) => localizedError(key, state.uiLanguage);
  if (request.type === 'get-profile') return publicSettings(state);
  if (request.type === 'restore-settings') {
    if (!validSettings(request.input)) return fail('invalidSettings');
    const { templates, profiles, preferences } = request.input;
    state.templates = mergeById(state.templates, templates);
    if (profiles) {
      // Never attach an existing secret to an imported server address.
      const imported = profiles.map(p => resolveProfile(p)).filter(p => typeof p !== 'string');
      state.profiles = mergeById(state.profiles, imported.filter(p =>
        p.apiKey || !state.profiles.some(current => current.id === p.id && current.apiKey)));
    }
    if (state.profiles.some(p => p.id === preferences.activeProfileId)) state.activeProfileId = preferences.activeProfileId;
    if (state.templates.some(t => t.id === preferences.activeTemplateId)) state.activeTemplateId = preferences.activeTemplateId;
    state.outputLanguage = preferences.outputLanguage;
    if (preferences.uiLanguage) state.uiLanguage = preferences.uiLanguage;
    state.templates = state.templates.map(t => localizedPreset(t, state.uiLanguage));
    if (isThemeMode(preferences.theme)) state.theme = preferences.theme;
  } else if (request.type === 'save-profile') {
    const error = saveProfile(state, request.input);
    if (error) return fail(error);
  } else if (request.type === 'set-language') {
    state.outputLanguage = request.language;
  } else if (request.type === 'set-ui-language') {
    if (!isUiLanguage(request.language)) return fail('invalidLanguage');
    state.uiLanguage = request.language;
    state.templates = state.templates.map(t => localizedPreset(t, state.uiLanguage));
  } else if (request.type === 'set-theme') {
    if (!isThemeMode(request.theme)) return fail('invalidTheme');
    state.theme = request.theme;
  } else if (request.type === 'activate-template') {
    if (!state.templates.some(t => t.id === request.id)) return fail('reselect');
    state.activeTemplateId = request.id;
  } else if (request.type === 'save-template') {
    const { id, name, systemPrompt, userPromptTemplate } = request.input;
    const current = state.templates.find(t => t.id === id);
    if (id && !current) return fail('refreshTemplate');
    if (!name.trim() || !systemPrompt.trim() || !userPromptTemplate.trim()) return fail('incompleteTemplate');
    const template = {
      id: id || crypto.randomUUID(), name: name.trim(), systemPrompt, userPromptTemplate,
      recommendedFor: current?.recommendedFor ?? 'any', isBuiltIn: current?.isBuiltIn ?? false,
    };
    if (current) state.templates = state.templates.map(t => t.id === id ? template : t);
    else state.templates.push(template);
  } else if (request.type === 'delete-template') {
    state.templates = state.templates.filter(t => t.isBuiltIn || t.id !== request.id);
    if (request.id === state.activeTemplateId) state.activeTemplateId = state.templates[0]!.id;
  } else if (request.type === 'reset-templates') {
    state.templates = [...presetsFor(state.uiLanguage), ...state.templates.filter(t => !t.isBuiltIn)];
  } else {
    const current = state.profiles.find(p => p.id === request.id);
    if (!current) return fail('modelDeleted');
    if (request.type === 'activate-profile') state.activeProfileId = current.id;
    if (request.type === 'copy-profile') {
      const name = `${profileName(current.name, state.uiLanguage)} ${translator(state.uiLanguage)('copySuffix')}`;
      state.profiles.push({ ...current, id: crypto.randomUUID(), name });
    }
    if (request.type === 'delete-profile') {
      state.profiles = state.profiles.filter(p => p.id !== current.id);
      if (!state.profiles.length) state.profiles.push(defaults(state.uiLanguage));
      if (state.activeProfileId === current.id) state.activeProfileId = state.profiles[0]!.id;
    }
  }
  await browser.storage.local.set(state);
  return publicSettings(state);
}

function publicSettings({ profiles, activeProfileId, templates, activeTemplateId, outputLanguage, theme, uiLanguage }: Settings): PublicSettings {
  const list = profiles.map(publicView);
  return {
    profiles: list, activeProfileId, profile: list.find(p => p.id === activeProfileId)!,
    templates, activeTemplateId, outputLanguage, theme, uiLanguage,
  };
}
