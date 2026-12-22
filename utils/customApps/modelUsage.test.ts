import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canMigrateLocalKey } from '../independentUserRemap';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';
import { CUSTOM_APP_MODEL_USAGE_KEY, customAppModelUsage, getCustomAppModelUsage } from './modelUsage';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 3, 23, 0));
});
afterEach(() => { vi.useRealTimers(); });

describe('调模型的每日计数', () => {
  it('按 App、按触发方式分开记，重新读也还在', () => {
    const usage = customAppModelUsage('a.app');
    usage.add('auto');
    usage.add('auto');
    usage.add('user');
    customAppModelUsage('b.app').add('user');
    expect(customAppModelUsage('a.app').get()).toEqual({ auto: 2, user: 1 });
    expect(getCustomAppModelUsage('b.app')).toEqual({ auto: 0, user: 1 });
    expect(getCustomAppModelUsage('c.app')).toEqual({ auto: 0, user: 0 });
  });

  it('召回记忆另记一个数，没召回过就没有这一项', () => {
    const usage = customAppModelUsage('a.app');
    usage.add('recall');
    usage.add('recall');
    usage.add('auto');
    expect(customAppModelUsage('a.app').get()).toEqual({ auto: 1, user: 0, recall: 2 });
  });

  it('联网另记一个数', () => {
    customAppModelUsage('a.app').add('network');
    expect(customAppModelUsage('a.app').get()).toEqual({ auto: 0, user: 0, network: 1 });
  });

  it('自动写入另记一个数，和调模型的互不相干', () => {
    const usage = customAppModelUsage('a.app');
    usage.add('autoWrite');
    usage.add('auto');
    expect(customAppModelUsage('a.app').get()).toEqual({ auto: 1, user: 0, autoWrite: 1 });
  });

  it('识图和语音合成各记各的，不占对话的数，重新读也还在', () => {
    const usage = customAppModelUsage('a.app');
    usage.add('visionAuto');
    usage.add('visionUser');
    usage.add('speechUser');
    usage.add('speechUser');
    expect(getCustomAppModelUsage('a.app')).toEqual({ auto: 0, user: 0, visionAuto: 1, visionUser: 1, speechUser: 2 });
  });

  it('过了一天清零', () => {
    const usage = customAppModelUsage('a.app');
    usage.add('auto');
    vi.setSystemTime(new Date(2026, 11, 4, 0, 1));
    expect(usage.get()).toEqual({ auto: 0, user: 0 });
    usage.add('user');
    expect(usage.get()).toEqual({ auto: 0, user: 1 });
  });

  it('存的内容是垃圾时当作没调过，之后照常计数', () => {
    for (const junk of ['not json', 'null', '42', '[]', '{"day":1}', '{"day":"2026-12-3","apps":7}', '{"day":"2026-12-3","apps":{"a.app":{"auto":"9","user":-3}}}']) {
      localStorage.setItem(CUSTOM_APP_MODEL_USAGE_KEY, junk);
      expect(getCustomAppModelUsage('a.app')).toEqual({ auto: 0, user: 0 });
    }
    customAppModelUsage('a.app').add('auto');
    expect(getCustomAppModelUsage('a.app')).toEqual({ auto: 1, user: 0 });
  });

  it('标识和对象自带的属性同名也只是普通的键', () => {
    expect(getCustomAppModelUsage('constructor')).toEqual({ auto: 0, user: 0 });
    customAppModelUsage('constructor').add('auto');
    expect(getCustomAppModelUsage('constructor')).toEqual({ auto: 1, user: 0 });
    expect(getCustomAppModelUsage('toString')).toEqual({ auto: 0, user: 0 });
  });

  it('是设备状态：各用户空间共用、不进备份、不随迁入独立用户', () => {
    expect(isSharedSpaceKey(CUSTOM_APP_MODEL_USAGE_KEY)).toBe(true);
    expect(privateLocalExcluded(CUSTOM_APP_MODEL_USAGE_KEY)).toBe(true);
    expect(canMigrateLocalKey(CUSTOM_APP_MODEL_USAGE_KEY)).toBe(false);
  });
});
