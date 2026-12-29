import { describe, expect, it } from 'vitest';
import { cleanTextForTtsFish, fishS3DirectionsActive, stripFishMarkupForDisplay } from './fishAudioTts';
import { stripFishCuesForDisplay } from './voiceCues';

describe('鱼声 S3 表演指引', () => {
  const line = '你终于回来了，[teasing, a little smug] 我才没等你。<whisper>好吧，有一点。</whisper>';

  it('生效时自由描述和成对标签原样送进合成', () => {
    expect(cleanTextForTtsFish(line, true)).toBe(line);
  });

  it('不生效时照旧收敛成固定标签，成对标签只留文字', () => {
    expect(cleanTextForTtsFish(line)).toBe('你终于回来了，[excited] 我才没等你。好吧，有一点。');
  });

  it('只在开关开着且实际模型是 S3 时生效，角色单独用 S2 的不算', () => {
    const api = { fishAudioModel: 's3-pro', fishS3Directions: true } as any;
    expect(fishS3DirectionsActive(api)).toBe(true);
    expect(fishS3DirectionsActive({ ...api, fishS3Directions: false })).toBe(false);
    expect(fishS3DirectionsActive(api, { voiceProfile: { fishModel: 's2.1-pro' } } as any)).toBe(false);
    expect(fishS3DirectionsActive({} as any)).toBe(true); // 开关缺省开，缺省模型就是 s3-pro
  });

  it('显示时指示和成对标签都不漏给用户，普通气泡里的 [doge] 保留', () => {
    expect(stripFishMarkupForDisplay(line)).not.toMatch(/[[\]<>]/);
    expect(stripFishCuesForDisplay('[barely holding back tears] 没事。', { englishDirections: true })).toBe('没事。');
    expect(stripFishCuesForDisplay('哈哈[doge]')).toBe('哈哈[doge]');
  });
});
