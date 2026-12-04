import { describe, it, expect } from 'vitest';
import { SILENT_AUDIO, shouldAutoGenerateVoice, shouldAutoPlayGeneratedVoice } from './voicePlayback';

// 关着「收到就自动播放」时不该偷偷合成：合出来也不响，白花一次 TTS 调用。
describe('shouldAutoGenerateVoice', () => {
  it('没开「收到就自动播放」→ 不自动合成，留空语音条等用户点', () => {
    expect(shouldAutoGenerateVoice({})).toBe(false);
    expect(shouldAutoGenerateVoice({ autoPlayEnabled: false })).toBe(false);
    expect(shouldAutoGenerateVoice({ autoPlayEnabled: undefined })).toBe(false);
  });

  it('开了「收到就自动播放」→ 收到消息就合成', () => {
    expect(shouldAutoGenerateVoice({ autoPlayEnabled: true })).toBe(true);
  });
});

// 语音条合成完的播放时机。以前是无条件播（收到 AI 语音就直接响），
// 用户「有时候不想听」没有出口 —— 这里把两条规则钉住：
// 自动来的默认不响、用户自己点的一定响。
describe('shouldAutoPlayGeneratedVoice', () => {
  it('AI 自动发来的语音：没开开关 → 不播', () => {
    expect(shouldAutoPlayGeneratedVoice({ autoTriggered: true })).toBe(false);
    expect(shouldAutoPlayGeneratedVoice({ autoTriggered: true, autoPlayEnabled: false })).toBe(false);
    expect(shouldAutoPlayGeneratedVoice({ autoTriggered: true, autoPlayEnabled: undefined })).toBe(false);
  });

  it('AI 自动发来的语音：开了「收到就自动播放」→ 播', () => {
    expect(shouldAutoPlayGeneratedVoice({ autoTriggered: true, autoPlayEnabled: true })).toBe(true);
  });

  it('用户主动点的（转换语音 / 点空语音条）：不管开关都播', () => {
    expect(shouldAutoPlayGeneratedVoice({ autoTriggered: false })).toBe(true);
    expect(shouldAutoPlayGeneratedVoice({ autoTriggered: false, autoPlayEnabled: false })).toBe(true);
    expect(shouldAutoPlayGeneratedVoice({ autoTriggered: false, autoPlayEnabled: true })).toBe(true);
  });
});

// iOS 解不开 8 位、只有 4 个采样的 WAV，play() 一直悬着，通话和语音条的播放解锁就卡住了。
describe('SILENT_AUDIO', () => {
  it('是 iOS 能解码的 16 位 PCM WAV，长度够 0.1 秒，内容全是静音', () => {
    const bytes = Buffer.from(SILENT_AUDIO.replace('data:audio/wav;base64,', ''), 'base64');
    expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
    expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8);
    expect(bytes.readUInt16LE(20)).toBe(1);
    expect(bytes.readUInt16LE(34)).toBe(16);
    const sampleRate = bytes.readUInt32LE(24);
    const dataBytes = bytes.readUInt32LE(40);
    expect(dataBytes).toBe(bytes.length - 44);
    expect(dataBytes / 2 / sampleRate).toBeGreaterThanOrEqual(0.1);
    expect(bytes.subarray(44).every(b => b === 0)).toBe(true);
  });
});
