// 隔离框文档的防回归闸：内容策略、sandbox 属性、脚本转义、nonce。断言写死字面量，改动这些要先想清楚边界。
import { describe, expect, it } from 'vitest';
import { buildSandboxDocument, createSandboxNonce, SANDBOX_ATTRIBUTE, sandboxCsp } from './frames';

const NONCE = '0123456789abcdef0123456789abcdef';
const EXPECTED_CSP = "default-src 'none'; script-src 'nonce-0123456789abcdef0123456789abcdef'; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";
const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${EXPECTED_CSP}">`;

/** 从外层文档里取出嵌着的内层文档。 */
const innerOf = (outer: string) => JSON.parse(/const inner = ("(?:[^"\\]|\\.)*");/.exec(outer)![1]) as string;
const scriptBodies = (doc: string) => Array.from(doc.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi), (match) => match[1]);

describe('隔离框文档', () => {
  const rendererSource = 'globalThis.__probe = "</script><img src=x>" + "<!--" + "</SCRIPT>";';
  const outer = buildSandboxDocument(rendererSource, NONCE);
  const inner = innerOf(outer);

  it('内容策略逐字等于约定的那条，两层都写在文档最前面', () => {
    expect(sandboxCsp(NONCE)).toBe(EXPECTED_CSP);
    expect(outer.startsWith(`<!doctype html><html><head>${CSP_META}`)).toBe(true);
    expect(inner.startsWith(`<!doctype html><html><head>${CSP_META}`)).toBe(true);
  });

  it('sandbox 属性出现的每一处都恰好是 allow-scripts', () => {
    expect(SANDBOX_ATTRIBUTE).toBe('allow-scripts');
    for (const doc of [outer, inner]) {
      const values = Array.from(doc.matchAll(/sandbox["']?\s*[,=]\s*["']([^"']*)["']/gi), (match) => match[1]);
      expect(values.every((value) => value === 'allow-scripts')).toBe(true);
      expect(doc).not.toMatch(/allow-(?:same-origin|popups|top-navigation|forms|modals|downloads)/);
    }
    expect(outer).toContain(`setAttribute('sandbox', "allow-scripts")`);
  });

  it('渲染器源码里的 </script 和 <!-- 不会提前闭合脚本，转义后语义不变', () => {
    expect(scriptBodies(outer)).toHaveLength(1);
    expect(outer.match(/<\/script/gi)).toHaveLength(1);
    expect(inner.match(/<\/script/gi)).toHaveLength(1);
    expect(inner).not.toContain('<!--');
    // <img> 仍在脚本里，是字符串的一部分，不会被当成标签。
    expect(scriptBodies(inner)[0]).toContain('<img src=x>');

    const [body] = scriptBodies(inner);
    const probe = globalThis as { __probe?: string };
    new Function(body)();
    expect(probe.__probe).toBe('</script><img src=x><!--</SCRIPT>');
    delete probe.__probe;
  });

  it('内层有渲染器的挂载点，脚本带 nonce', () => {
    expect(inner).toContain('<div id="head" hidden></div><div id="root"></div>');
    expect(inner).toContain(`<script nonce="${NONCE}">`);
    expect(outer).toContain(`<script nonce="${NONCE}">`);
  });

  it('外层只认父窗口交来的端口', () => {
    expect(outer).toContain(`event.source !== window.parent || event.data !== "sully-custom-app-port"`);
  });
});

describe('nonce', () => {
  it('每次不同，只含十六进制字符', () => {
    const nonces = Array.from({ length: 20 }, createSandboxNonce);
    expect(new Set(nonces).size).toBe(20);
    for (const nonce of nonces) expect(nonce).toMatch(/^[0-9a-f]{32}$/);
  });
});
