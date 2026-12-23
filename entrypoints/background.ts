import { browser, type Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { summarize } from '../src/lib/llm/summarize';
import { testConnection } from '../src/lib/llm';
import { chat } from '../src/lib/llm/chat';
import { extractVideo } from '../src/lib/extract/video';
import { getRecord, listMessages, saveMessages, savePage, saveSelection } from '../src/shared/history';
import { videoTarget } from '../src/shared/url';
import { exportProfiles, readDraftProfile, readSelection, readUiLanguage, settings } from '../src/shared/storage';
import { feedback, localizedError, translator, type MessageKey } from '../src/shared/i18n';
import { profileName, resolveProfile } from '../src/shared/profiles';
import { notifySelection } from '../src/shared/client';
import { selectionLabel } from '../src/shared/labels';
import type {
  ChatMessage, ConnectionRequest, ConnectionResult, ExportProfilesRequest, ExtractedContent, PanelEvent, PanelRequest, PendingSelection,
  PreviewRequest, PreviewResponse, SeekRequest, SettingsRequest, UiLanguage,
} from '../src/shared/types';

const SELECTION_MENU_ID = 'summarize-selection';

async function seek({ tabId, url, seconds }: SeekRequest) {
  const tab = await browser.tabs.get(tabId);
  const video = videoTarget(new URL(url));
  if (!video || !tab.active || tab.url !== url || !Number.isSafeInteger(seconds) || seconds < 0) return false;
  const [result] = await browser.scripting.executeScript({
    target: { tabId }, world: 'MAIN', args: [video.sourceType, seconds] as const,
    func: (site: string, time: number) => {
      const player = site === 'youtube'
        ? document.querySelector<HTMLVideoElement>('video.html5-main-video') ?? document.querySelector('video')
        : document.querySelector<HTMLVideoElement>('video, bwp-video');
      if (!player) return false;
      player.currentTime = time;
      player.play?.()?.catch?.(() => {});
      return true;
    },
  });
  return result?.result === true;
}

async function readPage(tabId: number, url: string, language: UiLanguage, source?: ExtractedContent, trackId?: string): Promise<PreviewResponse> {
  const changed = localizedError('pageChanged', language);
  const tab = await browser.tabs.get(tabId);
  if (!tab.active || tab.url !== url || !/^https?:\/\//i.test(url)) return changed;
  const video = videoTarget(new URL(url));
  if (!source && video) {
    const page = await extractVideo(video, tabId, url, tab.title || video.id, trackId, language);
    const current = await browser.tabs.get(tabId);
    return current.active && current.url === url ? { page } : changed;
  }
  const page = source ?? (await browser.scripting.executeScript<[], ExtractedContent>({
    target: { tabId }, files: ['/extract.js'],
  }))[0]?.result;
  if (!page || (!source && !page.text.trim())) return localizedError('noContent', language);
  if (page.rawUrl !== url) return changed;
  return { page };
}

async function runSummary(request: Exclude<PanelRequest, { type: 'chat' }>,
  options: Omit<Parameters<typeof summarize>[0], 'title' | 'content' | 'url' | 'sourceType'>,
  send: (event: PanelEvent) => void) {
  const { profile, template, signal, uiLanguage = 'zh-CN' } = options;
  const fail = (key: MessageKey) => send({ type: 'error', ...feedback(uiLanguage, { key }) });
  let page: ExtractedContent;
  if (request.type === 'selection') {
    const { rawUrl, title, text } = request.task;
    if (!text.trim()) return fail('noSelection');
    page = { rawUrl, title: selectionLabel(title, uiLanguage), text: text.trim(), charCount: text.trim().length,
      sourceType: 'selection', normalizedUrl: rawUrl, extractionMethod: 'selection' };
  } else {
    const result = await readPage(request.tabId, request.url, uiLanguage, request.source);
    if (signal.aborted) return;
    if ('error' in result) return fail(result.errorKey);
    page = result.page;
    if (!page.text.trim()) return fail(page.subtitleNoticeKey ?? 'emptyContent');
  }
  const record: Parameters<typeof savePage>[0] = {
    rawUrl: page.rawUrl, title: page.title || page.rawUrl, sourceType: page.sourceType, extractedText: page.text,
    profileName: profileName(profile.name, uiLanguage), modelId: profile.model, templateId: template.id, summaryMarkdown: '',
  };
  if (request.type === 'start' && page.activeTrackId) {
    // Signed track URLs must not enter history.
    record.trackOptions = (page.tracks ?? request.trackOptions)?.map(({ id, label, languageCode, isAuto }) =>
      ({ id, label, languageCode, isAuto }));
    record.activeTrackInfo = record.trackOptions?.find(t => t.id === page.activeTrackId);
  }
  const tr = translator(uiLanguage);
  let systemPrompt = template.systemPrompt;
  if (page.extractionMethod === 'subtitle') systemPrompt += `\n${tr('videoPrompt')}`;
  if (page.extractionMethod === 'selection' || page.sourceType === 'selection') {
    systemPrompt += `\n${tr('selectionPrompt')}`;
  }
  for await (const event of summarize({
    ...options, template: { ...template, systemPrompt }, title: page.title, content: page.text,
    url: page.rawUrl, sourceType: page.sourceType,
  })) {
    if (signal.aborted) return;
    if (event.type === 'text_delta') record.summaryMarkdown += event.text;
    if (event.type === 'thinking_delta') record.thinkingText = (record.thinkingText ?? '') + event.text;
    if (event.type === 'chunk_summaries') record.chunkSummaries = event.chunkSummaries;
    if (event.type === 'usage') record.usage = event.usage;
    if (event.type === 'done') {
      try {
        const saved = request.type === 'selection' ? await saveSelection(record, uiLanguage) : await savePage(record);
        return send({ type: 'done', record: saved });
      } catch {
        send({ type: 'warning', ...feedback(uiLanguage, { key: 'saveFailed' }) });
      }
    }
    send(event);
  }
}

function attachTask(port: Browser.runtime.Port, ready: Promise<boolean>) {
  if (port.name !== 'llm-stream' || port.sender?.url !== browser.runtime.getURL('/sidepanel.html')) {
    port.disconnect();
    return;
  }
  const controller = new AbortController();
  const { signal } = controller;
  let started = false;
  async function withHeartbeat(post: (event: PanelEvent) => void, run: () => Promise<void>) {
    const timer = setInterval(() => post({ type: 'ping' }), 20_000);
    const clear = () => clearInterval(timer);
    signal.addEventListener('abort', clear);
    try {
      await run();
    } finally {
      clear();
      signal.removeEventListener('abort', clear);
    }
  }
  function stop() {
    controller.abort();
  }
  function send(event: PanelEvent) {
    if (signal.aborted) return;
    try {
      port.postMessage(event);
    } catch {
      // The panel can close before the disconnect notification reaches the worker.
      stop();
    }
  }
  let uiLanguage: UiLanguage = 'zh-CN';
  function fail(key: MessageKey) {
    send({ type: 'error', ...feedback(uiLanguage, { key }) });
  }

  async function run(request: PanelRequest) {
    if (!await ready) {
      uiLanguage = await readUiLanguage().catch(() => undefined) ?? uiLanguage;
      return fail('protectSettings');
    }
    const selection = await readSelection(request.profileId,
      request.type === 'start' || request.type === 'selection' ? request.templateId : undefined);
    uiLanguage = selection.uiLanguage;
    const { template, outputLanguage } = selection;
    if (!selection.profile) return fail('chooseModel');
    if (!template) return fail('chooseTemplate');
    const profile = resolveProfile(selection.profile);
    if (typeof profile === 'string') return fail(profile === 'invalidKey' ? 'missingKey' : profile);
    if (signal.aborted) return;
    if (request.type === 'chat') {
      const { recordId } = request;
      const question = request.question.trim();
      if (!question) return fail('emptyQuestion');
      const [record, history] = await Promise.all([getRecord(recordId), listMessages(recordId)]);
      if (!record) return fail('deletedSummary');
      if (signal.aborted) return;
      const createdAt = Math.max(Date.now(), (history.at(-1)?.createdAt ?? 0) + 1);
      const user: ChatMessage = {
        id: crypto.randomUUID(), recordId, role: 'user', content: question, modelId: profile.model, createdAt,
      };
      const reply: ChatMessage = { ...user, id: crypto.randomUUID(), role: 'assistant', content: '' };
      for await (const event of chat(profile, signal, outputLanguage, record, history, question, uiLanguage)) {
        if (signal.aborted) return;
        if (event.type === 'text_delta') reply.content += event.text;
        if (event.type === 'thinking_delta') reply.thinkingText = (reply.thinkingText ?? '') + event.text;
        if (event.type === 'usage') reply.usage = event.usage;
        if (event.type === 'done') {
          reply.createdAt = Math.max(Date.now(), createdAt + 1);
          const turn = [user, reply];
          await saveMessages(turn, record.updatedAt);
          return send({ type: 'done', turn });
        }
        send(event);
      }
      return;
    }
    return runSummary(request, { profile, template, outputLanguage, uiLanguage, signal }, send);
  }

  port.onDisconnect.addListener(stop);
  port.onMessage.addListener((message: PanelRequest) => {
    if (started || (message.type !== 'start' && message.type !== 'chat' && message.type !== 'selection')) return;
    started = true;
    void withHeartbeat(send, () => run(message))
      .catch(() => fail(message.type === 'chat' ? 'chatStorage'
        : message.type === 'selection' ? 'selectionFailed'
        : 'pageFailed'));
  });
}

let menuRegistration: Promise<void> = Promise.resolve();

function registerContextMenu(update = false) {
  if (!browser.contextMenus?.create) return;
  menuRegistration = menuRegistration.then(async () => {
    const title = translator(await readUiLanguage())('selectionMenu');
    if (update) {
      try {
        await browser.contextMenus.update(SELECTION_MENU_ID, { title });
        return;
      } catch {
        // Recreate the item if the browser lost its registration.
      }
    }
    await browser.contextMenus.removeAll();
    browser.contextMenus.create({ id: SELECTION_MENU_ID, title, contexts: ['selection'] });
  }).catch(() => console.warn('Could not register the selection menu.'));
  return menuRegistration;
}

async function probe({ input }: ConnectionRequest): Promise<ConnectionResult> {
  const existing = await readDraftProfile(input.id);
  if (input.id && !existing) return { ok: false, notice: { key: 'modelDeleted' } };
  const profile = resolveProfile(input, existing);
  if (typeof profile === 'string') return { ok: false, notice: { key: profile } };
  return testConnection(profile);
}

type Request = SettingsRequest | PreviewRequest | SeekRequest | ExportProfilesRequest | ConnectionRequest;
const capability: Record<Request['type'], 'options' | 'panel' | 'shared'> = {
  'get-profile': 'shared', 'activate-profile': 'shared', 'activate-template': 'shared',
  'set-theme': 'shared', 'set-ui-language': 'shared', preview: 'panel', seek: 'panel',
  'export-profiles': 'options', 'restore-settings': 'options', 'set-language': 'options',
  'test-connection': 'options',
  'save-profile': 'options', 'copy-profile': 'options', 'delete-profile': 'options',
  'save-template': 'options', 'delete-template': 'options', 'reset-templates': 'options',
};

async function dispatch(request: Request, ready: Promise<boolean>) {
  const failure = async (key: MessageKey) => localizedError(key, await readUiLanguage().catch(() => undefined));
  if (!await ready) return request.type === 'seek' ? false
    : failure(request.type === 'export-profiles' ? 'settingsUnsafe' : 'storageUnsafe');
  switch (request.type) {
    case 'test-connection': return probe(request).catch(() => failure('storageFailed'));
    case 'export-profiles': return exportProfiles().catch(() => failure('profileExportFailed'));
    case 'seek': return seek(request).catch(() => false);
    case 'preview': return readUiLanguage().then(language =>
      readPage(request.tabId, request.url, language, undefined, request.trackId)).catch(() => failure('accessFailed'));
    default: {
      const result = await settings(request).catch(() => failure('storageFailed'));
      if (!('error' in result) && (request.type === 'set-ui-language' || request.type === 'restore-settings')) {
        await registerContextMenu(true);
      }
      return result;
    }
  }
}

export default defineBackground(() => {
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  const ready = Promise.resolve()
    .then(() => browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }))
    .then(() => true, () => false);
  browser.runtime.onStartup.addListener(() => { void registerContextMenu(); });
  browser.runtime.onInstalled.addListener(() => {
    registerContextMenu();
    void ready.then(ok => ok ? settings({ type: 'get-profile' }) : undefined);
  });
  try {
    browser.contextMenus?.onClicked?.addListener((info, tab) => {
      if (info.menuItemId !== SELECTION_MENU_ID) return;
      const text = info.selectionText?.trim();
      if (!text || tab?.id == null) return;
      // Preserve MV3 user gesture: invoke sidePanel.open synchronously before any await.
      void browser.sidePanel.open({ tabId: tab.id }).catch(() => {});
      const task: PendingSelection = {
        id: crypto.randomUUID(),
        text,
        title: tab.title || '',
        rawUrl: tab.url || info.pageUrl || '',
        tabId: tab.id,
        createdAt: Date.now(),
      };
      try {
        void Promise.resolve(browser.storage.session?.set({ pendingSelection: task }))
          .then(() => notifySelection(task), () => notifySelection(task));
      } catch {
        void notifySelection(task);
      }
    });
  } catch {
    // Ignore unimplemented contextMenus.onClicked stub in test environments.
  }

  browser.runtime.onConnect.addListener(port => attachTask(port, ready));
  browser.runtime.onMessage.addListener((request: Request, sender, respond) => {
    const origin = sender.url === browser.runtime.getURL('/options.html') ? 'options'
      : sender.url === browser.runtime.getURL('/sidepanel.html') ? 'panel' : undefined;
    const required = capability[request?.type];
    if (!origin || (required !== 'shared' && required !== origin)) return false;
    if (request.type === 'export-profiles' && request.includeKeys !== true) return false;
    void dispatch(request, ready).then(respond);
    return true;
  });
});
