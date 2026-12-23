import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';

const title = 'Measuring City Heat? A Field Study*';
const evidence = 'Thirty sensors recorded temperatures every five minutes';
const article = `<!doctype html><html lang="en"><title>${title}</title>
  <nav>Unrelated navigation</nav><main><article><h1>${title}</h1>
  <p>${evidence} during the warmest week of July. Researchers placed the instruments
  at the same height along two parallel streets, one lined with mature trees and the
  other surrounded by open parking lots. Each morning they checked the readings.</p>
  <p>By midafternoon the shaded street was consistently cooler. The difference was
  greatest near the school entrance, where a continuous canopy protected the pavement
  for several hours. The team compared readings from the same minute to account for clouds.</p>
  <p>Next summer the city will repeat the experiment after planting new trees.
  Residents can use the public measurements to plan walking routes on hot days,
  and planners can identify which crossings still need additional shade.</p>
  </article></main></html>`;
const secret = 'SENSITIVE_RAW_UPSTREAM_LEAK_TOKEN';
const snippet = 'const sensors = 30;';
const fence = `\`\`\`js\n${snippet}\n\`\`\``;

function mockServer() {
  const finish = Promise.withResolvers();
  const server = createServer(async (req, res) => {
    if (req.url === '/article') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(article);
      return;
    }
    if (req.method !== 'POST' || !['/v1/chat/completions', '/v1/err/chat/completions'].includes(req.url)) {
      res.writeHead(404).end();
      return;
    }
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) body += chunk;
    const { messages, stream, model } = JSON.parse(body);
    if (req.headers.authorization !== undefined || !stream || model !== 'llama3.2') {
      res.writeHead(403).end();
      return;
    }
    if (req.url === '/v1/err/chat/completions') {
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        error: { code: 'model_not_found', message: secret },
      }));
      return;
    }
    const probe = messages.length === 1 && messages[0].content === 'Reply OK';
    if (!probe && !messages.some(m => m.content.includes(evidence))) {
      res.writeHead(422).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const send = content => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
    if (probe) send('OK');
    else {
      send('## Heat survey\n\n');
      // Prove that the first delta is rendered before the stream finishes.
      await finish.promise;
      send(fence);
    }
    res.end('data: [DONE]\n\n');
  });
  return { server, finish: finish.resolve };
}

async function configure(page, origin, base) {
  await page.goto(`${origin}/options.html`);
  const language = page.getByRole('combobox', { name: /界面语言|Interface language/ });
  await language.selectOption('zh-CN');
  await expect(page.getByRole('heading', { name: '模型设置' })).toBeVisible();
  await language.selectOption('en');
  await expect(page.getByRole('heading', { name: 'Model settings' })).toBeVisible();
  await expect(page.getByLabel('Template name')).toHaveValue('Simple');
  await page.getByLabel('Provider preset').selectOption('Ollama');
  const url = page.getByLabel('Base URL');
  await expect(url).toHaveValue('http://localhost:11434/v1');
  await expect(page.getByLabel('API Key', { exact: true })).toHaveValue('');
  const probe = page.getByRole('button', { name: 'Test Connection' });
  await url.fill(`${base}/v1/err`);
  await probe.click();
  await expect(page.getByRole('alert')).toContainText('Model not found. Check the Model ID and access permissions.');
  await expect(page.locator('body')).not.toContainText(secret);
  await url.fill(`${base}/v1`);
  await probe.click();
  await expect(page.getByRole('status')).toHaveText(/Connected · \d+ ms/);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
}

test('MV3: configure Ollama, stream an article summary and export it from history', async () => {
  const extension = resolve('.output/chrome-mv3');
  const profile = await mkdtemp(join(tmpdir(), 'summarizer-'));
  const { server, finish } = mockServer();
  let context;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium', headless: true, acceptDownloads: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).hostname;
    expect(id).toMatch(/^[a-p]{32}$/);
    const origin = `chrome-extension://${id}`;
    const panel = await context.newPage();
    await configure(panel, origin, base);
    await panel.goto(`${origin}/sidepanel.html`);

    // Keep the article active for tabs.query; dispatch without activating the panel tab.
    const page = await context.newPage();
    await page.goto(`${base}/article`);
    await page.bringToFront();
    await expect(panel.getByRole('heading', { name: title })).toBeVisible();
    const button = name => panel.getByRole('button', { name, exact: true });
    await button('Start summary').dispatchEvent('click');
    await expect(panel.getByRole('heading', { name: 'Heat survey' })).toBeVisible();
    finish();
    await expect(panel.locator('article pre code')).toHaveText(snippet);
    await expect(button('Download Markdown')).toBeVisible();
    await button('History').dispatchEvent('click');
    await panel.bringToFront();
    await expect(button(title)).toBeVisible();
    await button('Video').click();
    await expect(panel.getByText('No matching entries')).toBeVisible();
    await expect(button(title)).toHaveCount(0);
    await button('Webpage').click();
    await button(title).click();

    await panel.locator('article pre').hover();
    await button('Copy code').click();
    await expect(button('Copied')).toBeVisible();
    const pending = panel.waitForEvent('download');
    await button('Download Markdown').click();
    const download = await pending;
    expect(download.suggestedFilename()).toMatch(/^Measuring City Heat A Field Study-\d{8}\.md$/);
    const markdown = await readFile(await download.path(), 'utf8');
    expect(markdown).toContain(`${base}/article`);
    expect(markdown).toContain(fence);
  } finally {
    finish();
    server.close();
    server.closeAllConnections();
    try {
      await context?.close();
    } finally {
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  }
});
