import React, { useEffect, useState } from 'react';
import { confirmAge, markAgeCleared, type AgeVerdict } from '../../utils/ageSignal';
import { IS_IOS_PACKAGE } from '../../utils/iosPackage';
import { JellyfishBootScene } from '../os/JellyfishBootSequence';
import AgeDataExport from './AgeDataExport';

type Phase = AgeVerdict | 'pending' | 'asking';
/** 等这么久还没有结论，就给出「重新确认」：系统的请求可能一直不返回。 */
const SLOW_MS = 20_000;

const NOTICES = {
    asking: {
        zh: { title: '正在确认年龄', body: ['请在系统弹出的窗口中选择是否分享年龄段。未弹出窗口时，请稍候。'] },
        en: { title: 'Checking your age', body: ['If the system asks, choose whether to share your age range. Otherwise, please wait.'] },
    },
    minor: {
        zh: { title: '无法使用此应用', body: ['此应用仅面向年满 18 周岁的用户。系统提供的年龄段显示你未满 18 周岁。'] },
        en: { title: 'This app is not available to you', body: ['This app is only for people aged 18 or over. The age range provided by the system shows that you are under 18.'] },
    },
    unconfirmed: {
        zh: {
            title: '需要确认年龄',
            body: [
                '此应用仅面向年满 18 周岁的用户。你的 App Store 地区要求在使用前确认年龄，目前无法确认你已成年。',
                '请打开系统设置，轻点你的姓名，进入「个人信息」，在「年龄确认」中查看状态，并按提示完成确认；在「App 年龄段」中向此应用分享年龄段，然后重新确认。',
                '年龄段仅用于本次判断，不保存，也不上传。',
            ],
        },
        en: {
            title: 'Age confirmation required',
            body: [
                'This app is only for people aged 18 or over. Your App Store region requires age confirmation before use, and we could not confirm that you are an adult.',
                'Open Settings, tap your name, then tap Personal Information. Check your status in Age Confirmation and follow any prompts to confirm. Share your age range with this app in Age Range for Apps, then check again.',
                'Your age range is used only for this check. It is not stored or uploaded.',
            ],
        },
    },
} as const;

/**
 * 部分地区要先向系统确认成年，才挂载应用（docs/age-signal.md）。
 * 排在首次启动确认页之后；其他地区和其他平台直接放行。通过的结果只留在这个组件里，每次冷启动重新确认。
 */
const AgeSignalGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [phase, setPhase] = useState<Phase>(IS_IOS_PACKAGE ? 'pending' : 'allowed');
    const [attempt, setAttempt] = useState(0);
    const [slow, setSlow] = useState(false);

    useEffect(() => {
        if (!IS_IOS_PACKAGE) return;
        let active = true;
        setSlow(false);
        const timer = setTimeout(() => setSlow(true), SLOW_MS);
        void confirmAge(attempt > 0, () => { if (active) setPhase('asking'); }).then(verdict => {
            clearTimeout(timer);
            if (active) setPhase(verdict);
        });
        return () => { active = false; clearTimeout(timer); };
    }, [attempt]);

    useEffect(() => { if (phase === 'allowed') markAgeCleared(); }, [phase]);

    if (phase === 'allowed') return <>{children}</>;
    // 读商店地区期间接着显示开场画面。晚一点才浮现，读得快时不会先闪一下、再被应用自己的开场重播一遍。
    if (phase === 'pending' && !slow) {
        return (
            <div className="sully-boot" style={{ cursor: 'default' }} aria-busy="true">
                <div style={{ animation: 'sullySoftIn 400ms 250ms ease-out both' }}><JellyfishBootScene /></div>
            </div>
        );
    }

    const page = phase === 'pending' ? 'asking' : phase;
    const { zh, en } = NOTICES[page];
    return (
        <main className="sully-side-inset fixed inset-0 z-[10000] overflow-y-auto overscroll-contain bg-white text-slate-700 [color-scheme:light] dark:bg-slate-950 dark:text-slate-300 dark:[color-scheme:dark]">
            <div
                className="mx-auto flex min-h-full max-w-md flex-col px-6 pt-[calc(var(--safe-top,0px)+4rem)] pb-[calc(var(--safe-bottom,0px)+1.5rem)] short:max-w-2xl short:pt-[calc(var(--safe-top,0px)+1.25rem)]"
            >
                {[{ lang: 'zh-CN', ...zh }, { lang: 'en', ...en }].map(({ lang, title, body }) => (
                    <section key={lang} lang={lang} className="mb-10 short:mb-5">
                        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{title}</h1>
                        {body.map(text => <p key={text} className="mt-4 text-[15px] leading-7">{text}</p>)}
                    </section>
                ))}
                {(page === 'unconfirmed' || (page === 'asking' && slow)) && (
                    <button
                        type="button"
                        onClick={() => { setPhase('asking'); setAttempt(count => count + 1); }}
                        className="mt-auto w-full rounded-2xl bg-primary-fill py-3.5 text-sm font-bold text-on-primary transition active:scale-[.98]"
                    >
                        重新确认 <span lang="en">Check again</span>
                    </button>
                )}
                {page !== 'asking' && <AgeDataExport />}
            </div>
        </main>
    );
};

export default AgeSignalGate;
