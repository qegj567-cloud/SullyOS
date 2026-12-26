import { describe, expect, it, vi } from 'vitest';
import { mergeRestoredCustomAppIcon, remapMigratedCustomAppWrites, sanitizeRestoredCustomApps } from './restoredApps';
import type { InstalledCustomApp } from './types';
import { MODEL_KIND_LIMITS, STORAGE_QUOTA_MAX_BYTES, WRITE_AUTO_PER_DAY_STEPS } from './limits';

const manifest = {
  id: 'demo.ledger', name: '记账本', version: '1.0.0', author: '小明', description: '', api: 1,
  permissions: ['characters', 'chat.read', 'model'], requiredPermissions: [], modelPurposes: [{ id: 'sum', label: '总结本月账单', trigger: 'auto' }],
};
const row = (extra: Record<string, unknown> = {}) => ({
  id: 'demo.ledger', source: 'file', installedAt: 1, updatedAt: 2, disabled: false, code: 'sully.ready();', icon: '', manifest, ...extra,
});

describe('恢复备份时清洗自定义 App 的行', () => {
  it('没收入的写明原因；只有要求更新版本应用的那几个报给用户', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { outdatedNames } = sanitizeRestoredCustomApps([
        row({ id: 'new.api', manifest: { ...manifest, id: 'new.api', name: '邮件', api: 999 } }),
        row({ id: 'new.noname', manifest: { ...manifest, id: 'new.noname', name: 3, api: 999 } }),
        row({ id: 'broken', manifest: { ...manifest, id: 'broken', name: '坏包', api: 0 } }),
        row({ id: 'no.code', manifest: { ...manifest, id: 'no.code' }, code: 42 }),
        row(),
      ]);
      expect(outdatedNames).toEqual(['邮件', 'new.noname']);
      expect(warn.mock.calls.map(([text]) => text)).toEqual([
        '[customApps] 恢复备份时未收入应用 new.api：此 App 需要更高版本的应用才能安装。如已是最新版本，说明所需功能仍在 canary 测试中，正式版暂不支持',
        expect.stringMatching(/^\[customApps\] 恢复备份时未收入应用 new\.noname：.+/),
        '[customApps] 恢复备份时未收入应用 broken：接口版本（api）应为不小于 1 的整数',
        '[customApps] 恢复备份时未收入应用 no.code：代码或图标缺失',
      ]);
    } finally { warn.mockRestore(); }
  });

  it('别人给的备份里写好的长期授权、离谱的次数上限和「过审」来源都不原样留下', () => {
    const malicious = row({
      source: 'reviewed',
      grants: { characters: ['c1'], chatRead: ['c1'], memoryRecall: ['c1'], calendarRead: ['c1'], userProfile: true, modelNoAsk: true, writeNoAsk: ['say|c1'], mediaNoAsk: ['read|c1'] },
      modelLimits: {
        autoPerDay: 1e9, userPerDay: -5, userPerMinute: Number.NaN, recallPerDay: 1e12, autoWritePerDay: 1e9,
        visionAutoPerDay: 1e9, visionUserPerMinute: -1, speechAutoPerDay: 1e9, speechUserPerDay: 1, speechUserPerMinute: 'x',
      },
      storageQuotaBytes: 1e15,
      manifest: { ...manifest, extra: '<script>' },
    });
    const { apps, droppedIds } = sanitizeRestoredCustomApps([malicious]);
    expect(droppedIds.size).toBe(0);
    expect(apps).toHaveLength(1);
    const [app] = apps;
    expect(app.source).toBe('file');
    expect(app.grants).toEqual({ characters: ['c1'], chatRead: ['c1'], memoryRecall: ['c1'], calendarRead: ['c1'], userProfile: true });
    expect(app.modelLimits).toEqual({
      autoPerDay: 200, userPerDay: 50, recallPerDay: 10000, autoWritePerDay: WRITE_AUTO_PER_DAY_STEPS.at(-1),
      // 识图、语音合成各按自己的档位夹
      visionAutoPerDay: MODEL_KIND_LIMITS.vision.auto.steps.at(-1), visionUserPerMinute: MODEL_KIND_LIMITS.vision.userMinute.steps[0],
      speechAutoPerDay: MODEL_KIND_LIMITS.speech.auto.steps.at(-1), speechUserPerDay: MODEL_KIND_LIMITS.speech.userDaily.steps[0],
    });
    expect(app.storageQuotaBytes).toBe(STORAGE_QUOTA_MAX_BYTES);
    expect(app.manifest).toEqual(manifest);
  });

  it('更新后的留底不带回来：文件里写的证明不了用户在上一版给过', () => {
    const { apps } = sanitizeRestoredCustomApps([row({ grants: { characters: ['c1'] }, heldGrants: { grants: { characters: ['c2'], writeNoAsk: ['say|c2'] }, from: ['a'.repeat(64)] } })]);
    expect(apps[0].grants).toEqual({ characters: ['c1'] });
    expect(apps[0]).not.toHaveProperty('heldGrants');
  });

  it('自动写入的每日上限按应用管理的档位夹：档位内的值原样留下，负数夹到最低一档', () => {
    const [kept] = sanitizeRestoredCustomApps([row({ modelLimits: { autoWritePerDay: 50 } })]).apps;
    expect(kept.modelLimits).toEqual({ autoWritePerDay: 50 });
    const [low] = sanitizeRestoredCustomApps([row({ modelLimits: { autoWritePerDay: -3 } })]).apps;
    expect(low.modelLimits).toEqual({ autoWritePerDay: WRITE_AUTO_PER_DAY_STEPS[0] });
  });

  it('manifest 过不了安装时的校验、或和行的 id 对不上、或代码不是文字，整行不入库并记下 id', () => {
    const { apps, droppedIds } = sanitizeRestoredCustomApps([
      row({ id: 'bad.api', manifest: { ...manifest, id: 'bad.api', api: 999 } }),
      row({ id: 'other.id' }),
      row({ id: 'no.code', manifest: { ...manifest, id: 'no.code' }, code: 42 }),
      row(),
      null,
      'junk',
    ]);
    expect(apps.map((app) => app.id)).toEqual(['demo.ledger']);
    expect([...droppedIds].sort()).toEqual(['bad.api', 'no.code', 'other.id']);
  });

  it('授权记录里形状不对的项不留下：名单只收文字数组，认不出的字段去掉', () => {
    const { apps } = sanitizeRestoredCustomApps([
      row({ grants: { characters: 'c1c2', chatRead: 5, memoryRecall: ['c1', 7, null], calendarRead: 'c1', userProfile: 'yes', extra: true } }),
    ]);
    expect(apps[0].grants).toEqual({ memoryRecall: ['c1'] });
  });

  it('文件里写的指纹不采信：伪造的「过审」来源和指纹都不留下，等拉到名单再按重新算的指纹核对', () => {
    const forged = row({ source: 'reviewed', fingerprint: 'f'.repeat(64) });
    const [app] = sanitizeRestoredCustomApps([forged]).apps;
    expect(app.source).toBe('file');
    expect(app).not.toHaveProperty('fingerprint');
  });

  it('「供角色使用」的开关跟着按角色的授权保留，形状不对的去掉', () => {
    const grantsOf = (grants: unknown) => sanitizeRestoredCustomApps([row({ grants })]).apps[0].grants;
    expect(grantsOf({ characters: ['c1'], shortcutCharacters: ['c1', 7], shortcutGroups: ['g1'] })).toEqual({ characters: ['c1'], shortcutCharacters: ['c1'], shortcutGroups: ['g1'] });
    expect(grantsOf({ shortcutCharacters: 'c1', shortcutGroups: { g1: true } })).toEqual({});
  });

  it('同意过连接的主机不带回来：它只能在确认框里点', () => {
    const [app] = sanitizeRestoredCustomApps([row({ grants: { characters: ['c1'], networkHosts: ['api.example.com'] } })]).apps;
    expect(app.grants).toEqual({ characters: ['c1'] });
  });

  it('密钥只留 id 和主机都登记着的；空着的位置也留，等着填回本机的；没登记密钥的包不带这一份', () => {
    const net = {
      ...manifest, api: 3, permissions: ['network'], modelPurposes: [],
      requests: [{ id: 'now', label: '查', method: 'GET', url: 'https://api.example.com/?k={secret:key}' }], secrets: [{ id: 'key', label: 'Key', host: 'api.example.com' }],
    };
    const restore = (secretValues: unknown, source: unknown = net) => sanitizeRestoredCustomApps([row({ manifest: source, secretValues })]).apps[0].secretValues;
    expect(restore({ 'key|api.example.com': 'a', 'key|evil.example.com': 'b', extra: 'c' })).toEqual({ 'key|api.example.com': 'a' });
    expect(restore({ 'key|api.example.com': '' })).toEqual({ 'key|api.example.com': '' });
    expect(restore(undefined)).toEqual({});
    expect(restore({ 'key|api.example.com': 'a' }, manifest)).toBeUndefined();
  });

  it('类型不对的留底图标和开关不留下', () => {
    const { apps } = sanitizeRestoredCustomApps([row({ packageIcon: 7, disabled: 'no', fullscreen: 1 })]);
    expect(apps[0]).toEqual(row({ disabled: false }));
  });

  it('在档位范围内的上限、没有的授权和其余字段原样保留', () => {
    const fine = row({ modelLimits: { autoPerDay: 0, userPerDay: 300, userPerMinute: 20 }, fullscreen: true, storageQuotaBytes: 5 * 1024 * 1024, packageIcon: '' });
    const { apps } = sanitizeRestoredCustomApps([fine]);
    expect(apps[0]).toEqual(fine);
    const bare = row();
    expect(sanitizeRestoredCustomApps([bare]).apps[0]).toEqual(bare);
  });
});

describe('迁入为独立用户时改写入记录里的编号', () => {
  // 模拟迁入时的引用改写：只有角色和记忆宫殿节点换新编号
  const reference = (id: string) => ({ c1: 'c1-new', node: 'node-new' } as Record<string, string>)[id] ?? id;
  const record = (effects: unknown, extra: Record<string, unknown> = {}) => ({
    id: 'w1', appId: 'demo.ledger', target: 'memory.daily', content: '正文', characterId: 'c1', effects, ...extra,
  });

  it('角色编号和每种 effect 里的编号跟着换；私聊消息的数字编号不动', () => {
    const effects = [
      { kind: 'message', id: '12' },
      { kind: 'memory', id: JSON.stringify(['c1', 'node']) },
      { kind: 'memory_node', id: 'node' },
      { kind: 'worldbook', id: 'node' },
      { kind: 'bank_transaction', id: 'tx-1' },
      { kind: 'life_record', id: 'life-1' },
      { kind: 'anniversary', id: 'anni-1' },
      { kind: 'friend_post', id: 'post-1' },
      { kind: 'friend_comment', id: JSON.stringify(['post-1', 'c1']) },
    ];
    const [migrated] = remapMigratedCustomAppWrites([record(effects)], reference);
    expect(migrated).toEqual(record([
      { kind: 'message', id: '12' },
      { kind: 'memory', id: JSON.stringify(['c1-new', 'node-new']) },
      { kind: 'memory_node', id: 'node-new' },
      { kind: 'worldbook', id: 'node-new' },
      { kind: 'bank_transaction', id: 'tx-1' },
      { kind: 'life_record', id: 'life-1' },
      { kind: 'anniversary', id: 'anni-1' },
      { kind: 'friend_post', id: 'post-1' },
      { kind: 'friend_comment', id: JSON.stringify(['post-1', 'c1-new']) },
    ], { characterId: 'c1-new' }));
  });

  it('有一条换不了（不认识的 kind、编号形状不对）：整笔记成不能撤销，effects 原样留着', () => {
    for (const bad of [{ kind: 'palace_node', id: 'x' }, { kind: 'memory', id: 'not-json' }, { kind: 'memory', id: '["c1"]' }, { kind: 'toString', id: 'x' }, null]) {
      const effects = [{ kind: 'message', id: '1' }, bad];
      const [migrated] = remapMigratedCustomAppWrites([record(effects)], reference);
      expect(migrated, JSON.stringify(bad)).toEqual(record(effects, { characterId: 'c1-new', cannotUndo: true }));
    }
  });

  it('没有角色、没有 effects 的行和认不出的行不加东西', () => {
    const plain = { id: 'w2', target: 'bank.transaction', effects: [] };
    expect(remapMigratedCustomAppWrites([plain, 'junk', { id: 'w3' }], reference)).toEqual([plain, 'junk', { id: 'w3' }]);
  });
});

describe('媒体包补图标', () => {
  const installed = (extra: Partial<InstalledCustomApp> = {}): InstalledCustomApp => ({
    ...(row() as unknown as InstalledCustomApp), icon: 'data:image/png;base64,OLD', source: 'reviewed', fingerprint: 'a'.repeat(64),
    grants: { characters: ['c1'], writeNoAsk: ['say|c1'] }, ...extra,
  });

  it('补的是同一张包图标：来源、指纹和不再询问都不动', () => {
    expect(mergeRestoredCustomAppIcon(installed(), { icon: 'data:image/png;base64,OLD' })).toEqual(installed());
    // 用户换过图标的不动
    const customized = installed({ icon: 'data:image/png;base64,MINE', packageIcon: 'data:image/png;base64,PKG' });
    expect(mergeRestoredCustomAppIcon(customized, { icon: 'data:image/png;base64,OTHER', packageIcon: 'data:image/png;base64,PKG' }))
      .toEqual(customized);
    // 文字备份恢复后又换过图标：只补包里原图标的留底
    expect(mergeRestoredCustomAppIcon({ ...customized, packageIcon: '' }, { icon: 'data:image/png;base64,OTHER', packageIcon: 'data:image/png;base64,PKG' }))
      .toMatchObject({ icon: customized.icon, packageIcon: 'data:image/png;base64,PKG', source: 'file' });
  });

  it('包里的图标变了：指纹作废、记回未审、写入的不再询问和识图语音的不再提醒作废', () => {
    const merged = mergeRestoredCustomAppIcon(installed({ icon: '', grants: { characters: ['c1'], writeNoAsk: ['say|c1'], mediaNoAsk: ['look'], networkHosts: ['api.example.com'] } }), { icon: 'data:image/png;base64,NEW' });
    expect(merged).toMatchObject({ icon: 'data:image/png;base64,NEW', source: 'file', grants: { characters: ['c1'] } });
    expect(merged).not.toHaveProperty('fingerprint');
    expect(merged.grants).not.toHaveProperty('writeNoAsk');
    expect(merged.grants).not.toHaveProperty('mediaNoAsk');
    expect(merged.grants).not.toHaveProperty('networkHosts');
  });

  it('包里的图标变了：留底里只给过审 App 的几项同样作废，其余留着', () => {
    const merged = mergeRestoredCustomAppIcon(installed({ icon: '', heldGrants: { grants: { characters: ['c2'], writeNoAsk: ['say|c2'] }, from: ['a'.repeat(64)] } }), { icon: 'data:image/png;base64,NEW' });
    expect(merged.heldGrants).toEqual({ grants: { characters: ['c2'] }, from: ['a'.repeat(64)] });
  });
});
