import { describe, expect, it } from 'vitest';
import { validateManifest } from './manifest';
import { canonicalJson, customAppFingerprint, customAppReviewStatus, parseCustomAppReviewList } from './review';

// 一份只写了必填字段的旧包。它的指纹是定死的：validateManifest 以后加字段时如果往旧包的结果里补了默认值，这里会挂。
const oldManifest = { id: 'com.example.diary', name: '小明的日记', version: '1.0.0', author: '小明', api: 1, permissions: [] };
const code = 'document.body.textContent = "你好";\n';
const GOLDEN = '5e91f34d013f773ef345c9ecf0e2bdf4a9f2653205a87456ed4c0196968b61fe';

const validated = () => {
  const result = validateManifest(oldManifest);
  if (!result.ok) throw new Error(result.error);
  return result.manifest;
};

describe('customAppFingerprint', () => {
  it('旧包的指纹不随校验逻辑变化', async () => {
    expect(await customAppFingerprint({ manifest: validated(), code, icon: '' })).toBe(GOLDEN);
  });

  it('校验结果再校验一遍，指纹不变（导出再导入还是同一个包）', async () => {
    const again = validateManifest(JSON.parse(JSON.stringify(validated())));
    if (!again.ok) throw new Error(again.error);
    expect(await customAppFingerprint({ manifest: again.manifest, code, icon: '' })).toBe(GOLDEN);
  });

  it('manifest、代码、图标任何一样变了指纹都变', async () => {
    const base = { manifest: validated(), code, icon: '' };
    const variants = [
      { ...base, manifest: { ...base.manifest, permissions: ['profile' as never] } },
      { ...base, code: `${code} ` },
      { ...base, icon: 'data:image/png;base64,AA==' },
    ];
    for (const variant of variants) expect(await customAppFingerprint(variant)).not.toBe(GOLDEN);
  });

  it('键的先后不影响结果', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { f: 1, e: undefined }], c: '你' } })).toBe('{"a":{"c":"你","d":[2,{"f":1}]},"b":1}');
  });
});

describe('parseCustomAppReviewList', () => {
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);

  it('格式不对的整份不要', () => {
    for (const raw of [null, [], { v: 2, reviewed: [], revoked: {} }, { v: 1, reviewed: 'x', revoked: {} }, { v: 1, reviewed: [], revoked: [] }]) {
      expect(parseCustomAppReviewList(raw)).toBeNull();
    }
  });

  it('丢掉不合规的条目，两边都有的按撤销算', () => {
    const list = parseCustomAppReviewList({ v: 1, reviewed: [a, b, 'nope', 3], revoked: { [b]: '偷偷联网', bad: 'x', [a.toUpperCase()]: 'x' } });
    expect(list).toEqual({ v: 1, reviewed: [a], revoked: { [b]: '偷偷联网' } });
    expect(customAppReviewStatus(a, list!)).toBe('reviewed');
    expect(customAppReviewStatus(b, list!)).toBe('revoked');
    expect(customAppReviewStatus('c'.repeat(64), list!)).toBe('none');
    expect(customAppReviewStatus('constructor', list!)).toBe('none');
  });
});
