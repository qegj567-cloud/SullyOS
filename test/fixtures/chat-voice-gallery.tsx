import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { renderChatDecorationSample } from '../../components/chat/ChatDecorationSample';
import { resolveChatInputCss } from '../../utils/chatInputCssCompatibility';

type Sample = { id: string; name: string; credit: string; preset: unknown };
function Gallery() {
    const [samples, setSamples] = useState<Sample[]>([]);
    const [id, setId] = useState('');
    const [width, setWidth] = useState(390);
    const [error, setError] = useState('');
    useEffect(() => {
        fetch('/output/voice-beauty-gallery.json').then(r => { if (!r.ok) throw Error('本机样例尚未准备好'); return r.json(); })
            .then((data: Sample[]) => { setSamples(data); setId(data.find(s => s.name === '仿QQ')?.id || data[0]?.id || ''); })
            .catch(e => setError(String(e)));
    }, []);
    const sample = samples.find(s => s.id === id);
    const documents = useMemo(() => {
        if (!sample) return [];
        const rendered = renderChatDecorationSample(sample.preset, 'conversation');
        const previous = document.createElement('template');
        previous.innerHTML = rendered.markup;
        previous.content.querySelectorAll('style').forEach(s => { if (s.textContent?.includes(':has(.sully-chat-voice-button)')) s.remove(); });
        const mic = previous.content.querySelector('.sully-chat-voice-button');
        mic?.classList.replace('h-9', 'h-11');
        mic?.classList.remove('sully-chat-voice-button');
        previous.content.querySelector('.sully-chat-emoji-button')?.classList.remove('sully-chat-emoji-button');
        const parts = (sample.preset as {parts: {css?: string; bubbles?: {customCss?: string}}}).parts;
        let oldCss = rendered.css;
        for (const css of [parts.css, parts.bubbles?.customCss]) if (css) oldCss = oldCss.replace(resolveChatInputCss(css), css);
        return [previous.innerHTML, rendered.markup].map((markup, i) => `<!doctype html><html><head><meta charset="utf-8"><base href="${location.origin}/"><style>${i ? rendered.css : oldCss}</style><style>html,body{margin:0}.beauty-preview-body{width:100%;height:100vh}.sample-chat{height:100vh}</style></head><body class="beauty-preview-body">${markup}</body></html>`);
    }, [sample]);
    return <main>
        <style>{`body{margin:0;background:#f1f3f5;color:#20252b;font:15px/1.5 system-ui}main{padding:24px;max-width:1100px;margin:auto}h1{font-size:24px;margin:0 0 6px}p{color:#5a6672;margin:6px 0 20px}.controls{display:flex;gap:16px;flex-wrap:wrap;align-items:center;margin-bottom:20px}select{font:inherit;padding:10px;border:1px solid #cbd1d8;border-radius:8px;background:white;max-width:100%}.views{display:flex;gap:24px;flex-wrap:wrap}.view{max-width:100%}.label{font-weight:600;margin-bottom:8px}iframe{border:1px solid #cbd1d8;border-radius:16px;background:white;max-width:100%;height:740px}.new{color:#157347}`}</style>
        <h1>语音按钮 · 美化兼容预览</h1>
        <p>对照同一份作者样式；右侧是本地修复效果。使用虚构示例消息，不读取聊天记录。</p>
        {error && <p role="alert">{error}</p>}
        <div className="controls">
            <label>作品 <select aria-label="作品" value={id} onChange={e => setId(e.target.value)}>{samples.map(s => <option key={s.id} value={s.id}>{s.credit} · {s.name}</option>)}</select></label>
            <label>手机宽度 <select aria-label="手机宽度" value={width} onChange={e => setWidth(Number(e.target.value))}>{[320,390,430].map(w => <option key={w} value={w}>{w}px</option>)}</select></label>
        </div>
        <div className="views">{documents.map((srcDoc, i) => <section className="view" key={i}><div className={`label ${i ? 'new' : ''}`}>{i ? '修复后 · 保留语音入口' : '修复前'}</div><iframe title={i ? '修复后' : '修复前'} sandbox="allow-same-origin" style={{width}} srcDoc={srcDoc}/></section>)}</div>
        <p>这里展示静态装扮效果；按钮的实际操作另用真实输入组件做回归测试。</p>
    </main>;
}
createRoot(document.getElementById('root')!).render(<Gallery />);
