import light from './companion-light.wav?url';
import sleeve from './companion-sleeve.wav?url';
import type { CompanionPorts } from '../../utils/companion/session';

export const samples = [
  { chinese: '我们拿到自然光下看看吧。', english: 'Let us look at it in daylight.', url: light },
  { chinese: '把袖口翻过来吧，我想看看合不合身。', english: 'Turn the cuff over. I want to see how it fits.', url: sleeve },
];

export const playFixtureSpeech: CompanionPorts<unknown>['play'] = async (text, signal, heard, started, speech) => {
  const clips = samples.filter(sample => text.includes(sample.english));
  if (!clips.length) { started('text'); heard(text); return; }
  let first = true;
  for (const clip of clips) {
    const offset = text.indexOf(clip.english);
    const blob = await (await fetch(clip.url, { signal })).blob();
    signal.throwIfAborted();
    const url = URL.createObjectURL(blob), audio = new Audio(url);
    try {
      await new Promise<void>((resolve, reject) => {
        const abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        audio.onplaying = () => {
          if (first) { started('audio'); first = false; }
          speech.record(blob); speech.position(offset); audio.onplaying = null;
          audio.ontimeupdate = () => {
            if (audio.duration > 0) speech.position(offset + Math.floor(audio.currentTime / audio.duration * (clip.english.length - 1)));
          };
        };
        audio.onended = () => { signal.removeEventListener('abort', abort); resolve(); };
        audio.onerror = () => { signal.removeEventListener('abort', abort); reject(new Error('示例语音读取失败')); };
        void audio.play().catch(error => { signal.removeEventListener('abort', abort); reject(error); });
      });
      heard(text.slice(0, offset + clip.english.length));
    } finally { audio.ontimeupdate = null; audio.pause(); audio.removeAttribute('src'); URL.revokeObjectURL(url); }
  }
};
