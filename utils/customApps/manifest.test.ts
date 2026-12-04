import { describe, expect, it } from 'vitest';
import { CUSTOM_APP_API_VERSION } from './limits';
import { validateManifest } from './manifest';

const validRaw = () => ({
  id: 'com.example.diary',
  name: '小明的日记',
  version: '1.0.0',
  author: '小明',
  description: '记点小事',
  api: 1,
  permissions: ['characters', 'model'],
  requiredPermissions: ['characters'],
  modelPurposes: [{ id: 'summarize', label: '总结今天的日记', trigger: 'user' }],
});

const errorOf = (raw: unknown) => {
  const result = validateManifest(raw);
  if (result.ok) throw new Error('应当判为不合规');
  return result.error;
};

describe('validateManifest', () => {
  it('合规的 manifest 原样通过，未知字段被丢掉', () => {
    const result = validateManifest({ ...validRaw(), homepage: 'https://example.com', modelPurposes: [{ ...validRaw().modelPurposes[0], extra: 1 }] });
    expect(result).toEqual({ ok: true, manifest: validRaw() });
  });

  it('可缺省的字段补上默认值，文字先 trim，权限去重', () => {
    const { description, permissions, requiredPermissions, modelPurposes, ...rest } = validRaw();
    const result = validateManifest({ ...rest, name: '  小明的日记 ', permissions: ['characters', 'characters'] });
    expect(result).toEqual({ ok: true, manifest: { ...rest, description: '', permissions: ['characters'], requiredPermissions: [], modelPurposes: [] } });
  });

  it('不是对象', () => {
    expect(errorOf(null)).toContain('对象');
    expect(errorOf([])).toContain('对象');
  });

  it.each(['ab', 'Com.example', '-abc', 'a_b_c', 'a'.repeat(65), 42])('id 不合规：%s', id => {
    expect(errorOf({ ...validRaw(), id })).toContain('包的标识');
  });

  it('名字带换行或控制字符', () => {
    expect(errorOf({ ...validRaw(), name: '小明\n安装成功' })).toContain('换行');
    expect(errorOf({ ...validRaw(), author: '小明\u0007' })).toContain('换行');
    // 从右到左覆盖符，能把后面的文字倒过来显示。
    expect(errorOf({ ...validRaw(), version: `1.0${String.fromCharCode(0x202e)}` })).toContain('换行');
  });

  it('简介可以换行', () => {
    expect(validateManifest({ ...validRaw(), description: '第一行\n第二行' }).ok).toBe(true);
  });

  it('文字长度超限或为空', () => {
    expect(errorOf({ ...validRaw(), name: '字'.repeat(31) })).toContain('名字');
    expect(errorOf({ ...validRaw(), name: '   ' })).toContain('名字');
    expect(errorOf({ ...validRaw(), version: '1'.repeat(21) })).toContain('版本');
    expect(errorOf({ ...validRaw(), author: undefined })).toContain('作者');
    expect(errorOf({ ...validRaw(), description: '字'.repeat(301) })).toContain('简介');
    // 按字符数算：30 个表情不超限。
    expect(validateManifest({ ...validRaw(), name: '😀'.repeat(30) }).ok).toBe(true);
  });

  it('api 过高', () => {
    expect(errorOf({ ...validRaw(), api: CUSTOM_APP_API_VERSION + 1 })).toBe('这个 App 需要更新版本的应用才能安装');
  });

  it.each([0, 1.5, '1', undefined])('api 不是正整数：%s', api => {
    expect(errorOf({ ...validRaw(), api })).toContain('接口版本');
  });

  it('不认识的权限直接判不合规', () => {
    expect(errorOf({ ...validRaw(), permissions: ['characters', 'network'] })).toContain('"network"');
    expect(errorOf({ ...validRaw(), permissions: 'characters' })).toContain('列表');
  });

  it('必需的权限：只能从申请过的读取类里挑，调模型不能标，按角色的两项要配着挑角色', () => {
    const raw = { ...validRaw(), permissions: ['characters', 'user.profile', 'chat.read', 'memory.recall', 'model'] };
    const ok = validateManifest({ ...raw, requiredPermissions: ['user.profile', 'chat.read', 'chat.read'] });
    expect(ok.ok && ok.manifest.requiredPermissions).toEqual(['user.profile', 'chat.read']);
    expect(errorOf({ ...raw, requiredPermissions: 'characters' })).toContain('列表');
    expect(errorOf({ ...raw, requiredPermissions: ['model'] })).toContain('不能标成必需');
    expect(errorOf({ ...raw, requiredPermissions: ['network'] })).toContain('"network"');
    expect(errorOf({ ...raw, permissions: ['user.profile', 'model'], requiredPermissions: ['characters'] })).toContain('先写进 permissions');
    expect(errorOf({ ...raw, permissions: ['chat.read', 'model'], requiredPermissions: ['chat.read'] })).toContain('挑角色');
  });

  it('申请了 model 却没登记用途', () => {
    expect(errorOf({ ...validRaw(), modelPurposes: [] })).toContain('至少一条用途');
  });

  it('登记了用途却没申请 model', () => {
    expect(errorOf({ ...validRaw(), permissions: ['characters'] })).toContain('没有申请');
  });

  it('用途 id 重复', () => {
    const purpose = validRaw().modelPurposes[0];
    expect(errorOf({ ...validRaw(), modelPurposes: [purpose, { ...purpose, label: '另一件事' }] })).toContain('重复');
  });

  it('用途 id、label、trigger 不合规', () => {
    const purpose = validRaw().modelPurposes[0];
    expect(errorOf({ ...validRaw(), modelPurposes: [{ ...purpose, id: 'Summarize' }] })).toContain('id');
    expect(errorOf({ ...validRaw(), modelPurposes: [{ ...purpose, label: '同意\n就能领奖励' }] })).toContain('换行');
    expect(errorOf({ ...validRaw(), modelPurposes: [{ ...purpose, label: '' }] })).toContain('label');
    expect(errorOf({ ...validRaw(), modelPurposes: [{ ...purpose, trigger: 'always' }] })).toContain('trigger');
    expect(errorOf({ ...validRaw(), modelPurposes: ['summarize'] })).toContain('形式');
  });

  it('用途最多 10 条', () => {
    const purposes = Array.from({ length: 11 }, (_, i) => ({ id: `p${i}`, label: `用途${i}`, trigger: 'auto' }));
    expect(errorOf({ ...validRaw(), modelPurposes: purposes })).toContain('最多登记 10 条');
    expect(validateManifest({ ...validRaw(), modelPurposes: purposes.slice(0, 10) }).ok).toBe(true);
  });
});
