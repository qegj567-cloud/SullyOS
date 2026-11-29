import { describe, expect, it } from 'vitest';
import { IS_IOS_PACKAGE, packageHas } from './iosPackage';

describe('iosPackage', () => {
  it('网页版与安卓包保留全部功能', () => {
    expect(IS_IOS_PACKAGE).toBe(false);
    expect(packageHas('postOffice')).toBe(true);
    expect(packageHas('tipping')).toBe(true);
  });
});
