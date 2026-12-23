import type { MessageKey, Notice } from './i18n';

export type ThemeMode = 'system' | 'light' | 'dark';
export type UiLanguage = 'zh-CN' | 'en';

export interface PendingSelection {
  id: string;
  text: string;
  title: string;
  rawUrl: string;
  tabId: number;
  createdAt: number;
}

export interface ModelProfile {
  id: string;
  name: string;
  protocol: 'openai-compatible' | 'anthropic' | 'gemini';
  baseUrl: string;
  apiKey: string;
  model: string;
  maxContextChars: number;
  thinkingEnabled?: boolean;
  thinkingBudget?: number;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
  includeUsage?: boolean;
  omitSamplingParams?: boolean;
}

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  thinkingTokens?: number;
  totalTokens?: number;
}

export type PublicProfile = Omit<ModelProfile, 'apiKey'> & { hasApiKey: boolean };
export type ProfileInput = Pick<ModelProfile, 'baseUrl' | 'model' | 'apiKey'> & Partial<ModelProfile>;

export interface PromptTemplate {
  id: string;
  name: string;
  systemPrompt: string;
  userPromptTemplate: string;
  isBuiltIn: boolean;
  recommendedFor: 'webpage' | 'video' | 'selection' | 'any';
}

export interface SubtitleTrack {
  id: string;
  label: string;
  languageCode: string;
  isAuto: boolean;
  url: string;
}

export interface ExtractedContent {
  sourceType: 'webpage' | 'youtube' | 'bilibili' | 'selection';
  rawUrl: string;
  normalizedUrl: string;
  title: string;
  text: string;
  charCount: number;
  extractionMethod: 'readability' | 'fallback-text' | 'subtitle' | 'metadata-fallback' | 'manual' | 'selection';
  videoId?: string;
  tracks?: SubtitleTrack[];
  activeTrackId?: string;
  segments?: { startSec: number; endSec?: number; text: string }[];
  description?: string;
  subtitleNotice?: string;
  subtitleNoticeKey?: MessageKey;
}

export interface SummaryRecord {
  id: string;
  recordType: 'page' | 'selection';
  normalizedUrl: string;
  rawUrl: string;
  title: string;
  domain: string;
  sourceType: ExtractedContent['sourceType'];
  extractedText: string;
  chunkSummaries?: string[];
  summaryMarkdown: string;
  thinkingText?: string;
  usage?: TokenUsage;
  profileName: string;
  modelId: string;
  templateId: string;
  activeTrackInfo?: Omit<SubtitleTrack, 'url'>;
  trackOptions?: Omit<SubtitleTrack, 'url'>[];
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  recordId: string;
  role: 'user' | 'assistant';
  content: string;
  thinkingText?: string;
  usage?: TokenUsage;
  modelId: string;
  createdAt: number;
}

export type StreamEvent =
  | { type: 'progress'; message: string; notice?: Notice }
  | { type: 'chunk_summaries'; chunkSummaries: string[] }
  | { type: 'thinking_delta'; text: string }
  | { type: 'usage'; usage: TokenUsage }
  | { type: 'text_delta'; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string; notice?: Notice };

interface PageTarget { tabId: number; url: string }
export type PreviewRequest = PageTarget & { type: 'preview'; trackId?: string };
export type SeekRequest = PageTarget & { type: 'seek'; seconds: number };
export type LocalizedError = { error: string; errorKey: MessageKey };
export type PreviewResponse = { page: ExtractedContent } | LocalizedError;
export type PanelRequest =
  | (PageTarget & { type: 'start'; profileId?: string; templateId?: string; source?: ExtractedContent;
    trackOptions?: SummaryRecord['trackOptions'] })
  | { type: 'selection'; task: PendingSelection; profileId?: string; templateId?: string }
  | { type: 'chat'; recordId: string; profileId: string; question: string };
export type SelectionMessage = { type: 'selection-ready'; task: PendingSelection };
export type PanelEvent = Exclude<StreamEvent, { type: 'done' }>
  | { type: 'done'; record?: SummaryRecord; turn?: ChatMessage[] }
  | { type: 'ping' } | { type: 'warning'; message: string; notice?: Notice };
export interface BackupSettings {
  templates: PromptTemplate[];
  preferences: Pick<PublicSettings, 'outputLanguage' | 'activeTemplateId' | 'activeProfileId'>
    & { theme?: ThemeMode; uiLanguage?: UiLanguage };
  profiles?: ModelProfile[];
}
export type ExportProfilesRequest = { type: 'export-profiles'; includeKeys: true };
export type ConnectionRequest = { type: 'test-connection'; input: ProfileInput };
export type ConnectionResult = { ok: true; latencyMs: number } | { ok: false; notice: Notice };
export type SettingsRequest =
  | { type: 'get-profile' }
  | { type: 'restore-settings'; input: BackupSettings }
  | { type: 'save-template'; input: PromptTemplate }
  | { type: 'delete-template'; id: string }
  | { type: 'reset-templates' }
  | { type: 'activate-template'; id: string }
  | { type: 'set-language'; language: string }
  | { type: 'set-ui-language'; language: UiLanguage }
  | { type: 'set-theme'; theme: ThemeMode }
  | { type: 'save-profile'; input: ProfileInput }
  | { type: 'activate-profile' | 'copy-profile' | 'delete-profile'; id: string };
export interface PublicSettings {
  profile: PublicProfile;
  profiles: PublicProfile[];
  activeProfileId: string;
  templates: PromptTemplate[];
  activeTemplateId: string;
  outputLanguage: string;
  uiLanguage: UiLanguage;
  theme: ThemeMode;
}
export type SettingsResponse = PublicSettings | LocalizedError;
export type SettingsMutation = Exclude<SettingsRequest, { type: 'get-profile' }>;
export type Mutate = (request: SettingsMutation) => Promise<SettingsResponse>;
