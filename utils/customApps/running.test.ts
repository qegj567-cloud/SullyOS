import { beforeEach, describe, expect, it } from 'vitest';
import { CUSTOM_APP_RUNNING_KEY, clearCustomAppRunning, markCustomAppRunning, takeCustomAppRunning } from './running';
import { isSharedSpaceKey } from '../userSpaces';
import { privateLocalExcluded } from '../userSpaceBackup';
import { canMigrateLocalKey } from '../independentUserRemap';

beforeEach(() => localStorage.clear());

describe('自定义 App 的运行中标记', () => {
  it('写入后能读出，读一次就清掉', () => {
    markCustomAppRunning({ id: 'demo.app', name: '小明的计数器' });
    expect(takeCustomAppRunning()).toEqual({ id: 'demo.app', name: '小明的计数器' });
    expect(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)).toBeNull();
    expect(takeCustomAppRunning()).toBeNull();
  });

  it('正常退出清掉后，下次启动读不到', () => {
    markCustomAppRunning({ id: 'demo.app', name: '计数器' });
    clearCustomAppRunning();
    expect(takeCustomAppRunning()).toBeNull();
  });

  it('只记 id 和名字', () => {
    markCustomAppRunning({ id: 'demo.app', name: '计数器', code: 'x'.repeat(10) } as any);
    expect(JSON.parse(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)!)).toEqual({ id: 'demo.app', name: '计数器' });
  });

  it('内容是垃圾时当作没有，并且清掉', () => {
    for (const junk of ['not json', 'null', '42', '"demo"', '[]', '{"id":1,"name":"x"}', '{"id":"","name":"x"}', '{"id":"a"}']) {
      localStorage.setItem(CUSTOM_APP_RUNNING_KEY, junk);
      expect(takeCustomAppRunning()).toBeNull();
      expect(localStorage.getItem(CUSTOM_APP_RUNNING_KEY)).toBeNull();
    }
  });

  it('是设备状态：各用户空间共用、不进备份、不随迁入独立用户', () => {
    expect(isSharedSpaceKey(CUSTOM_APP_RUNNING_KEY)).toBe(true);
    expect(privateLocalExcluded(CUSTOM_APP_RUNNING_KEY)).toBe(true);
    expect(canMigrateLocalKey(CUSTOM_APP_RUNNING_KEY)).toBe(false);
  });
});
