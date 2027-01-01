import { speechEmotionNames, speechToneHint, type SpeechTone } from './companion/doubaoProtocol';

const sounds = new Map<string, SpeechTone['emotion']>([
  ['笑声', 'laughter'], ['笑', 'laughter'], ['laughter', 'laughter'], ['laughs', 'laughter'], ['laughing', 'laughter'], ['chuckles', 'laughter'],
  ['叹气', 'sigh'], ['叹气声', 'sigh'], ['sigh', 'sigh'], ['sighs', 'sigh'], ['sighing', 'sigh'],
  ['哭声', 'crying'], ['crying', 'crying'], ['抽泣', 'sob'], ['sobbing', 'sob'],
  ['gasps', 'gasp'], ['gasp', 'gasp'], ['whispering', 'whisper'], ['耳语', 'whisper'],
]);
const emotions = new Map<string, SpeechTone['emotion']>([
  ['高兴', 'happy'], ['开心', 'happy'], ['happy', 'happy'], ['生气', 'angry'], ['愤怒', 'angry'], ['angry', 'angry'],
  ['难过', 'sad'], ['悲伤', 'sad'], ['sad', 'sad'], ['平静', 'neutral'], ['neutral', 'neutral'],
  ['惊讶', 'surprise'], ['surprise', 'surprise'], ['surprised', 'surprise'],
]);

// Fish embeds tags inline. Remove only recognised cues, keeping literal bracketed speech.
export function fishSpeech(text: string) {
  const tones: SpeechTone[] = [];
  let plain = '', pos = 0;
  for (const match of text.matchAll(/\[([^\[\]\n]{1,32})\]/g)) {
    const name = match[1].trim().toLowerCase(), cue = emotions.get(name) ?? sounds.get(name);
    if (!cue) continue;
    plain += text.slice(pos, match.index);
    const offset = plain.trim().length;
    tones.push({ emotion: cue, source: 'fish', start: offset, end: offset });
    pos = match.index! + match[0].length;
    if (/\s$/.test(plain)) while (/\s/.test(text[pos] ?? '')) pos++;
  }
  plain = (plain + text.slice(pos)).trim();
  for (let i = 0; i < tones.length; i++) {
    const t = tones[i];
    if (i + 1 < tones.length || t.start < plain.length) {
      while (t.start < plain.length && /\s/.test(plain[t.start])) t.start++;
    }
    t.end = tones[i + 1]?.start ?? plain.length;
    if (t.start === plain.length && Object.hasOwn(speechEmotionNames, t.emotion)) { t.start = 0; t.end = plain.length; }
  }
  return { text: plain, tones };
}

// Only structured audio_event entries are events. Spoken words in parentheses stay intact.
export function scribeSpeech(text: string, words: unknown) {
  const tones: SpeechTone[] = [];
  if (!Array.isArray(words) || !words.some(w => w?.type === 'audio_event')) return { text, tones };
  let plain = '', pos = 0;
  for (const word of words) {
    if (typeof word?.text !== 'string' || !word.text) continue;
    const at = text.indexOf(word.text, pos);
    if (at < 0) continue;
    plain += text.slice(pos, at);
    pos = at + word.text.length;
    if (word.type !== 'audio_event') { plain += word.text; continue; }
    if (/\s$/.test(plain)) while (/\s/.test(text[pos] ?? '')) pos++;
    const cue = sounds.get(word.text.replace(/[()[\]]/g, '').trim().toLowerCase());
    const offset = plain.trim().length;
    if (cue) tones.push({ emotion: cue, source: 'elevenlabs', start: offset, end: offset });
  }
  return { text: (plain + text.slice(pos)).trim(), tones };
}

// One page belongs to one user space. Only the current page's unanswered voice
// messages need hints. Do not put inferred emotions into history, exports or logs.
const pending = new Map<number, { charId: string; text: string; hint: string }>();
export function rememberVoiceCues(id: number, charId: string, text: string, tones?: SpeechTone[]) {
  const hint = speechToneHint(tones);
  if (!hint) return;
  pending.set(id, { charId, text, hint });
  if (pending.size > 48) pending.delete(pending.keys().next().value!);
}
export function voiceCueHint(id: number | undefined, charId: string, text: string) {
  const found = id == null ? undefined : pending.get(id);
  return found?.charId === charId && found.text === text ? found.hint : '';
}
