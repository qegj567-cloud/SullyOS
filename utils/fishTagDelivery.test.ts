// 鱼声的语气标签要一路留到合成，见 docs/fish-audio-tts.md「标签怎么到合成」。
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { prepareCallEmotionTags } from './callReplyFormat';
import { resolveDateSpeechText } from './dateVoiceText';
import { cleanTextForTtsFish } from './fishAudioTts';
import { cleanTextForTtsProvider, stripTtsMarkupForDisplay } from './ttsRouter';

const read = (file: string) => readFileSync(path.resolve(__dirname, '..', file), 'utf8');

describe('鱼声标签送到合成', () => {
    it('角色单独用 S3 时，自由描述不按全局的 S2 收敛', () => {
        const api = { ttsProvider: 'fishaudio', fishAudioModel: 's2.1-pro' } as any;
        const line = '算了，[giving in, softer] 听你的。';
        expect(cleanTextForTtsProvider(line, api, { voiceProfile: { fishModel: 's3-pro' } } as any)).toBe(line);
        expect(cleanTextForTtsProvider(line, api)).not.toContain('giving in');
        for (const file of ['apps/Chat.tsx', 'components/date/DateSession.tsx', 'utils/customApps/hostData.ts']) {
            expect(read(file), file).not.toMatch(/cleanTextForTtsProvider\([^;\n]*apiConfig\)/);
        }
    });

    it('通话里句中的情绪标签：鱼声保留，MiniMax 删掉', () => {
        const line = '地铁挤得，[angry] 跟罐头似的。【sad】累死了。';
        expect(cleanTextForTtsFish(prepareCallEmotionTags(line, 'fishaudio'))).toBe('地铁挤得，[angry] 跟罐头似的。[sad]累死了。');
        expect(prepareCallEmotionTags(line, 'minimax')).not.toMatch(/angry|sad/);
        for (const ttsProvider of ['fishaudio', 'elevenlabs', 'minimax']) {
            expect(stripTtsMarkupForDisplay('[sad] 累[fearful]死了', { ttsProvider } as any), ttsProvider).toBe('累死了');
        }
        expect(read('apps/CallApp.tsx')).toContain('prepareCallEmotionTags(raw, getTtsProvider())');
    });

    it('见面台词引号里的标签保留，立绘标签和 [v:xxx] 不朗读', () => {
        expect(resolveDateSpeechText('[happy] "你来啦，[sighing] 等好久了。" [v:calm]', '', true)).toBe('你来啦，[sighing] 等好久了。');
        expect(read('components/date/DateSession.tsx')).toMatch(/preserveAudioTags = apiConfig\.ttsProvider === 'fishaudio'/);
    });
});
