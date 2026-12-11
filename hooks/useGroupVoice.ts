// 群聊语音条：合成、落库、回填、播放与自动播放排队。规矩照私聊（apps/Chat.tsx 的语音那几段），
// 差异与原因见 docs/group-chat.md「语音条」：整段合成不走流式语音，自动播放按消息顺序排队。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { APIConfig, CharacterProfile, GroupProfile, Message, Toast } from '../types';
import { DB } from '../utils/db';
import { pickVoiceHydrationTargets } from '../utils/chatPerfHelpers';
import { canSynthesizeSpeech, synthesizeSpeechDetailed } from '../utils/ttsRouter';
import { playVoiceAudio, primeVoiceAudio, shouldAutoGenerateVoice, stopVoiceAudio, voicePlaybackErrorMessage } from '../utils/voicePlayback';
import type { TtsAudioSource } from '../utils/messageVoiceStorage';
import { GroupVoiceQueue, hasVoiceMarkup, pickGroupAutoVoices, resolveGroupVoiceText } from '../utils/groupChat/voice';
import { isGroupVoiceActive } from '../utils/groupChat/requestPipeline';
import { noteGroupVoiceSynthesis } from '../utils/groupChat/outputAnalytics';

export interface GroupVoiceData { url: string; originalText: string; spokenText?: string; lang?: string }

export function useGroupVoice(input: {
    group: GroupProfile | null;
    messages: Message[];
    characters: CharacterProfile[];
    apiConfig: APIConfig;
    isTyping: boolean;
    addToast: (message: string, type?: Toast['type']) => void;
}) {
    const { group, messages, characters, apiConfig, isTyping, addToast } = input;
    const groupId = group?.id ?? null;
    const [voiceDataMap, setVoiceDataMap] = useState<Record<number, GroupVoiceData>>({});
    const [voiceLoading, setVoiceLoading] = useState<Set<number>>(new Set());
    const [playingMsgId, setPlayingMsgId] = useState<number | null>(null);

    const latest = useRef({ group, messages, characters, apiConfig, addToast, voiceDataMap, playingMsgId });
    latest.current = { group, messages, characters, apiConfig, addToast, voiceDataMap, playingMsgId };
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const blobUrls = useRef(new Set<string>());
    // 语音回填查过、库里确实没有的消息；之后写入语音时要拿掉（docs/performance.md「语音回填」）。
    const checkedEmpty = useRef(new Set<number>());
    // 自动合成失败过的消息：一轮结束只扫一次，这里挡的是同一条被下一轮再自动重试。手点照样能重试。
    const failed = useRef(new Set<number>());
    const requests = useRef(new Map<number, Promise<string | null>>());

    const audio = () => (audioRef.current ??= new Audio());
    const playOnce = (id: number, url: string) => new Promise<void>(resolve => {
        void playVoiceAudio(audio(), url, {
            onPlaying: () => setPlayingMsgId(id),
            onStopped: () => { setPlayingMsgId(current => current === id ? null : current); resolve(); },
            onError: error => { latest.current.addToast(voicePlaybackErrorMessage(error), 'info'); resolve(); },
        });
    });
    const queueRef = useRef<GroupVoiceQueue | null>(null);
    const queue = () => (queueRef.current ??= new GroupVoiceQueue(playOnce));

    /** 合成一条语音消息并落库，返回可播放的地址；同一条正在合成时复用那一次。 */
    const synthesize = (msg: Message): Promise<string | null> => {
        const pending = requests.current.get(msg.id);
        if (pending) return pending;
        const { characters: chars, apiConfig: config } = latest.current;
        const member = chars.find(c => c.id === msg.charId);
        const text = member ? resolveGroupVoiceText(msg.content, config) : null;
        if (!member || !text || !canSynthesizeSpeech(member, config)) return Promise.resolve(null);
        const run = (async () => {
            setVoiceLoading(prev => new Set(prev).add(msg.id));
            try {
                let source: TtsAudioSource | undefined;
                const lang = member.chatVoiceLang || undefined;
                const { url, blob } = await synthesizeSpeechDetailed(text.spokenText, member, config, {
                    languageBoost: lang,
                    messageLookup: lookup => { source = lookup; },
                    groupId: config.minimaxGroupId || undefined,
                    emotion: text.emotion,
                });
                noteGroupVoiceSynthesis(true);
                let current = true;
                try {
                    current = await DB.saveMessageVoiceIfCurrent(msg, {
                        ...(blob ? { blob } : { remoteUrl: url }),
                        originalText: text.originalText, spokenText: text.displaySpoken, lang, favorite: false,
                    }, source);
                    if (current) checkedEmpty.current.delete(msg.id);
                } catch (error) {
                    console.warn('[GroupChat] persist voice failed', error); // 存不进库也能播这一次，同私聊
                }
                if (!current || latest.current.group?.id !== msg.groupId) {
                    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
                    return null;
                }
                if (url.startsWith('blob:')) blobUrls.current.add(url);
                setVoiceDataMap(prev => ({ ...prev, [msg.id]: { url, originalText: text.originalText, spokenText: text.displaySpoken, lang } }));
                return url;
            } catch (error: any) {
                if (error?.name === 'AbortError') return null;
                failed.current.add(msg.id);
                noteGroupVoiceSynthesis(false, error);
                latest.current.addToast(`语音生成失败: ${error?.message || '未知错误'}`, 'error');
                return null;
            } finally {
                requests.current.delete(msg.id);
                setVoiceLoading(prev => { const next = new Set(prev); next.delete(msg.id); return next; });
            }
        })();
        requests.current.set(msg.id, run);
        return run;
    };

    /** 用户点语音条：打断自动播放的排队；在播这条就停，有音频就播，没有就合成完直接播（同私聊手点）。 */
    const handlePlay = (id: number) => {
        queue().cancel();
        const player = audio();
        if (latest.current.playingMsgId === id) {
            stopVoiceAudio(player);
            setPlayingMsgId(null);
            return;
        }
        const data = latest.current.voiceDataMap[id];
        if (data) { void playOnce(id, data.url); return; }
        const msg = latest.current.messages.find(m => m.id === id);
        if (!msg) return;
        primeVoiceAudio(player); // 必须在点击里同步解锁，合成完再播 iOS 才放行
        void synthesize(msg).then(url => { if (url && latest.current.group?.id === msg.groupId) void playOnce(id, url); });
    };
    const handlePlayRef = useRef(handlePlay);
    handlePlayRef.current = handlePlay;
    // 引用永不变：MessageItem 的 memo 不比较 onPlayVoice。
    const onPlayVoice = useCallback((id: number) => handlePlayRef.current(id), []);

    /** 消息被删（重新生成、删除）后丢掉它们的音频地址；正在播的停掉。库里的音频由 DB.deleteMessages 一并删。 */
    const discardVoice = useCallback((ids: Iterable<number>) => {
        const idSet = new Set(ids);
        if (!idSet.size) return;
        if (latest.current.playingMsgId != null && idSet.has(latest.current.playingMsgId)) {
            queueRef.current?.cancel();
            if (audioRef.current) stopVoiceAudio(audioRef.current);
            setPlayingMsgId(null);
        }
        for (const id of idSet) { failed.current.delete(id); checkedEmpty.current.delete(id); }
        setVoiceDataMap(prev => {
            let changed = false;
            const next = { ...prev };
            for (const id of idSet) {
                const entry = next[id];
                if (!entry) continue;
                if (entry.url.startsWith('blob:')) { URL.revokeObjectURL(entry.url); blobUrls.current.delete(entry.url); }
                delete next[id];
                changed = true;
            }
            return changed ? next : prev;
        });
    }, []);

    // 一轮生成结束（含中途停止，和私聊打字灯灭时补扫一样）：这一轮新落的语音按消息顺序合成并排队自动播放。
    const prevTyping = useRef(isTyping);
    const roundBaseline = useRef(0);
    useEffect(() => {
        const wasTyping = prevTyping.current;
        prevTyping.current = isTyping;
        if (isTyping && !wasTyping) { roundBaseline.current = messages.length ? messages[messages.length - 1].id : 0; return; }
        if (isTyping || !wasTyping) return;
        const { group: g, characters: chars, apiConfig: config } = latest.current;
        const autoIds = new Set(chars.filter(member => isGroupVoiceActive(g, member)
            // 关着「收到就自动播放」就不提前合成（理由见 shouldAutoGenerateVoice），点了再合成
            && shouldAutoGenerateVoice({ autoPlayEnabled: member.chatVoiceAutoPlay })
            && canSynthesizeSpeech(member, config)).map(member => member.id));
        if (!autoIds.size) return;
        const picked = pickGroupAutoVoices(messages, roundBaseline.current, charId => autoIds.has(charId),
            id => !!latest.current.voiceDataMap[id] || failed.current.has(id));
        if (picked.length) queue().enqueue(picked.map(msg => ({ id: msg.id, ready: synthesize(msg) })));
    }, [isTyping]); // eslint-disable-line react-hooks/exhaustive-deps

    // 回填：可见消息里带语音标签、还没有音频的，每条每次停留最多查一次库（同私聊 pickVoiceHydrationTargets）。
    // 群里只有带语音标签的消息会有音频，其余不查。
    useEffect(() => {
        if (!messages.length || !groupId) return;
        const map = voiceDataMap;
        const toFetch = pickVoiceHydrationTargets(messages, id => !!map[id], checkedEmpty.current)
            .filter(m => m.groupId === groupId && hasVoiceMarkup(m.content));
        if (!toFetch.length) return;
        let cancelled = false;
        (async () => {
            const updates: Record<number, GroupVoiceData> = {};
            for (const m of toFetch) {
                if (cancelled) break;
                try {
                    const stored = await DB.getMessageVoice(m.id);
                    if (cancelled) break;
                    const url = stored?.blob instanceof Blob ? URL.createObjectURL(stored.blob) : stored?.remoteUrl || null;
                    if (!stored || !url) { checkedEmpty.current.add(m.id); continue; }
                    if (url.startsWith('blob:')) blobUrls.current.add(url);
                    updates[m.id] = { url, originalText: stored.originalText || '', spokenText: stored.spokenText, lang: stored.lang };
                } catch { /* 单条读失败不影响别的 */ }
            }
            if (cancelled) {
                for (const { url } of Object.values(updates)) if (url.startsWith('blob:')) { URL.revokeObjectURL(url); blobUrls.current.delete(url); }
                return;
            }
            if (Object.keys(updates).length) setVoiceDataMap(prev => ({ ...updates, ...prev }));
        })();
        return () => { cancelled = true; };
    }, [messages, groupId]); // eslint-disable-line react-hooks/exhaustive-deps

    // 切群、离开页面：停播、清排队、释放音频地址。
    useEffect(() => {
        const urls = blobUrls.current;
        return () => {
            queueRef.current?.cancel();
            if (audioRef.current) stopVoiceAudio(audioRef.current);
            urls.forEach(url => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } });
            urls.clear();
            checkedEmpty.current.clear();
            failed.current.clear();
            setVoiceDataMap({});
            setPlayingMsgId(null);
        };
    }, [groupId]);

    return useMemo(() => ({ voiceDataMap, voiceLoading, playingMsgId, onPlayVoice, discardVoice }), [voiceDataMap, voiceLoading, playingMsgId, onPlayVoice, discardVoice]);
}
