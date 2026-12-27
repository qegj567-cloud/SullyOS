// 语音表演标记的词表和显示清洗。零依赖：前端气泡和 amsg Worker 的分段共用这一份，
// 两边对「这一行显示出来还有没有字」的判断才会一致。

/** MiniMax 官方动作词，写成 (sighs) 这种圆括号形态。 */
export const VALID_INTERJECTION_TAGS = new Set([
  'chuckle', 'laughs', 'sighs', 'coughs', 'clear-throat', 'groans',
  'breath', 'pant', 'inhale', 'exhale', 'gasps', 'sniffs', 'snorts',
  'lip-smacking', 'humming', 'hissing', 'emm',
]);

// S3 / Drama 3 的成对标签，只改包住的几个字。S2 不认会念出来，所以非 S3 模式合成前删掉标签、留下文字。
export const FISH_SCOPED_TAG_RE = /<\/?(?:whisper|emphasis|soft|fast|slow|stress|forceful)>/gi;

// ⚠️ Fish 实际可靠生效的标签就这一小撮（来自 app UI 调色板）。其它自然语言标签
// （[smug]/[teasing]/[curious]… 这种）S2.1 大多弱响应甚至忽略 → 听起来像没打标签、平。
// 所以一律把 cue 归一到这个支持集，映射不到的丢弃。
export const FISH_SUPPORTED_CUES = new Set([
  // 情感语调
  'angry', 'sad', 'embarrassed', 'emphasis', 'whispering', 'soft', 'breathy', 'excited',
  // 音效
  'laughing', 'chuckling', 'moaning', 'clear throat', 'sobbing', 'crying loudly',
  'sighing', 'panting', 'groaning', 'crowd laughing', 'background laughter', 'audience laughing',
  // 停顿
  'pause', 'long pause',
]);

// 把模型可能写出的各种 cue（同义词 / MiniMax 习惯 / 自造词 / 圆括号声音标签）映射到支持集。
export const FISH_CUE_SYNONYMS: Record<string, string> = {
  // 停顿（含 MiniMax/旧版写法）
  'break': 'pause', 'short pause': 'pause',
  'long-break': 'long pause', 'longbreak': 'long pause', 'long break': 'long pause',
  // 正面情绪 → 官方正面只有 excited
  happy: 'excited', joyful: 'excited', delighted: 'excited', cheerful: 'excited', glad: 'excited',
  smug: 'excited', proud: 'excited', gleeful: 'excited', playful: 'excited', teasing: 'excited',
  confident: 'excited', surprised: 'excited', amazed: 'excited', curious: 'excited', hopeful: 'excited',
  enthusiastic: 'excited', eager: 'excited',
  // 生气/烦躁
  annoyed: 'angry', irritated: 'angry', frustrated: 'angry', mad: 'angry', furious: 'angry', grumpy: 'angry',
  // 难过/失落/撒娇示弱
  unhappy: 'sad', disappointed: 'sad', hurt: 'sad', depressed: 'sad', pleading: 'sad', sulking: 'sad', lonely: 'sad', regretful: 'sad',
  // 害羞/尴尬
  shy: 'embarrassed', bashful: 'embarrassed', awkward: 'embarrassed', flustered: 'embarrassed',
  // 轻柔/温柔/疲惫/平静 → soft
  'soft tone': 'soft', gentle: 'soft', tender: 'soft', warm: 'soft', calm: 'soft', soothing: 'soft',
  tired: 'soft', sleepy: 'soft', relaxed: 'soft', sincere: 'soft',
  // 气声/紧张/害怕 → breathy
  nervous: 'breathy', anxious: 'breathy', scared: 'breathy', fearful: 'breathy', worried: 'breathy', timid: 'breathy',
  // 悄悄话
  whisper: 'whispering', hushed: 'whispering', murmuring: 'whispering',
  // 强调
  emphatic: 'emphasis', stressing: 'emphasis',
  // 音效
  laugh: 'laughing', laughs: 'laughing',
  giggle: 'chuckling', giggling: 'chuckling', giggles: 'chuckling', chuckle: 'chuckling', chuckles: 'chuckling',
  sigh: 'sighing', sighs: 'sighing',
  sob: 'sobbing', sobs: 'sobbing', crying: 'crying loudly', cry: 'crying loudly',
  groan: 'groaning', groans: 'groaning',
  pant: 'panting', pants: 'panting', gasp: 'panting', gasps: 'panting', gasping: 'panting', 'out of breath': 'panting',
  moan: 'moaning', moans: 'moaning',
  'clears throat': 'clear throat', ahem: 'clear throat', cough: 'clear throat', coughs: 'clear throat',
};

/** 声音动作和停顿。普通正文的圆括号里只删这一类：(tired)、(mad) 更可能是括注，不能当标记删掉。 */
const SOUND_CUES = new Set([
  'whispering', 'laughing', 'chuckling', 'moaning', 'clear throat', 'sobbing', 'crying loudly',
  'sighing', 'panting', 'groaning', 'crowd laughing', 'background laughter', 'audience laughing',
  'pause', 'long pause',
]);

/** 只修饰语气、本身不算标记的词。 */
const CUE_MODIFIERS = new Set([
  'a', 'and', 'then', 'very', 'so', 'little', 'bit', 'slightly', 'small', 'light', 'lightly', 'faint', 'faintly',
  'quiet', 'quietly', 'gently', 'deep', 'deeply', 'heavy', 'heavily', 'long',
]);

const SPEECH_WORDS = new Set(['i', 'im', 'you', 'we', 'it', 'me', 'my', 'your', 'our', 'the', 'to', 'not', 'no', 'dont', 'for', 'just', 'is', 'was']);

/** 能带着别的词一起出现的声音动作。break、pants、cry 这类常见的普通词不收。 */
const isActionWord = (word: string): boolean =>
  /^(?:sigh|laugh|chuckl|giggl|gasp|groan|moan|sob|cough|exhal|inhal|sniff|snort|whisper|paus)(?:e|s|es|ed|ing)?$/.test(word);

const lookupCue = (key: string): string => (FISH_SUPPORTED_CUES.has(key) ? key : FISH_CUE_SYNONYMS[key] || '');

const lookupCueWord = (word: string): string => {
  const direct = lookupCue(word);
  if (direct) return direct;
  for (const suffix of ['s', 'd', 'es', 'ed', 'ly', 'ing']) {
    if (!word.endsWith(suffix)) continue;
    const canon = lookupCue(word.slice(0, -suffix.length));
    if (canon) return canon;
  }
  return '';
};

/**
 * 括号里的内容整段都是语气描述才算标记（softly laughs、very excited）。
 * 按整词比：按「包含」比会把 Microsoft 当成 soft、把正文删掉。
 */
export const isVoiceCuePhrase = (inner: string, soundsOnly = false): boolean => {
  const key = inner.trim().toLowerCase().replace(/\s+/g, ' ');
  const counts = (canon: string) => !!canon && (!soundsOnly || SOUND_CUES.has(canon));
  if (counts(lookupCue(key))) return true;
  const words = key.split(/[\s,-]+/).filter(Boolean);
  const canons = words.map(lookupCueWord);
  if (words.every((word, i) => !!canons[i] || CUE_MODIFIERS.has(word)) && canons.some(counts)) return true;
  // 动作描述带别的词（sighs in relief、bitter laugh）：小写英文短语，开头两词或结尾是声音动作。
  // 有人称、否定或 to 的是在说话（don't make me laugh），保留。
  return /^[a-z][a-z0-9 ,-]*$/.test(inner.trim()) && words.length <= 5
    && !words.some(word => SPEECH_WORDS.has(word))
    && [words[0], words[1], words[words.length - 1]].some(word => !!word && isActionWord(word));
};

/**
 * 显示清洗：只删认得出的语气标记，普通括注（[重要]、(顺便)、(Microsoft Office)）和 [doge] 这类表情代码保留，
 * 因此可用于任意显示文本，不挑服务商。
 * englishDirections 只给口播文字用：小写英文开头的方括号短语都是表演指示（S3 的自由描述、ElevenLabs 的音频标签），
 * 圆括号里的情绪词也算标记。
 */
export const stripFishCuesForDisplay = (text?: string | null, opts?: { englishDirections?: boolean }): string => {
  if (!text) return '';
  return text
    .replace(FISH_SCOPED_TAG_RE, '')
    .replace(/\[([^\[\]]{1,80})\]/g, (m, inner: string) =>
      (isVoiceCuePhrase(inner) || (opts?.englishDirections && /^[a-z][a-zA-Z ,.'’-]*$/.test(inner.trim())) ? '' : m))
    .replace(/\(([^)]{1,40})\)/g, (m, inner: string) => (isVoiceCuePhrase(inner, !opts?.englishDirections) ? '' : m))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([，。！？、；：,.!?…])/g, '$1')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .trim();
};
