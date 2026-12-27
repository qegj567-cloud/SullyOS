import React, { useId, useRef } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { trackEvent } from '../../utils/analytics';
import { WINTER_CHANGELOG, WINTER_LETTER_KEY } from '../../utils/novemberNotices';
import letterCat from '../../presets/chat/snow-knit/cat.svg';
import { useUpdateDialog } from './useUpdateDialog';
import './WinterLetter.css';

const version = { 版本: WINTER_CHANGELOG };
const chapters = [
    ['长篇剧情有了前情目录', '虚构剧场分段总结长文。配好 Embedding 后，剧情向量只在当前分支存取，日常聊天不会读到。'],
    ['黑猫织雪', '在「聊天装扮 → 白框」里试试新款。小黑猫把雪花和毛线一起织进了聊天框。'],
    ['彼方下雪了', '湖景随天气变化，扭蛋和卡面也换了装。SAR 新增十枚模块，试试让 TA 只用颜文字说话。'],
    ['梦的失物招领', '在小小窝点月亮，入梦前点系列名，就能在喵梦和新系列间切换。七款梦等你来拾。'],
] as const;

type Props = { onDone: () => void; onRead: () => void; onVisit: () => void; preview?: boolean };

export function WinterLetter({ onDone, onRead, onVisit, preview = false }: Props) {
    const title = useId();
    const finished = useRef(false);
    const dialog = useUpdateDialog(onDone, () => {
        if (!preview) trackEvent('弹出版本更新提醒', version);
    });
    const finish = (action: 'close' | 'read' | 'visit') => {
        if (finished.current) return;
        finished.current = true;
        if (!preview) {
            try { localStorage.setItem(WINTER_LETTER_KEY, '1'); } catch { /* 仍然放行桌面 */ }
            try {
                if (action === 'read') trackEvent('查看更新说明', version);
                else if (action === 'visit') trackEvent('点立刻体验', version);
                else trackEvent('跳过本次更新说明', version);
            } catch { /* 统计失败不影响操作 */ }
        }
        if (action === 'read') onRead();
        else if (action === 'visit') onVisit();
        else onDone();
    };
    useLocalBackHandler(() => { finish('close'); return true; }, 100);
    return <dialog ref={dialog} className="winter-letter" aria-labelledby={title}
        onCancel={event => { event.preventDefault(); finish('close'); }}>
        <div className="winter-letter-sheet">
            <button type="button" className="winter-letter-close" aria-label="关闭冬日来信" onClick={() => finish('close')}>×</button>
            <div className="winter-letter-scroll" tabIndex={0} role="region" aria-label="冬日更新内容">
                <header>
                    <svg viewBox="0 0 420 160" preserveAspectRatio="none" aria-hidden="true">
                        <circle cx="321" cy="58" r="32" fill="#f9e6b1" />
                        <path fill="#416762" d="M0 116Q77 83 157 110T305 97T420 88V160H0Z"/>
                        <path fill="#93b3a7" d="M0 122Q48 99 169 122T320 112T420 104V160H0Z"/>
                        <g fill="#eef6e9">
                            <path d="M0 121Q63 99 164 125T338 125T420 109V160H0Z"/>
                            <path d="M231 32l2 7 5 2-5 2-2 7-2-7-5-2 5-2zM62 97l1 4 4 1-4 1-1 4-1-4-4-1 4-1zM357 20l1 4 4 1-4 1-1 4-1-4-4-1 4-1z"/>
                            {[[12,71],[79,12],[165,18],[212,87],[268,57],[221,108],[119,94],[263,12],[371,74],[409,58],[241,65],[284,83],[26,91],[311,10],[178,106],[392,82]].map(([x,y]) =>
                                <circle key={x} cx={x} cy={y} r={x % 2 ? 1.8 : 1.1}/>)}
                        </g>
                        <g fill="#285752">
                            <path d="M20 121l9-16h-4l8-14 8 14h-4l9 16zM61 120l12-20h-5l11-18 11 18h-5l12 20zM370 125l13-24h-7l13-27 13 27h-7l13 24z"/>
                            <path d="M111 121v-15l12-10 12 10v15zM135 106h19v15h-19z"/>
                            <path stroke="#fbf9f2" strokeWidth="4" d="M108 108l15-13h21l13 13"/>
                            <path fill="#ffd58c" d="M120 108h6v7h-6zm21 1h7v6h-7z"/>
                        </g>
                        <path fill="#fbf9f2" d="M0 136Q138 102 226 132T420 119V161H0Z"/>
                    </svg>
                    <img src={letterCat} width="146" height="99" alt="" />
                    <p>12 月 27 日 · 冬日来信</p>
                    <h2 id={title}>雪落，故事未完</h2>
                </header>
                <ol>
                    {chapters.map(([heading, text]) => <li key={heading}>
                        <h3>{heading}</h3>
                        <p>{text}</p>
                    </li>)}
                </ol>
                <p className="winter-letter-signature">谢谢你陪我们写完这一年。明年见！</p>
            </div>
            <footer>
                <button type="button" onClick={() => finish('read')}>查看更新日志</button>
                <button type="button" onClick={() => finish('visit')}>去写剧情</button>
            </footer>
        </div>
    </dialog>;
}
