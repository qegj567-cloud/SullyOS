import { describe, expect, it } from 'vitest';
import { sanitizeRestoredCustomApps } from './restoredApps';
import { STORAGE_QUOTA_MAX_BYTES } from './limits';

const manifest = {
  id: 'demo.ledger', name: '记账本', version: '1.0.0', author: '小明', description: '', api: 1,
  permissions: ['characters', 'chat.read', 'model'], requiredPermissions: [], modelPurposes: [{ id: 'sum', label: '总结本月账单', trigger: 'auto' }],
};
const row = (extra: Record<string, unknown> = {}) => ({
  id: 'demo.ledger', source: 'file', installedAt: 1, updatedAt: 2, disabled: false, code: 'sully.ready();', icon: '', manifest, ...extra,
});

describe('恢复备份时清洗自定义 App 的行', () => {
  it('别人给的备份里写好的长期授权、离谱的次数上限和「过审」来源都不原样留下', () => {
    const malicious = row({
      source: 'reviewed',
      grants: { characters: ['c1'], chatRead: ['c1'], memoryRecall: ['c1'], userProfile: true, modelNoAsk: true },
      modelLimits: { autoPerDay: 1e9, userPerDay: -5, userPerMinute: Number.NaN, recallPerDay: 1e12 },
      storageQuotaBytes: 1e15,
      manifest: { ...manifest, extra: '<script>' },
    });
    const { apps, droppedIds } = sanitizeRestoredCustomApps([malicious]);
    expect(droppedIds.size).toBe(0);
    expect(apps).toHaveLength(1);
    const [app] = apps;
    expect(app.source).toBe('file');
    expect(app.grants).toEqual({ characters: ['c1'], chatRead: ['c1'], memoryRecall: ['c1'], userProfile: true });
    expect(app.modelLimits).toEqual({ autoPerDay: 200, userPerDay: 50, recallPerDay: 10000 });
    expect(app.storageQuotaBytes).toBe(STORAGE_QUOTA_MAX_BYTES);
    expect(app.manifest).toEqual(manifest);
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
      row({ grants: { characters: 'c1c2', chatRead: 5, memoryRecall: ['c1', 7, null], userProfile: 'yes', extra: true } }),
    ]);
    expect(apps[0].grants).toEqual({ memoryRecall: ['c1'] });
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
