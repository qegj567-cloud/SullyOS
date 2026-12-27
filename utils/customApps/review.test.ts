import { describe, expect, it } from 'vitest';
import { validateManifest } from './manifest';
import { canonicalJson, customAppContentFlags, customAppFingerprint, customAppReviewStatus, parseCustomAppReviewList, customAppAuthorRelation } from './review';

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

  it('旧包里带着版本 2 才有的同名字段、但值不合法：当表外字段丢掉，指纹和不带时一样', async () => {
    const dirty = validateManifest({ ...oldManifest, widgets: { today: 'x' } });
    if (!dirty.ok) throw new Error(dirty.error);
    expect(await customAppFingerprint({ manifest: dirty.manifest, code, icon: '' })).toBe(GOLDEN);
    const withPurposes = {
      ...oldManifest, permissions: ['model', 'write'],
      modelPurposes: [{ id: 'sum', label: '总结', trigger: 'user' }],
      writePurposes: [{ id: 'say', label: '说一句', target: 'chat.text', as: 'user', trigger: 'user' }],
    };
    const junk = { ...withPurposes, modelPurposes: [{ ...withPurposes.modelPurposes[0], kind: 'text' }], writePurposes: [{ ...withPurposes.writePurposes[0], openButton: 'yes' }], widgets: [] };
    const [clean, noisy] = [withPurposes, junk].map((raw) => {
      const result = validateManifest(raw);
      if (!result.ok) throw new Error(result.error);
      return result.manifest;
    });
    expect(await customAppFingerprint({ manifest: noisy, code, icon: '' })).toBe(await customAppFingerprint({ manifest: clean, code, icon: '' }));
  });

  it('旧包里带着版本 4 才有的同名 shortcuts、但值不合法：指纹和不带时一样', async () => {
    for (const shortcuts of ['x', {}, [{ id: 'log' }], []]) {
      const result = validateManifest({ ...oldManifest, shortcuts });
      if (!result.ok) throw new Error(result.error);
      expect(await customAppFingerprint({ manifest: result.manifest, code, icon: '' })).toBe(GOLDEN);
    }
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
    expect(list).toEqual({ v: 1, reviewed: [a], restricted: {}, revoked: { [b]: '偷偷联网' }, owners: {} });
    expect(customAppReviewStatus(a, list!)).toBe('reviewed');
    expect(customAppReviewStatus(b, list!)).toBe('revoked');
    expect(customAppReviewStatus('c'.repeat(64), list!)).toBe('none');
    expect(customAppReviewStatus('constructor', list!)).toBe('none');
  });
});

describe('名单里带敏感标签的过审包', () => {
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((char) => char.repeat(64));

  it('没有 restricted 的旧名单照样读，当它是空的；restricted 格式不对也只当空的', () => {
    for (const restricted of [undefined, null, [], 'x', 3]) {
      expect(parseCustomAppReviewList({ v: 1, reviewed: [a], restricted, revoked: {} })).toEqual({ v: 1, reviewed: [a], restricted: {}, revoked: {}, owners: {} });
    }
  });

  it('标签去重、按固定顺序；空的、全不认识的、指纹不合规的丢掉；撤销的按撤销算；又在过审里的按带标算', () => {
    const list = parseCustomAppReviewList({
      v: 1,
      reviewed: [a, e],
      restricted: { [b]: ['sensitive', 'adult', 'adult', 'nope'], [c]: [], [d]: ['nope'], [e]: ['gore'], [a.toUpperCase()]: ['adult'], bad: ['adult'], [a + 'x']: 'adult' },
      revoked: { [d]: '' },
    })!;
    expect(list.reviewed).toEqual([a]);
    expect(list.restricted).toEqual({ [b]: ['adult', 'sensitive'], [e]: ['gore'] });
    expect(customAppReviewStatus(b, list)).toBe('restricted');
    expect(customAppReviewStatus(c, list)).toBe('none');
    expect(customAppReviewStatus(d, list)).toBe('revoked');
    expect(customAppContentFlags(b, list)).toEqual(['adult', 'sensitive']);
    expect(customAppContentFlags(a, list)).toEqual([]);
    expect(customAppContentFlags(d, list)).toEqual([]);
    expect(customAppContentFlags(b, null)).toEqual([]);
    expect(customAppContentFlags('constructor', list)).toEqual([]);
  });

  it('同一个指纹又在撤销里：不进 restricted', () => {
    const list = parseCustomAppReviewList({ v: 1, reviewed: [], restricted: { [b]: ['adult'] }, revoked: { [b]: '有问题' } })!;
    expect(list.restricted).toEqual({});
    expect(customAppReviewStatus(b, list)).toBe('revoked');
  });
});

describe('名单里的归属编号', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(64));
  const parse = (owners: unknown) => parseCustomAppReviewList({ v: 1, reviewed: [a, b, c, d], restricted: {}, revoked: {}, owners })!;

  it('编号相同是同一位作者，不同是另一位；缺一个就是不知道', () => {
    const list = parse({ [a]: a, [b]: a, [c]: c });
    expect(customAppAuthorRelation(a, b, list)).toBe('same');
    expect(customAppAuthorRelation(a, c, list)).toBe('different');
    expect(customAppAuthorRelation(a, d, list)).toBe('unknown');
    expect(customAppAuthorRelation(a, b, null)).toBe('unknown');
    // 就是同一个包，不用名单也知道
    expect(customAppAuthorRelation(a, a, null)).toBe('same');
  });

  it('旧名单没有这一项、或格式不对：名单照样能用，作者一律不知道', () => {
    for (const owners of [undefined, null, [], 'x', { [a]: 3, bad: a, [b]: 'bad' }]) {
      const list = parse(owners);
      expect(list.owners).toEqual({});
      expect(customAppReviewStatus(a, list)).toBe('reviewed');
      expect(customAppAuthorRelation(a, b, list)).toBe('unknown');
    }
  });
});
