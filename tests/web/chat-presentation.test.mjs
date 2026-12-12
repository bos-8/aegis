import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire, registerHooks} from 'node:module';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';

const require = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const ts = require('typescript');
const {createElement: h} = require('react');
const {renderToStaticMarkup: render} = require('react-dom/server');
const {NextIntlClientProvider} = require('next-intl');
const root = new URL('../../apps/web/src/', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    const candidate = specifier.startsWith('@/') ? new URL(specifier.slice(2), root) :
      context.parentURL?.startsWith(root.href) && specifier.startsWith('.') ? new URL(specifier, context.parentURL) : null;
    if (candidate) for (const suffix of ['', '.ts', '.tsx', '/index.ts']) {
      const target = fileURLToPath(candidate) + suffix;
      if (existsSync(target) && statSync(target).isFile()) return next(pathToFileURL(target).href, context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.startsWith(root.href)) return next(url, context);
    if (url.endsWith('.css')) return {format:'module', shortCircuit:true, source:'export default {content:"markdown",tableScroll:"table-scroll"};'};
    if (!url.endsWith('.tsx')) return next(url, context);
    return {format:'module', shortCircuit:true, source:ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'), {
      compilerOptions:{module:ts.ModuleKind.ESNext, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022}, fileName:fileURLToPath(url),
    }).outputText};
  },
});
const {ChatMarkdown} = await import('../../apps/web/src/app/[locale]/chat/chat-markdown.tsx');
const {ChatProcessing} = await import('../../apps/web/src/app/[locale]/chat/chat-processing.tsx');
const {chatFirstName} = await import('../../apps/web/src/lib/chat-personalization.ts');

test('one selected alias is linked throughout Markdown tables, plain text and code',()=>{
 const html=render(h(ChatMarkdown,{content:'[FIRMA_7] and `[FIRMA_7]`\n\n| Company |\n| --- |\n| [FIRMA_7] |',activeToken:'[FIRMA_7]'}));
 assert.equal((html.match(/data-chat-token="\[FIRMA_7\]"/g)||[]).length,3);
 assert.equal((html.match(/data-selected="true"/g)||[]).length,3);
 assert.match(html,/<code><mark/);
});

test('chat renders GFM tables, code and checklists while excluding active HTML, images and script links', () => {
  const content = '# Heading\n\n| Field | Value |\n| --- | --- |\n| One | **Two** |\n\n- [x] Done\n\n```js\nconst value = 1;\n```\n\n<script>alert(1)</script>\n\n![tracker](https://example.invalid/pixel)\n\n[unsafe](javascript:alert%281%29)';
  const html = render(h(ChatMarkdown,{content}));
  assert.match(html, /<h1>Heading<\/h1>/);
  assert.match(html, /<table>/); assert.match(html, /<th>Field<\/th>/); assert.match(html, /<strong>Two<\/strong>/);
  assert.match(html, /type="checkbox"/); assert.match(html, /<pre><code class="language-js">/);
  assert.doesNotMatch(html, /<script|<img|href="javascript:/);
});

test('local personalization changes visible text only and never copies a name into links or code', () => {
  const html = render(h(ChatMarkdown,{firstName:'Alicja', content:'Hello CHAT_CURRENT_USER_NAME. [Profile](https://example.invalid/CHAT_CURRENT_USER_NAME) `CHAT_CURRENT_USER_NAME`'}));
  assert.match(html, /Hello Alicja/);
  assert.match(html, /href="https:\/\/example.invalid\/CHAT_CURRENT_USER_NAME"/);
  assert.match(html, /<code>CHAT_CURRENT_USER_NAME<\/code>/);
  assert.doesNotMatch(render(h(ChatMarkdown,{content:'Hello CHAT_CURRENT_USER_NAME'})), /Alicja/);
  assert.equal(chatFirstName('alice@example.invalid'),null);
  assert.equal(chatFirstName('<script>alert(1)</script>'),null);
  assert.equal(chatFirstName('Żaneta'),'Żaneta');
});

test('processing distinguishes completed, failed, waiting and skipped stages without false success', () => {
  const messages = JSON.parse(readFileSync(new URL('../../apps/web/messages/en/chat.json',import.meta.url),'utf8'));
  const html = render(h(NextIntlClientProvider,{locale:'en',messages,timeZone:'Europe/Warsaw'},h(ChatProcessing,{state:{anonymize:false,
    stages:{input:'complete',provider:'failed',output:'pending',storage:'skipped'}}})));
  assert.match(html,/data-processing-stage="input" data-status="complete"/);
  assert.match(html,/data-processing-stage="provider" data-status="failed"/);
  assert.match(html,/data-processing-stage="output" data-status="pending"/);
  assert.match(html,/data-processing-stage="storage" data-status="skipped"/);
  assert.match(html,/Local safeguards and secret masking/);
  assert.equal((html.match(/data-status="complete"/g)||[]).length,1);
});
