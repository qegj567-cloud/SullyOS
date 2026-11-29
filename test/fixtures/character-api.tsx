import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OSProvider, useOS } from '../../context/OSContext';
import Character from '../../apps/Character';
import Settings from '../../apps/Settings';
import { DB } from '../../utils/db';
import type { ApiCallLogEntry } from '../../utils/apiCallLog';
import DateSettings from '../../components/date/DateSettings';
import AmsgReproductionPanel from '../../components/AmsgReproductionPanel';
import { requestSettingsFocus } from '../../utils/settingsNavigation';
import NavigationBall from '../../components/os/NavigationBall';
import { setNavigationBallEnabled, setNavigationBallSlot, useNavigationBallSlots } from '../../utils/navigationBall';
import { AppID } from '../../types';

// The demo presets can exercise the real refresh path without credentials.
const originalFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === 'https://api-preview.example.invalid/v1/models') {
    const ids = ['demo-chat-fast', 'demo-chat-long-context', 'demo-vision', 'demo-vision-preview'];
    return Promise.resolve(Response.json({ data: ids.map(id => ({ id })) }));
  }
  return originalFetch(input, init);
};

function Preview() {
  const os = useOS();
  const [logHint, setLogHint] = useState('');
  const [page, setPage] = useState('settings');
  const seed = () => {
    os.updateApiConfig({ baseUrl: 'https://default.example/v1', apiKey: 'demo-only', model: 'default-model' });
    const groups = ['日常对话', '创作写作', '长文阅读', '备用线路', ''];
    const names = ['轻快', '均衡', '细腻', '深度', '超长模型名称与移动端换行展示'];
    os.apiPresets.filter(p => p.name.startsWith('演示 · ')).forEach(p => os.removeApiPreset(p.id));
    for (let i = 4; i >= 0; i--) groups.forEach((group, g) => {
      os.addApiPreset(`演示 · ${g + 1}-${i + 1} ${names[i]}`, {
        baseUrl: 'https://api-preview.example.invalid/v1', apiKey: 'demo-only',
        model: `demo-model-${g + 1}-${i + 1}`, stream: false, temperature: 0.85,
      }, group);
    });
    os.setAvailableModels(['default-model', 'default-model-long-name-for-mobile-layout-review']);
    requestSettingsFocus('api');
  };
  const seedLarge = () => {
    os.apiPresets.filter(p => p.name.startsWith('压力预设 ')).forEach(p => os.removeApiPreset(p.id));
    for (let i = 1; i <= 60; i++) os.addApiPreset(`压力预设 ${i}`, {
      baseUrl: 'https://api-preview.example.invalid/v1', apiKey: 'demo-only', model: `demo-${i}`,
    });
  };
  const seedLogs = async () => {
    const now = Date.now();
    const entries: ApiCallLogEntry[] = Array.from({ length: 12 }, (_, i) => {
      const failed = i % 5 === 1, pending = i === 2;
      return { id: `api-preview-log-${i}`, timestamp: now - i * 180000,
        appId: i % 2 ? 'settings' : 'chat', appName: i % 2 ? '设置' : '消息', charName: i % 2 ? undefined : '演示角色',
        purpose: pending ? '聊天回复（演示）' : failed ? '测试连接（演示失败）' : '聊天回复（演示）',
        presetName: `演示预设 ${i % 3 + 1}`, baseUrl: 'https://api-preview.example.invalid/v1', model: 'demo-chat-model',
        backendModel: failed || pending ? undefined : i === 3 ? 'demo-chat-model-lite' : 'demo-chat-model',
        ok: !failed && !pending, status: pending ? undefined : failed ? 401 : 200,
        route: pending ? 'cloud-instant-chat' : undefined, pending,
        durationMs: pending ? undefined : 1200 + i * 160,
        promptTokens: failed || pending ? undefined : 2400 + i * 100,
        completionTokens: failed || pending ? undefined : 180, totalTokens: failed || pending ? undefined : 2580 + i * 100,
        promptBreakdown: failed || pending ? undefined : [{ label: '角色设定（演示）', chars: 1600 }, { label: '聊天历史·12条（演示）', chars: 2400 }],
      };
    });
    await DB.updateApiCallLog(existing => [...entries, ...existing.filter(entry => !entry.id.startsWith('api-preview-log-'))]);
    setLogHint('已添加 12 条演示记录，重新打开调用记录页签查看');
  };
  return <div className="h-full max-w-md mx-auto flex flex-col bg-slate-50">
    <nav className="flex flex-wrap gap-3 px-4 py-2 text-xs shrink-0 border-b border-slate-200">
      <button onClick={seed}>加载 25 个演示预设</button>
      <button onClick={seedLarge}>添加 60 个未分组预设</button>
      <button onClick={() => void seedLogs()}>加载调用记录占位</button>
      <button onClick={() => setPage('character')}>神经链接</button>
      <button onClick={() => setPage('settings')}>设置</button>
      <button onClick={() => setPage('push')}>测试推送配置</button>
      <button onClick={() => setPage('date')}>场景布置</button>
    </nav>
    {logHint && <p role="status" className="text-xs px-4 py-1 text-slate-500">{logHint}</p>}
    <main className="relative min-h-0 flex-1">{page === 'push' ? <AmsgReproductionPanel apiConfig={os.apiConfig} apiPresets={os.apiPresets} /> : page === 'character' ? <Character /> : page === 'date' && os.characters[0] ? <DateSettings char={os.characters[0]} onBack={() => setPage('character')} /> : <Settings />}</main>
  </div>;
}
function FloatingSettingsPreview() {
  const os = useOS();
  const slots = useNavigationBallSlots();
  const [draft, setDraft] = useState('');
  const [started, setStarted] = useState(false);
  const start = () => {
    os.unlock();
    if (!os.apiPresets.length) {
      os.addApiPreset('演示 A', { baseUrl: 'https://a.example.invalid/v1', apiKey: 'demo-a', model: 'demo-a' }, '日常');
      os.addApiPreset('演示 B', { baseUrl: 'https://b.example.invalid/v1', apiKey: 'demo-b', model: 'demo-b' }, '备用');
    }
    if (!slots.some(slot => slot?.appId === AppID.Settings && slot.entryId === 'chat-presets')) {
      const empty = slots.findIndex(slot => !slot);
      if (empty >= 0) setNavigationBallSlot(empty, { appId: AppID.Settings, entryId: 'chat-presets' });
    }
    setNavigationBallEnabled(true); setStarted(true);
  };
  return <main className="relative mx-auto flex h-full max-w-md flex-col gap-5 bg-white px-5 py-8 text-slate-700">
    <h1 className="text-lg font-semibold">悬浮球设置测试</h1>
    <label className="text-sm">聊天草稿<textarea className="mt-2 w-full rounded-xl border p-3" value={draft}
      onChange={event => setDraft(event.target.value)} placeholder="先写一句话，再打开悬浮球" /></label>
    <p className="text-sm">当前对话模型 · {os.apiConfig.model || '尚未选择'}</p>
    {started ? <p className="text-sm">点悬浮球切换预设，或点「自定义」选择其他设置面板。</p>
      : <button disabled={!os.isDataLoaded} onClick={start} className="rounded-xl bg-slate-800 p-3 text-white">开启悬浮球演示</button>}
    <NavigationBall />
  </main>;
}
createRoot(document.getElementById('root')!).render(<OSProvider>
  {new URLSearchParams(location.search).has('floating') ? <FloatingSettingsPreview /> : <Preview />}
</OSProvider>);
