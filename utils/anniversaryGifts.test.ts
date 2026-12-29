import { describe, expect, it } from 'vitest';
import { ANNIVERSARY_FRAME_STYLE, avatarDecorationImageStyle } from './anniversaryGifts';

describe('一周年赠礼', () => {
  it('开口中心在所有头像尺寸上对齐，普通上传的挂件仍沿用旧默认值', () => {
    for (const size of [28, 36, 48, 86]) {
      const style = avatarDecorationImageStyle(ANNIVERSARY_FRAME_STYLE, size);
      const ratio = parseFloat(String(style.width)) / 1080;
      const centreX = size * ANNIVERSARY_FRAME_STYLE.avatarDecorationX / 100 + (514 - 540) * ratio;
      const centreY = size * ANNIVERSARY_FRAME_STYLE.avatarDecorationY / 100 + (705 - 720) * ratio;
      expect(Math.abs(centreX - size / 2)).toBeLessThan(.1);
      expect(Math.abs(centreY - size / 2)).toBeLessThan(.1);
    }
    expect(avatarDecorationImageStyle({}, 36)).toEqual({ left: '50%', top: '50%', width: '36px', height: 'auto', transform: 'translate(-50%, -50%) rotate(0deg)' });
  });
});
