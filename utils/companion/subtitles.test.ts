import { expect, it } from 'vitest';
import { companionSubtitles, CompanionSubtitleClock } from './subtitles';

it('changes a bilingual caption at the start of the spoken sentence', () => {
  const pages = companionSubtitles('看那边。我们过去吧。', 'Look over there. Shall we go?');
  expect(pages).toEqual([
    { text: '看那边。', translation: 'Look over there.', start: 0 },
    { text: '我们过去吧。', translation: 'Shall we go?', start: 17 },
  ]);
  const clock = new CompanionSubtitleClock();
  expect(clock.page(2, pages)).toBe(-1);
  clock.update(2, 16); expect(clock.page(2, pages)).toBe(0);
  clock.update(2, 17); expect(clock.page(2, pages)).toBe(1);
  expect(clock.page(3, pages)).toBe(-1);
});

it('keeps all words when a translation splits a sentence or one language is much longer', () => {
  const text = '你把镜头放在这里一会儿，我想再看看窗边那块光。';
  const translation = 'Hold the camera there a little longer. I want another look at the light by the window.';
  const pages = companionSubtitles(text, translation);
  expect([...new Set(pages.map(p => p.text))].join('')).toBe(text);
  expect(pages[0].text).toBe('你把镜头放在这里一会儿，');
  expect(pages.map(p => p.translation).join(' ')).toBe(translation);
  expect(pages.map(p => p.start)).toEqual([...pages.map(p => p.start)].sort((a, b) => a - b));
  expect(companionSubtitles('路'.repeat(100)).map(p => p.text).join('')).toBe('路'.repeat(100));
  expect(companionSubtitles('OK', 'OK')).toEqual([{ text: 'OK', start: 0 }]);
});

it('keeps a two-sentence translation with its matching Chinese clause after an earlier sentence', () => {
  const pages = companionSubtitles('我们拿到自然光下看看吧。把袖口翻过来吧，我想看看合不合身。',
    'Let us look at it in daylight. Turn the cuff over. I want to see how it fits.');
  expect(pages.map(p => p.text)).toEqual(['我们拿到自然光下看看吧。', '把袖口翻过来吧，', '我想看看合不合身。']);
});
