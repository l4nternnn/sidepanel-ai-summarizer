import type { ModelProfile, StreamEvent, UiLanguage } from '../../shared/types';

export interface StreamRequest {
  profile: ModelProfile;
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  signal: AbortSignal;
  uiLanguage?: UiLanguage;
  maxOutputTokens?: number;
}

export type StreamAdapter = (request: StreamRequest) => AsyncGenerator<StreamEvent>;
