import React from 'react';
import { createRoot } from 'react-dom/client';
import { CompanionPreview } from './CompanionPreview';
import type { observeCompanionVideo } from '../../utils/companion/vision';
import type { CompanionLine } from '../../utils/companion/session';
import { samples as audioClips, playFixtureSpeech } from './companionAudio';
import { createBuiltinSullyLive2DConfig } from '../../utils/builtinSullyLive2D';
import roomUrl from '../../assets/sar-club-room.png';
import chibi from '../../assets/sar/aiven-chibi.png';

// Explicit fixture: generated moving frames + real MediaRecorder, simulated analysis, no camera/API/storage.
const sample = new URLSearchParams(location.search).get('sample');
const samples = { original: '长台词', bilingual: '双语台词', paused: '理解暂停' } as const;
const sampleView = sample !== null && Object.hasOwn(samples, sample);
const sampleIntro = 'fixture.companion.caption-intro';
if (sampleView) localStorage.setItem(sampleIntro, 'seen');
let brokenEncoders = sample === 'paused' ? 2 : 0, failedRequests = 0, analyzed = 0;
const NativeRecorder = window.MediaRecorder;
window.MediaRecorder = class extends NativeRecorder {
  constructor(stream: MediaStream, options?: MediaRecorderOptions) {
    if (brokenEncoders > 0) { brokenEncoders--; throw new Error('模拟编码器不可用'); }
    super(stream, options);
    this.addEventListener('start', () => { document.querySelector('#codec-proof')!.textContent = '录制格式：' + this.mimeType; });
  }
};
const busyCamera = new URLSearchParams(location.search).get('case') === 'busy';
const scenePreview = sampleView || new URLSearchParams(location.search).get('view') === 'scene';
if (busyCamera) {
  navigator.mediaDevices.enumerateDevices = async () => [
    { kind: 'videoinput', deviceId: 'fixture-vts', groupId: '', label: 'VTubeStudioCam', toJSON() { return {}; } },
  ];
}
navigator.mediaDevices.getUserMedia = async constraints => {
  if (busyCamera && !(typeof constraints?.video === 'object' && typeof constraints.video.deviceId === 'object'
    && 'exact' in constraints.video.deviceId && constraints.video.deviceId.exact === 'fixture-vts')) {
    throw new DOMException('Device in use', 'NotReadableError');
  }
  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
  const room = scenePreview ? new Image() : undefined;
  if (room) {
    room.src = roomUrl;
    await room.decode();
    canvas.width = 480;
    const stage = sampleView ? document.querySelector<HTMLElement>('.companion-stage') : null;
    canvas.height = stage?.clientWidth ? Math.round(canvas.width * stage.clientHeight / stage.clientWidth) : 720;
  }
  const ctx = canvas.getContext('2d')!, origin = performance.now(); let frame = 0;
  const paint = () => {
    if (room) {
      const scale = Math.max(canvas.width / room.naturalWidth, canvas.height / room.naturalHeight);
      const width = room.naturalWidth * scale, height = room.naturalHeight * scale;
      const pan = 0.5 + 0.18 * Math.sin((performance.now() - origin) / 6000);
      ctx.drawImage(room, (canvas.width - width) * pan, (canvas.height - height) / 2, width, height);
      return;
    }
    ctx.fillStyle = '#d6e8db'; ctx.fillRect(0, 0, 640, 360);
    ctx.strokeStyle = '#286d55'; ctx.lineWidth = 8; ctx.strokeRect(5, 5, 630, 350);
    ctx.fillStyle = '#172b25'; ctx.font = '20px sans-serif';
    ctx.fillText('左上', 18, 32); ctx.fillText('右上', 575, 32); ctx.fillText('左下', 18, 338); ctx.fillText('右下', 575, 338);
    ctx.font = '26px sans-serif'; ctx.fillText('实时画面 · ' + ((performance.now() - origin) / 1000).toFixed(1) + ' 秒', 150, 90);
    ctx.fillStyle = '#d58042'; ctx.beginPath(); ctx.arc(70 + (frame++ * 4) % 500, 200, 35, 0, Math.PI * 2); ctx.fill();
  };
  paint(); const stream = canvas.captureStream(12);
  const timer = setInterval(() => { if (stream.getVideoTracks()[0].readyState === 'ended') clearInterval(timer); else paint(); }, 80);
  return stream;
};
const observer: typeof observeCompanionVideo = async (clip, _api, _id, _name, signal) => {
  if (!('blob' in clip)) throw new Error('浏览器样片应直接录制为 MP4');
  const video = document.createElement('video'), url = URL.createObjectURL(clip.blob);
  video.muted = true; video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('样片解码超时')), 5000);
      video.onloadeddata = () => { clearTimeout(timer); resolve(); };
      video.onerror = () => { clearTimeout(timer); reject(new Error('MP4 无法解码')); };
    });
    document.querySelector('#clip-proof')!.textContent = `已验证完整 MP4：${video.videoWidth} × ${video.videoHeight}，${clip.blob.size} 字节；分析次数 ${++analyzed}`;
  } finally { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, 10_000);
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
  });
  signal.throwIfAborted();
  if (failedRequests > 0) { failedRequests--; throw new Error('模拟视频 API 失败'); }
  return { text: scenePreview ? '模拟分析：镜头扫过活动室里的沙发。' : '模拟分析：橙色圆形从左向右移动。', from: clip.from, to: clip.to };
};
const longLine = '你把镜头放在这里一会儿，我想再看看窗边那块光。刚才只看到一点金色，还以为是谁把灯打开了，原来是太阳落到沙发扶手上了。要是我们挑这里坐，你肯定会先把包往里挪一点，给旁边的人腾个位置。今天咱们就不赶路了吧？等这块光慢慢走到靠垫上，再决定下一站去哪儿。';
const englishLine = 'Hold the camera there a little longer. I want another look at the light by the window. I thought someone had switched on a lamp, but it is the sun on the arm of the sofa. If we sat here, I bet you would move your bag over to make room. Shall we take our time today? We can decide where to go when the light reaches the cushion.';
const sampleLines: CompanionLine[] = [
  { id: 1, role: 'user', text: '这里适合坐一会儿吗？', heard: '这里适合坐一会儿吗？', at: 1, status: 'done' },
  { id: 2, role: 'assistant', phase: 'full', text: longLine, heard: longLine, at: 2, status: 'done',
    ...(sample === 'bilingual' ? { translation: englishLine, language: 'en' } : {}) },
];
function SampleBar() {
  // The camera on this page is always the synthetic canvas stream above.
  React.useEffect(() => { document.querySelector<HTMLButtonElement>('button[aria-label="开启镜头"]')?.click(); }, []);
  return <nav className="fixture-samples" aria-label="排版预览">{Object.entries(samples).map(([id, name]) =>
    <a key={id} aria-current={id === sample ? 'page' : undefined} href={location.pathname + '?sample=' + id}>{name}</a>)}</nav>;
}
createRoot(document.getElementById('root')!).render(<>
  {sampleView && <SampleBar/>}
  <div className="fixture-controls" hidden={scenePreview}>合成镜头 · 真实 MP4 录制 · 模拟分析（不调用 API）<br/>
    {busyCamera && <span>点自己的镜头，体验从占用提示切换到模拟 VTubeStudioCam。</span>}
    <button onClick={() => { brokenEncoders = 2; }}>模拟录制失败</button>
    <button onClick={() => { failedRequests = 2; }}>模拟 API 连续失败</button>
    <span id="clip-proof">等待开始录制</span>
    <span id="codec-proof"/>
  </div>
  <CompanionPreview initialView="call" introKey={sampleView ? sampleIntro : 'sully_companion_fixture_intro_v1'} previewLines={sampleView ? sampleLines : undefined}
    playSample={sample === 'bilingual' ? playFixtureSpeech : undefined} characters={[{ id: 'fixture', name: '林间', callVoiceLang: sample === 'bilingual' ? 'en' : '', avatar: '/sar-portraits/Aiven/normal.webp',
    companionAvatar: { source: 'date', ...(sampleView ? { callPlacements: { companion: { x: 10, y: 0, scale: 0.85, angle: 0 } } } : {}) }, sprites: { normal: '/sar-portraits/Aiven/normal.webp', happy: '/sar-portraits/Aiven/happy.webp', chibi },
    videoAvatar: createBuiltinSullyLive2DConfig(), systemPrompt: '温柔、自然', contextLimit: 50 } as any]}
    user={{ name: '小雨' } as any} api={{ baseUrl: 'https://unused.invalid', model: 'fixture', apiKey: 'fixture',
      companionVideoApi: { baseUrl: 'https://unused.invalid', model: 'fixture', apiKey: sample === 'paused' ? 'fixture' : '' } } as any}
    close={() => { document.title = '同行已关闭'; }} videoObserver={observer}
    requestFactory={context => ({ quick: async () => '先把镜头对准袖口，我在听你说。', prepare: async (_, a) => a as any,
      full: async (_, _signal, _quick, language) => {
        if (sample === 'bilingual') return audioClips.map(clip => clip.chinese).join('')
          + (language === 'en' ? '\n<语音>' + audioClips.map(clip => clip.english).join(' ') + '</语音>' : '');
        return (context.replyFormat?.().includes('[[AVATAR') ? '[[AVATAR: emotion=happy; model_action=expression-4]]\n' : '') + '这是固定示例回复。';
      } })}/>
</>);
