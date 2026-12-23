import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Markdown, { type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { seekVideo } from '../../src/shared/client';
import { useLanguage } from '../../src/shared/useSettings';
import type { SeekRequest, SummaryRecord } from '../../src/shared/types';

export type Body = Pick<SummaryRecord, 'summaryMarkdown' | 'thinkingText' | 'usage' | 'chunkSummaries'> & {
  target?: Pick<SeekRequest, 'tabId' | 'url'>;
};

// Transform parsed text nodes only. Code and link subtrees remain untouched.
function timestamps() {
  type Element = NonNullable<ExtraProps['node']>;
  function visit(parent: Pick<Element, 'children'>) {
    parent.children = parent.children.flatMap((child): Element['children'] => {
      if (child.type === 'element' && !['a', 'pre', 'code'].includes(child.tagName)) visit(child);
      if (child.type !== 'text') return [child];
      return child.value.split(/(\[(?:\d{2}:)?[0-5]\d:[0-5]\d\])/g).map((value, i) => {
        if (i % 2 === 0) return { type: 'text', value };
        const seconds = value.slice(1, -1).split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
        return { type: 'element', tagName: 'button', properties: { value: String(seconds) }, children: [{ type: 'text', value }] };
      });
    });
  }
  return visit;
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const { tr } = useLanguage();
  const block = useRef<HTMLPreElement>(null);
  const [status, setStatus] = useState<'copyCode' | 'copied' | 'copyFailed'>('copyCode');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    if (!block.current) return;
    try {
      await navigator.clipboard.writeText(block.current.textContent.replace(/\n$/, ''));
      setStatus('copied');
    } catch {
      setStatus('copyFailed');
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus('copyCode'), 2000);
  }
  return <div className="code-block">
    <button type="button" className="ghost" onClick={() => void copy()} title={tr(status)} aria-live="polite">
      {status === 'copied' ? <Check size={14} /> : <Copy size={14} />}{tr(status)}
    </button>
    <pre ref={block}>{children}</pre>
  </div>;
}

export function SummaryBody({ summaryMarkdown, thinkingText, usage, chunkSummaries, target }: Body) {
  const { tr } = useLanguage();
  const [failed, setFailed] = useState(false);
  async function seek(seconds: number) {
    if (!target) return;
    const ok = await seekVideo({ type: 'seek', ...target, seconds });
    setFailed(!ok);
  }
  return <>
    {thinkingText && <details>
      <summary>{tr('reasoning')}</summary>
      <p className="muted max-h-64 overflow-auto whitespace-pre-wrap">{thinkingText}</p>
    </details>}
    {summaryMarkdown && <article className="markdown" aria-label={tr('summary')}>
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={target ? [timestamps] : []} skipHtml disallowedElements={['img']}
        components={{
          pre: CodeBlock,
          a: ({ href, children }) => href && /^(https?:|mailto:)/i.test(href)
            ? <a href={href} target="_blank" rel="noreferrer">{children}</a>
            : <span>{children}</span>,
          button: ({ children, value }) => <button className="timestamp" onClick={() => void seek(Number(value))}>{children}</button>,
        }}>
        {summaryMarkdown}
      </Markdown>
    </article>}
    {failed && <p role="alert">{tr('missingPlayer')}</p>}
    {usage && <footer aria-label={tr('usage')} className="muted mt-3 flex flex-wrap gap-x-3 text-xs">
      <strong>Token</strong>
      {usage.inputTokens != null && <span>{tr('input', usage.inputTokens)}</span>}
      {usage.outputTokens != null && <span>{tr('output', usage.outputTokens)}</span>}
      {usage.thinkingTokens != null && <span>{tr('thinking', usage.thinkingTokens)}</span>}
      {usage.totalTokens != null && <span>{tr('total', usage.totalTokens)}</span>}
    </footer>}
    {!!chunkSummaries?.length && <details>
      <summary>{tr('chunks', chunkSummaries.length)}</summary>
      <ol className="muted list-decimal space-y-2 pl-5">
        {chunkSummaries.map((summary, i) => <li className="whitespace-pre-wrap" key={i}>{summary}</li>)}
      </ol>
    </details>}
  </>;
}
