import React from 'react';
import { createRoot } from 'react-dom/client';
import chibi from '../../assets/sar/aiven-chibi.png';
import { samples, playFixtureSpeech } from './companionAudio';
import { CompanionPreview } from './CompanionPreview';

// Uses local speech samples and no provider credentials. An explicit favorite uses the local library;
// real shared context/range/API route are covered by requests.test.ts.
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
  const abort = () => { clearTimeout(timer); reject(new DOMException('已取消', 'AbortError')); };
  signal.addEventListener('abort', abort, { once: true });
});
const answer = (index: number, language?: string) => {
  const sample = samples[index];
  return language === 'en' ? sample.chinese + '\n<语音>' + sample.english + '</语音>' : sample.chinese;
};
createRoot(document.getElementById('root')!).render(<CompanionPreview introKey="sully_companion_fixture_intro_v1"
  initialView={new URLSearchParams(location.search).get('view') === 'tools' ? 'tools' : undefined}
  characters={[{ id: 'fixture', name: '林间', avatar: '/sar-portraits/Aiven/normal.webp', callVoiceLang: 'en', companionAvatar: { source: 'date' }, sprites: { normal: '/sar-portraits/Aiven/normal.webp', happy: '/sar-portraits/Aiven/happy.webp', chibi }, systemPrompt: '说话温柔但有自己的判断，称呼对方小雨。', contextLimit: 50 },
    { id: 'second', name: '晴川', avatar: '/sar-portraits/Caian/normal.webp', companionAvatar: { source: 'date' }, sprites: { normal: '/sar-portraits/Caian/normal.webp' }, contextRangeMode: 'adaptive', autoArchiveEnabled: true }] as any}
  user={{ name: '小雨' } as any} api={{} as any} close={() => { window.location.assign('/'); }}
  playSample={playFixtureSpeech}
  requestFactory={({ debug }) => ({
    quick: async (_history, signal, language) => { const trace = debug?.get(signal); trace?.begin('quick_request'); await wait(900, signal); trace?.end('quick_request'); return answer(0, language); },
    prepare: async (_, quick, signal) => { const trace = debug?.get(signal); trace?.begin('full_prepare'); trace?.begin('memory'); await wait(650, signal); trace?.end('memory'); await quick; trace?.end('full_prepare'); return {} as any; },
    full: async (_, signal, _quickEnabled, language) => { const trace = debug?.get(signal); trace?.begin('full_request'); await wait(1400, signal); trace?.end('full_request'); return answer(1, language); },
  })}
/>);
