import { isProbablyReaderable, Readability } from '@mozilla/readability';
import type { ExtractedContent } from '../../shared/types';
import { normalizeUrl } from '../../shared/url';

const noise = 'script,style,nav,footer,aside,noscript,template,iframe,svg,[hidden],[aria-hidden="true"],[role="navigation"]';

function visibleText(doc: Document): string {
  // A detached clone has no computed styles. Only read from the live tree.
  const articles: string[] = [];
  const mains: string[] = [];
  function read(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as Element;
    if (el.matches(noise)) return '';
    const style = doc.defaultView?.getComputedStyle(el);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.opacity === '0') return '';
    const content = Array.from(el.childNodes, read).join('');
    if (el.matches('article') && !el.parentElement?.closest('article')) articles.push(content);
    const main = 'main,[role="main"]';
    if (el.matches(main) && !el.parentElement?.closest(main)) mains.push(content);
    return style?.display === 'inline' && el.tagName !== 'BR' ? content : `\n${content}\n`;
  }
  const body = doc.body ? read(doc.body) : '';
  const text = articles.join('\n').trim() || mains.join('\n').trim() || body.trim();
  return text.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean).join('\n');
}

function readArticle(doc: Document) {
  try {
    if (isProbablyReaderable(doc)) return new Readability(doc.cloneNode(true) as Document).parse();
  } catch {
    // Malformed pages can still have useful visible text.
    return null;
  }
}

export function extractWebpage(doc: Document): ExtractedContent {
  const article = readArticle(doc);
  const parsed = article?.textContent?.trim() ?? '';
  const fallback = parsed.replace(/\s/g, '').length < 200;
  const text = fallback ? visibleText(doc) : parsed;
  return {
    sourceType: 'webpage',
    rawUrl: doc.URL,
    normalizedUrl: normalizeUrl(doc.URL),
    title: article?.title || doc.title,
    text,
    charCount: text.length,
    extractionMethod: fallback ? 'fallback-text' : 'readability',
  };
}
