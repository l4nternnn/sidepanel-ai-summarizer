import { browser } from 'wxt/browser';
import { localizedError } from './i18n';
import type {
  ConnectionRequest, ConnectionResult, ExportProfilesRequest, LocalizedError, ModelProfile, PreviewRequest, PreviewResponse, SeekRequest,
  SelectionMessage, SettingsRequest, SettingsResponse,
} from './types';

export function send(request: SettingsRequest): Promise<SettingsResponse>;
export function send(request: PreviewRequest): Promise<PreviewResponse>;
export function send(request: ExportProfilesRequest): Promise<{ profiles: ModelProfile[] } | LocalizedError>;
export function send(request: ConnectionRequest): Promise<ConnectionResult | LocalizedError>;
export async function send(request: SettingsRequest | PreviewRequest | ExportProfilesRequest | ConnectionRequest) {
  try {
    return await browser.runtime.sendMessage(request) ?? localizedError('noResponse');
  } catch {
    return localizedError('connectFailed');
  }
}

export async function seekVideo(request: SeekRequest) {
  return (await browser.runtime.sendMessage(request).catch(() => false)) === true;
}

export function notifySelection(task: SelectionMessage['task']) {
  return browser.runtime.sendMessage({ type: 'selection-ready', task } satisfies SelectionMessage).catch(() => {});
}

export function connectStream() {
  return browser.runtime.connect({ name: 'llm-stream' });
}
