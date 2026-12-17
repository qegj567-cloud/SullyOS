import { beforeEach, describe, expect, it } from 'vitest';
import { canMigrateLocalKey } from '../independentUserRemap';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';
import {
  CUSTOM_APP_REVIEW_LIST_KEY,
  CUSTOM_APP_REVOKE_ACK_KEY,
  acknowledgeCustomAppRevoke,
  isCustomAppRevokeAcknowledged,
  readStoredCustomAppReviewList,
} from './reviewList';

const fp = 'c'.repeat(64);

beforeEach(() => { localStorage.clear(); });

describe('本机存的审核名单和确认过的撤销', () => {
  it('本机那份照样当不可信输入读：读不出、格式不对都当没有', () => {
    for (const junk of ['{', '"x"', JSON.stringify({ v: 1, reviewed: 'x', revoked: {} })]) {
      localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, junk);
      expect(readStoredCustomAppReviewList()).toBeNull();
    }
  });

  it('确认过的撤销按指纹记，不是指纹的不认', () => {
    expect(isCustomAppRevokeAcknowledged(fp)).toBe(false);
    acknowledgeCustomAppRevoke(fp);
    acknowledgeCustomAppRevoke(fp);
    expect(isCustomAppRevokeAcknowledged(fp)).toBe(true);
    expect(JSON.parse(localStorage.getItem(CUSTOM_APP_REVOKE_ACK_KEY)!)).toEqual([fp]);
    localStorage.setItem(CUSTOM_APP_REVOKE_ACK_KEY, JSON.stringify(['nope', 3, fp]));
    expect(isCustomAppRevokeAcknowledged('nope')).toBe(false);
    expect(isCustomAppRevokeAcknowledged(fp)).toBe(true);
  });

  it('两个键都是设备状态：各用户空间共用、不进备份、不随迁入独立用户', () => {
    // userSpaceBackup.ts 里写的是字面量，这里核对它和常量一致
    for (const key of [CUSTOM_APP_REVIEW_LIST_KEY, CUSTOM_APP_REVOKE_ACK_KEY]) {
      expect(isSharedSpaceKey(key)).toBe(true);
      expect(privateLocalExcluded(key)).toBe(true);
      expect(canMigrateLocalKey(key)).toBe(false);
    }
  });
});
