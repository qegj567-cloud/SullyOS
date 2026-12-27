/**
 * 「特别时光 · 年度报告」的会话：读本机数字 → 选谁来点评（也是历史入口）→ 调一次模型 → 翻页。
 * 逻辑都在 utils/yearReview/，这里只做流程和接线。设计见 docs/year-review.md「年度报告」。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { CharacterProfile } from '../../types';
import { trackEvent } from '../../utils/analytics';
import { refreshUsageStats, summarizeUsage, type UsageStats } from '../../utils/usageStats';
import { generateYearReviewAi, type YearReviewAi, type YearReviewAiResult } from '../../utils/yearReview/ai';
import { addYearReviewRecord, deleteYearReviewRecord, readYearReviewHistory, saveYearReviewReplies, type YearReviewRecord } from '../../utils/yearReview/history';
import { readYearReviewBond } from '../../utils/yearReview/bond';
import { readYearReviewChat } from '../../utils/yearReview/chat';
import type { YearReviewPageId, YearReviewReplies } from '../../utils/yearReview/copy';
import { saveYearReviewMemory } from '../../utils/yearReview/memory';
import { addCharacterNumbers, collectYearReviewNumbers, sortCharactersByYearMessages, type YearReviewNumbers } from '../../utils/yearReview/numbers';
import { YEAR_REVIEW_YEAR } from '../../utils/yearReview/opening';
import YearPhotoEditor from './YearPhotoEditor';
import { YearReviewMusic, YearReviewMusicButton } from './YearReviewMusic';
import type { YearPhoto } from '../../utils/yearReview/photo';
import BackButton from '../os/BackButton';
import UsageLoading from '../settings/UsageLoading';
import YearReviewAvatar from './YearReviewAvatar';
import YearReviewReport, { type YearReviewFailure } from './YearReviewReport';

type View =
    | { kind: 'loading' }
    | { kind: 'loadFailed' }
    | { kind: 'pick' }
    | { kind: 'photo'; char: CharacterProfile }
    | { kind: 'history' }
    | { kind: 'generating'; char: CharacterProfile }
    | {
        kind: 'report';
        numbers: YearReviewNumbers;
        ai: YearReviewAi | null;
        charId: string | null;
        charName: string | null;
        failure: { kind: YearReviewFailure; char: CharacterProfile } | null;
        replies: YearReviewReplies;
        /** 历史里的编号；还没存进历史时为 null */
        recordId: string | null;
        /** 退出时回到哪 */
        from: 'pick' | 'history';
    };

/** 生成结局的埋点取值，全部写死 */
const RESULT_LABEL: Record<YearReviewAiResult['status'], string> = {
    ok: '成功', noApi: '没配API', requestFailed: '请求失败', badFormat: '格式不对', cancelled: '中途离开',
};

const FONT = "'Quicksand', 'Noto Sans SC', system-ui, sans-serif";
const NONE = 'none';
const fmt = (n: number) => n.toLocaleString('en-US');
const timeText = (at: number) => new Date(at).toLocaleString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** 选人、历史、等待这几页的外框：左上角返回，内容区自己滚动。 */
const Screen: React.FC<{ onBack: () => void; backLabel: string; children: React.ReactNode }> = ({ onBack, backLabel, children }) => (
    <div className="flex h-full flex-col" style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="flex h-12 shrink-0 items-center justify-between px-4">
            <BackButton onClick={onBack} aria-label={backLabel} className="text-slate-600" />
            <YearReviewMusicButton />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-6 px-6" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 28px)' }}>{children}</div>
    </div>
);

export default function YearReviewSession({ onClose }: { onClose: () => void }) {
    const { characters, groups, userProfile, apiConfig, addToast, updateCharacter } = useOS();
    const [view, setView] = useState<View>({ kind: 'loading' });
    const [progress, setProgress] = useState<{ read: number; total: number } | null>(null);
    const [stats, setStats] = useState<UsageStats | null>(null);
    const [base, setBase] = useState<YearReviewNumbers | null>(null);
    /** null 是还在读；读坏了是 'error'，不当成空列表 */
    const [history, setHistory] = useState<YearReviewRecord[] | 'error' | null>(null);
    const [photo, setPhoto] = useState<YearPhoto>({});
    const [selected, setSelected] = useState<string | null>(null);
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const alive = useRef(true);
    const abortRef = useRef<AbortController | null>(null);
    const latest = useRef({ characters, groups, userName: userProfile.name });
    latest.current = { characters, groups, userName: userProfile.name };

    const loadHistory = useCallback(() => {
        readYearReviewHistory()
            .then(records => { if (alive.current) setHistory(records); })
            .catch(error => {
                console.error('[YearReview] 年度报告历史无法读取', error);
                if (alive.current) setHistory('error');
            });
    }, []);

    const load = useCallback(async () => {
        setView({ kind: 'loading' });
        setProgress(null);
        try {
            const { stats: next } = await refreshUsageStats({ onProgress: p => { if (alive.current) setProgress(p); } });
            const { characters: chars, groups: groupList, userName } = latest.current;
            const collected = await collectYearReviewNumbers({ characters: chars, groups: groupList, userName, stats: next });
            if (!alive.current) return;
            setStats(next);
            setBase(collected);
            setView({ kind: 'pick' });
        } catch (error) {
            console.error('[YearReview] 年度报告的统计失败', error);
            if (alive.current) setView({ kind: 'loadFailed' });
        }
    }, []);

    useEffect(() => {
        alive.current = true;
        void load();
        loadHistory();
        return () => {
            alive.current = false;
            // 生成到一半离开：中止请求，结局按「中途离开」记
            abortRef.current?.abort();
        };
    }, [load, loadHistory]);

    const sorted = useMemo(() => (stats ? sortCharactersByYearMessages(stats, characters) : characters), [stats, characters]);
    const yearMessages = useMemo(() => new Map(
        stats ? summarizeUsage(stats, YEAR_REVIEW_YEAR).objects.filter(o => o.kind === 'character').map(o => [o.id, o.messages]) : [],
    ), [stats]);
    const choice = selected ?? sorted[0]?.id ?? NONE;
    const targets = useMemo(() => sorted.map(c => ({ id: c.id, name: c.name, avatar: c.avatar })), [sorted]);
    const charById = (id: string | null) => (id ? characters.find(c => c.id === id) : undefined);

    /** carry 是点评没写成时已经写下的评论，重试后跟到新的那份里，原来那份不留 */
    const generate = async (char: CharacterProfile, carry?: { replies: YearReviewReplies; recordId: string | null }) => {
        if (!base || !stats) return;
        const controller = new AbortController();
        abortRef.current = controller;
        setView({ kind: 'generating', char });
        let numbers = addCharacterNumbers(base, stats, char);
        const [bond, chat] = await Promise.all([
            readYearReviewBond(char, numbers.year, userProfile.name).catch(error => {
                console.warn('[YearReview] 记忆那几页的数字没能读出来，这份报告不带它们', error);
                return undefined;
            }),
            // 今年没聊过就没有可翻的
            numbers.withChar ? readYearReviewChat(char, numbers.year, userProfile.name, Date.now(), controller.signal).catch(error => {
                if (controller.signal.aborted) return undefined;
                console.warn('[YearReview] 和这个角色的聊天没能读出来，这份报告不带口头禅那几页', error);
                return undefined;
            }) : undefined,
        ]);
        numbers = { ...numbers, bond, chat };
        const result: YearReviewAiResult = controller.signal.aborted ? { status: 'cancelled' }
            : await generateYearReviewAi({ char, user: userProfile, apiConfig, numbers, signal: controller.signal });
        if (abortRef.current === controller) abortRef.current = null;
        trackEvent('生成年度报告', { 结果: RESULT_LABEL[result.status], 所选角色: char.id === sorted[0]?.id ? '第一名' : '其他' });
        if (!alive.current) return;
        if (result.status === 'cancelled') { setView({ kind: 'pick' }); return; }
        const replies = carry?.replies ?? {};
        if (result.status !== 'ok') {
            setView({ kind: 'report', numbers, ai: null, charId: null, charName: null, failure: { kind: result.status, char }, replies, recordId: carry?.recordId ?? null, from: 'pick' });
            return;
        }
        let recordId: string | null = null;
        try {
            recordId = (await addYearReviewRecord({ year: numbers.year, charId: char.id, charName: char.name, numbers, ai: result.ai, replies })).id;
        } catch (error) {
            console.error('[YearReview] 年度报告存进历史失败', error);
            // 历史读坏了时 addYearReviewRecord 先读就抛，不会盖掉原来的内容
            addToast('这份报告没能存进历史', 'error');
        }
        if (recordId && carry?.recordId) {
            await deleteYearReviewRecord(carry.recordId)
                .catch(error => console.warn('[YearReview] 没写成点评的那份没能删掉，历史里会多一份', error));
        }
        loadHistory();
        // 记忆在后台写，不耽误看报告
        saveYearReviewMemory({ char, numbers, ai: result.ai, userName: userProfile.name, updateCharacter }).catch(error => {
            console.error('[YearReview] 年度报告没能写进角色的记忆', error);
            addToast(`这份报告没能写进 ${char.name} 的记忆`, 'error');
        });
        if (alive.current) setView({ kind: 'report', numbers, ai: result.ai, charId: char.id, charName: char.name, failure: null, replies, recordId, from: 'pick' });
    };

    const start = () => {
        if (!base) return;
        const char = sorted.find(c => c.id === choice);
        if (char) {
            trackEvent('打开年度合影');
            setView({ kind: 'photo', char });
            return;
        }
        setPhoto({});
        trackEvent('年度报告不点评');
        setView({ kind: 'report', numbers: base, ai: null, charId: null, charName: null, failure: null, replies: {}, recordId: null, from: 'pick' });
    };

    /** 没存进历史的报告（不点评、点评没写成）写下第一条评论时存成一份，免得评论丢掉。 */
    const saveReply = async (page: YearReviewPageId, text: string): Promise<boolean> => {
        if (view.kind !== 'report') return false;
        const { numbers, ai, charId, charName, replies: before, recordId } = view;
        const { [page]: previous, ...others } = before;
        const replies: YearReviewReplies = text ? { ...others, [page]: text } : others;
        try {
            let id = recordId;
            if (id) await saveYearReviewReplies(id, replies);
            else id = (await addYearReviewRecord({ year: numbers.year, charId, charName, numbers, ai, replies })).id;
            trackEvent('年度报告评论', { 操作: !text ? '删除' : previous ? '修改' : '新写' });
            loadHistory();
            setView(current => (current.kind === 'report' && current.numbers === numbers ? { ...current, replies, recordId: id } : current));
            return true;
        } catch (error) {
            console.error('[YearReview] 年度报告的评论没能保存', error);
            addToast('评论没能保存，请重试', 'error');
            return false;
        }
    };

    const openRecord = (record: YearReviewRecord) => {
        trackEvent('回看年度报告');
        setView({ kind: 'report', numbers: record.numbers, ai: record.ai, charId: record.charId, charName: record.charName, failure: null, replies: record.replies ?? {}, recordId: record.id, from: 'history' });
    };

    const removeRecord = async (record: YearReviewRecord) => {
        const ok = await requestConfirm({
            title: '删除这份报告',
            message: `将删除${record.charName ? ` ${record.charName} 在 ${timeText(record.createdAt)} 写的` : ` ${timeText(record.createdAt)} 存下的`}这份报告${Object.keys(record.replies ?? {}).length ? '和其中的评论' : ''}，此操作不可撤销。`,
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        try {
            await deleteYearReviewRecord(record.id);
            trackEvent('删除年度报告');
            loadHistory();
        } catch (error) {
            console.error('[YearReview] 删除年度报告失败', error);
            addToast('没能删除，可以再试一次', 'error');
        }
    };

    const back = () => {
        if (view.kind === 'generating') abortRef.current?.abort();
        else if (view.kind === 'report') setView({ kind: view.from });
        else if (view.kind === 'history' || view.kind === 'photo') setView({ kind: 'pick' });
        else onClose();
        return true;
    };
    useLocalBackHandler(back, 20);

    let body: React.ReactNode;
    if (view.kind === 'loading' || view.kind === 'loadFailed') {
        const percent = progress && progress.total > 0 ? Math.min(100, Math.round((progress.read / progress.total) * 100)) : 0;
        body = <Screen onBack={back} backLabel="退出年度报告">
            <div className="flex flex-1 flex-col justify-center">
                {view.kind === 'loading'
                    ? <UsageLoading text="正在整理这一年的记录">
                        {progress && <>
                            <p className="text-[11px] tabular-nums text-slate-400">{fmt(progress.read)} / {fmt(progress.total)} 条</p>
                            <div className="h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-slate-200">
                                <div className="h-full rounded-full bg-[#66735a] transition-all" style={{ width: `${percent}%` }} />
                            </div>
                        </>}
                    </UsageLoading>
                    : <div className="flex flex-col items-center gap-4 text-center">
                        <p className="m-0 text-sm text-slate-600">这一年的记录没能统计出来。</p>
                        <button type="button" onClick={() => void load()} className="rounded-2xl bg-[#66735a] px-6 py-3 text-sm font-bold text-white">重试</button>
                    </div>}
            </div>
        </Screen>;
    } else if (view.kind === 'photo') {
        body = <YearPhotoEditor opening photo={photo.char && photo.char.id !== 'char-' + view.char.id ? {} : photo}
            preferredId={view.char.id} onCancel={back} onApply={next => { setPhoto(next); void generate(view.char); }} />;
    } else if (view.kind === 'pick') {
        const records = Array.isArray(history) ? history : [];
        const option = (id: string, title: string, detail: string, avatar?: React.ReactNode) => {
            const checked = choice === id;
            return <button key={id} type="button" role="radio" aria-checked={checked} onClick={() => setSelected(id)}
                className={`flex w-full items-center gap-3 rounded-[20px] bg-[#fffefe] text-left ${checked ? 'border-2 border-[#66735a] px-4 py-3.5' : 'border border-slate-200 px-[17px] py-[15px]'}`}>
                <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${checked ? 'border-[#66735a]' : 'border-slate-300'}`}>
                    {checked && <span className="h-2.5 w-2.5 rounded-full bg-[#66735a]" />}
                </span>
                {avatar}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-base font-bold text-slate-800">{title}</span>
                    <span className="truncate text-xs text-slate-500">{detail}</span>
                </span>
            </button>;
        };
        body = <Screen onBack={back} backLabel="退出年度报告">
            <div className="flex min-h-0 flex-1 flex-col gap-4 no-scrollbar overflow-y-auto">
                <div className="flex shrink-0 flex-col gap-2">
                    <span className="text-xs font-semibold tracking-[0.3em] text-[#66735a]">{YEAR_REVIEW_YEAR} 年度报告</span>
                    <h1 id="year-review-pick-title" className="m-0 text-[28px] font-bold leading-[1.4] text-slate-800">谁来陪你看这一年</h1>
                </div>
                <div role="radiogroup" aria-labelledby="year-review-pick-title" className="flex min-h-[76px] flex-col gap-2.5 no-scrollbar overflow-y-auto">
                    {sorted.map(c => {
                        const count = yearMessages.get(c.id) ?? 0;
                        return option(c.id, c.name, count > 0 ? `今年聊了 ${fmt(count)} 条` : '今年还没聊过',
                            <YearReviewAvatar name={c.name} avatar={c.avatar} size={40} />);
                    })}
                    {option(NONE, '不用点评', '只看数字，不调用模型')}
                </div>

                <p className="m-0 shrink-0 text-xs leading-[1.7] text-slate-500">{choice === NONE ? '不调用模型。写过评论的报告会存进历史。' : '会用对话模型请 TA 写一次点评。写好的报告会存进历史，TA 也会记得。'}</p>
            </div>
            <div className="mt-auto flex shrink-0 flex-col gap-1">
                <button type="button" onClick={start} className="h-[52px] rounded-[18px] bg-[#66735a] text-base font-bold text-white">{choice === NONE ? '开始' : '下一步'}</button>
                {history === 'error'
                    ? <p className="m-0 py-2 text-center text-[13px] text-slate-500">以前的报告没能读出来</p>
                    : records.length > 0 && <button type="button" onClick={() => setView({ kind: 'history' })}
                        className="py-2 text-[13px] font-semibold text-[#66735a]">看以前生成的 {records.length} 份</button>}
            </div>
        </Screen>;
    } else if (view.kind === 'history') {
        body = <Screen onBack={back} backLabel="返回">
            <h1 className="m-0 shrink-0 text-[28px] font-bold leading-[1.4] text-slate-800">以前生成的报告</h1>
            {history === 'error'
                ? <p className="m-0 text-sm text-slate-600">以前的报告没能读出来。</p>
                : history === null ? <UsageLoading text="正在读取" />
                    : !history.length ? <p className="m-0 text-sm text-slate-500">还没有生成过报告。</p>
                        : <ul className="-mx-1 m-0 flex min-h-0 list-none flex-col gap-2.5 no-scrollbar overflow-y-auto px-1 py-0">
                            {history.map(record => <li key={record.id} className="flex items-center gap-2 rounded-[20px] border border-slate-200 bg-[#fffefe] py-2 pl-3 pr-2">
                                <button type="button" onClick={() => openRecord(record)} className="flex min-w-0 flex-1 items-center gap-3 py-1 text-left">
                                    <YearReviewAvatar name={record.charName ?? userProfile.name} avatar={record.charName ? charById(record.charId)?.avatar : userProfile.avatar} size={40} />
                                    <span className="flex min-w-0 flex-col gap-0.5">
                                        <span className="truncate text-base font-bold text-slate-800">{record.charName ?? '没有点评'}</span>
                                        <span className="truncate text-xs text-slate-500">{timeText(record.createdAt)}{Object.keys(record.replies ?? {}).length ? ` · ${Object.keys(record.replies!).length} 条评论` : ''}</span>
                                    </span>
                                </button>
                                <button type="button" onClick={() => void removeRecord(record)} aria-label={record.charName ? `删除 ${record.charName} 的报告` : '删除没有点评的报告'}
                                    className="shrink-0 rounded-full px-3 py-2 text-xs font-bold text-red-500 active:bg-red-50">删除</button>
                            </li>)}
                        </ul>}
        </Screen>;
    } else if (view.kind === 'generating') {
        body = <Screen onBack={back} backLabel="取消点评">
            <div className="flex flex-1 flex-col items-center justify-center gap-2">
                <YearReviewAvatar name={view.char.name} avatar={view.char.avatar} size={56} />
                <UsageLoading text={`${view.char.name} 正在写点评`} />
                <button type="button" onClick={() => abortRef.current?.abort()} className="rounded-2xl bg-[#e8ebe4] px-6 py-3 text-sm font-semibold text-slate-700">取消</button>
            </div>
        </Screen>;
    } else {
        const char = charById(view.charId);
        const top = view.numbers.topChars[0];
        body = <YearReviewReport
            initialPhoto={view.from === 'pick' ? photo : undefined}
            onPhotoChange={view.from === 'pick' ? setPhoto : undefined}
            preferredId={char?.id ?? view.failure?.char.id}
            numbers={view.numbers}
            ai={view.ai}
            userName={userProfile.name}
            userAvatar={userProfile.avatar}
            replies={view.replies}
            onReply={saveReply}
            char={view.charName ? { name: view.charName, avatar: char?.avatar } : null}
            failure={view.failure ? { kind: view.failure.kind, charName: view.failure.char.name } : null}
            topCharAvatar={top?.kind === 'character' ? charById(top.id)?.avatar : undefined}
            targets={targets}
            onExit={back}
            onRetry={() => { if (view.failure) void generate(view.failure.char, { replies: view.replies, recordId: view.recordId }); }}
            onChangeChar={() => { trackEvent('再生成年度报告'); if (selected === NONE) setSelected(null); setView({ kind: 'pick' }); }}
            onHistory={() => setView({ kind: 'history' })}
        />;
    }

    return <div className="sully-side-inset h-full w-full bg-[#f5f6f4] text-slate-700" style={{ fontFamily: FONT }}>
        <YearReviewMusic>{body}</YearReviewMusic>
        {confirmDialog}
    </div>;
}
