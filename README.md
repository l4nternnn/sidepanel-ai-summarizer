[English](README.md) | [简体中文](README.zh-CN.md)

# SidePanel AI Summarizer / AI 网页总结

[![CI](https://github.com/l4nternnn/sidepanel-ai-summarizer/actions/workflows/ci.yml/badge.svg)](https://github.com/l4nternnn/sidepanel-ai-summarizer/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/l4nternnn/sidepanel-ai-summarizer)](https://github.com/l4nternnn/sidepanel-ai-summarizer/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Edge & Chrome MV3](https://img.shields.io/badge/Edge_%26_Chrome-MV3-2563EB)

Summarize articles, selected text and video subtitles in the browser side panel. Ask follow-up questions without leaving the page. Bring your own API key (BYOK): settings and history stay on your device, and the extension calls your chosen model endpoint directly.

> **Interface language:** Simplified Chinese is the default, even in an English browser. Click **EN** in the side panel header or choose **English** under **界面语言** in Options. Use **ZH** to switch back. Open panels, Options and the selection menu update immediately. This does not change the summary output language.
>
> **Availability:** Install through **Developer mode → Load unpacked**. The extension is not yet listed on Microsoft Edge Add-ons or the Chrome Web Store.

## Installation

### Option A: Prebuilt ZIP

1. Open [GitHub Releases](https://github.com/l4nternnn/sidepanel-ai-summarizer/releases). Under **Assets**, download the file ending in `-edge.zip` or `-chrome.zip`, not the source archive. If no release is available yet, use Option B.
2. Extract it to a folder you will keep. Locate the directory containing `manifest.json`.
3. Load that directory using the browser instructions below.

### Option B: Build from source

With Node.js 24+ and pnpm 11 (project pin: `11.21.0`), run:

```sh
git clone https://github.com/l4nternnn/sidepanel-ai-summarizer.git
cd sidepanel-ai-summarizer
pnpm install --frozen-lockfile
pnpm build:edge
pnpm build:chrome
```

Only the build for your browser is required.

| Browser | Load unpacked | Directory for a source build |
| --- | --- | --- |
| Microsoft Edge | Open `edge://extensions`, enable **Developer mode**, click **Load unpacked** and select the directory. | `.output/edge-mv3/` |
| Google Chrome | Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the directory. | `.output/chrome-mv3/` |

## First Summary

1. Click the toolbar icon or use the suggested shortcut `Alt+S` to open the panel. Click **EN**, then the gear (**Open settings**) to open Options.
2. Choose one of seven **Provider presets**: OpenAI, DeepSeek, OpenRouter, SiliconFlow, Anthropic, Gemini or Ollama (local). Check the Base URL and Model ID, then enter your key if required. **Test Connection** sends a small request using the unsaved draft and shows latency in ms without saving changes.
3. Click **Save settings**. For a new profile, click **Set as default** or select it under **Current model** in the panel. For English summaries, also set **Default output language** to **English**.
4. Visit a regular HTTP(S) page. Choose a prompt, optionally expand **View or edit source**, then click **Start summary**. Browser internal pages and other restricted pages cannot be extracted.

| Streaming protocol | Default Base URL | Prefilled Model ID |
| --- | --- | --- |
| `openai-compatible` (Chat Completions) | `https://api.openai.com/v1` | `gpt-4o-mini` |
| `anthropic` (Messages) | `https://api.anthropic.com` | `claude-sonnet-4-6` |
| `gemini` (streamGenerateContent) | `https://generativelanguage.googleapis.com` | `gemini-3.8-flash` |

These are protocol defaults, not a guarantee of provider availability. New profiles start at **64,000 characters**, not tokens. Enter a base address, not a full request URL.

Only OpenAI-compatible endpoints on `localhost`, `127.0.0.1` or `[::1]` allow a blank API key. For example, choose Ollama, keep `http://localhost:11434/v1` and select an installed model. Remote endpoints and native Anthropic and Gemini always require a key. A blank field reuses a saved key only at the same Base URL. Changing that URL requires key re-entry; create a new profile for keyless use.

Connection tests, summaries and chat show localized hints for allowlisted HTTP or SSE error codes, such as an unknown model or exhausted quota. Raw provider error bodies are never displayed.

## Features

- **Browser language.** The extension name, description and toolbar tooltip follow the browser locale via MV3 catalogs (`en`, fallback `zh_CN`), independently of **Interface language** in Options.
- **Manual triggers.** The toolbar and `Alt+S` open the panel without starting generation. To summarize a passage immediately, select it and right-click **Summarize selection with AI**. This creates a separate history entry.
- **Three streaming adapters.** Create, duplicate, edit or delete profiles and switch them in the panel. Expand reasoning and inspect token usage when the provider returns them. Stop generation or retry a failed request.
- **Articles and long inputs.** `@mozilla/readability` extracts the article; short or missing results fall back to visible text. The collapsible editor lets you remove material before sending. Over-budget inputs use Map-Reduce: summarize overlapping chunks, then merge the notes. You can inspect the first round of notes. Multiple calls may cost more.
- **Video notes.** Switch tracks on YouTube watch pages (`json3`) and Bilibili videos (current part of multi-part videos, WBI requests). Click `[MM:SS]` or `[HH:MM:SS]` in a summary or answer to seek in the matching active video. Without subtitles, summarize just the title and available description, or paste a transcript. No audio transcription is performed.
- **Adaptive summaries.** Simple (default) focuses on core takeaways. In-Depth keeps details, caveats and differing viewpoints. Both adapt Markdown to the source, from tutorials to discussions. Selected text gets a response proportional to its length. Video Timeline keeps its timestamp format.
- **Prompts and language.** Unedited presets switch names and prompts with the interface. **Restore built-in defaults** resets all three in the current language and preserves custom templates. Output options are Simplified Chinese (default), the source language, English, Japanese and Traditional Chinese.
- **Template variables.** Use `{{title}}`, `{{url}}`, `{{sourceType}}` (in the interface language), `{{content}}` and `{{language}}`. Simple and In-Depth send the HTTP(S) origin and path via `{{url}}`, excluding credentials, query and fragment. If neither prompt includes `{{content}}`, the source is appended automatically.
- **Chat with Page.** Ask about a saved summary and its source. Use `Enter` to send and `Shift+Enter` for a newline. Switch models between turns or clear the chat without losing the summary. Successfully replacing a page summary clears its previous chat after confirmation.
- **Local history.** Combine title, domain or summary search with a source filter (All, Webpage, Video or Selection). IndexedDB caches page summaries by normalized URL, ignoring common tracking parameters while distinguishing Bilibili parts. Reopening a cached page does not call the model.
- **Markdown downloads.** Download the summary alone or with the conversation in one click as `<sanitized-title>-YYYYMMDD.md`. Hover over a fenced code block in a summary or answer to copy just the code.
- **Export and restore.** Copy Markdown with headers in the current interface language, with or without the conversation. JSON backups include history, messages, templates and preferences. Older backups without `uiLanguage` keep your local interface language. Profiles and API keys are excluded by default.
- **Flash-free themes.** `system` (default), `light` and `dark` are applied before React renders. System mode follows changes to your OS theme.

## Screenshots

> Screenshots will be added after real-browser testing in Edge and Chrome.

## Permissions and Privacy

| Permission | Why it is requested |
| --- | --- |
| `storage` | Store profiles, templates and preferences locally; hand off pending selections through session storage. |
| `unlimitedStorage` | Allow larger local histories, including source text, subtitles and conversations. Disk space still matters. |
| `contextMenus` | Add the right-click action for selected text. |
| `tabs` | Identify the active tab, read its title and URL, follow navigation and match cached summaries. |
| `scripting` | Extract text on demand, read YouTube player information and seek to a video timestamp. |
| `sidePanel` | Display summaries and conversations alongside the current tab. |
| `<all_urls>` (host access) | Support arbitrary HTTP(S) articles, video sites and subtitle hosts, and user-configured model endpoints. |

**Local storage does not mean offline inference.** There is no project backend. Page loads never automatically send content to a model. Starting a summary, using the selection action or asking a question sends relevant text and prompts directly to the selected endpoint. Chat may include the source or chunk notes, the summary and recent turns. Switching providers can therefore share prior context with a different service.

With the panel open, an uncached video can trigger metadata and subtitle requests to the video platform before you start a summary. Bilibili API requests can include your existing login cookies. The extension does not request the `cookies` permission.

Saved keys are stored **unencrypted** only in `chrome.storage.local`, with access restricted to `TRUSTED_CONTEXTS`. Only the background service worker reads them from storage. Normal settings responses expose only whether a key is set. Explicitly opting into profile export sends plaintext keys to Options for the JSON file. Even default backups contain original content and URLs. Keep them private and use trusted HTTPS endpoints.

## Development

WXT (Manifest V3), TypeScript, React 19, Tailwind CSS 4, Readability, `react-markdown` with GFM, streaming Fetch/SSE and IndexedDB. Tests use Vitest, jsdom, Testing Library and fake-indexeddb.

| Command | Purpose |
| --- | --- |
| `pnpm install --frozen-lockfile` | Install locked dependencies and run `wxt prepare` via `postinstall`. |
| `pnpm dev:edge` / `pnpm dev:chrome` | Start WXT development for the chosen browser. |
| `pnpm typecheck` | Check TypeScript without emitting files. |
| `pnpm test` | Run Vitest only. |
| `pnpm test:e2e` | After `pnpm build:chrome`, load the real MV3 extension in Playwright Chromium and smoke-test Options and the panel against local HTTP/SSE fixtures. No API key needed. |
| `pnpm build:edge` / `pnpm build:chrome` | Build an unpacked MV3 extension. |
| `pnpm zip:edge` / `pnpm zip:chrome` | Build a browser-specific archive in `.output/`. |

If Playwright Chromium is missing, run `pnpm exec playwright install chromium` once. On Windows, run pnpm commands one at a time to avoid file rename conflicts.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) (in Simplified Chinese) · [MIT License](LICENSE) © 2026 L4NTERNNN
