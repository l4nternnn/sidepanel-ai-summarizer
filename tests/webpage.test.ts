import { expect, test } from 'vitest';
import { extractWebpage } from '../src/lib/extract/webpage';

test('提取标准文章为纯文本，保留原页面结构和节点', () => {
  const paragraph = '河流的季节变化，影响周围城市的用水规划。'.repeat(24);
  document.body.innerHTML = `<nav>首页</nav><article><h1>城市供水</h1>
    <p>${paragraph}</p><p>本次观测持续了三年。</p></article>`;
  const before = document.documentElement.outerHTML;
  const node = document.querySelector('p');
  const article = extractWebpage(document);
  expect(article.extractionMethod).toBe('readability');
  expect(article.text).toContain(paragraph);
  expect(article.text).not.toMatch(/首页|<p>/);
  expect(document.documentElement.outerHTML).toBe(before);
  expect(document.querySelector('p')).toBe(node);
});

test.each([
  ['短文章', '<article><p>城市供水</p></article>'],
  ['非文章', '<main><div>城市</div><div>供水</div></main>'],
  ['无主标签', '<div>城市<br>供水</div>'],
])('%s降级为可见正文，排除隐藏内容和噪声', (_, html) => {
  document.body.innerHTML = `<nav>导航</nav>${html}<footer>版权</footer>`;
  const root = document.querySelector('article,main') ?? document.body;
  root.insertAdjacentHTML('beforeend', `<script>代码</script><style>.hidden {display:none}</style>
    <p class="hidden">隐藏</p><aside>推广</aside><noscript>提示</noscript><div hidden>折叠</div>`);
  const before = document.body.innerHTML;
  const result = extractWebpage(document);
  expect(result.extractionMethod).toBe('fallback-text');
  expect(result.text).toMatch(/^城市\s*供水$/);
  expect(document.body.innerHTML).toBe(before);
});

test('嵌套文章只提取一次，并保持页面阅读顺序', () => {
  document.body.innerHTML = '<main><article>问题<article>回答</article></article><article>补充</article></main>';
  expect(extractWebpage(document).text.replace(/\s/g, '')).toBe('问题回答补充');
});

test.each([[199, 'fallback-text'], [200, 'readability']] as const)(
  '可读性预判通过时，按 %i 个非空白字符判断是否降级', (count, method) => {
    document.body.innerHTML = `<article><p>${'文   '.repeat(count)}</p></article>`;
    const result = extractWebpage(document);
    expect(result.extractionMethod).toBe(method);
    expect(result.text.replace(/\s/g, '')).toBe('文'.repeat(count));
  },
);
