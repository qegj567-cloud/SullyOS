import SettingsSelect from '../components/settings/SettingsSelect';
import { CafePetDesigner } from '../components/bank/CafePetDesigner';
import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import {
    AppID,
    type BankFullState,
    type BankTransaction,
    type ShopStaff,
    type DollhouseState,
} from '../types';
import { isExpense, parseLedgerAmount } from '../utils/bankLedger';
import { getLocalDateKey } from '../utils/localDate';
import { sumMoney, roundMoney } from '../utils/format';
import { useLocalDateKey } from '../hooks/useLocalDateKey';
import { useGeneration } from '../hooks/useGeneration';
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { trackEvent } from '../utils/analytics';
import { ContextBuilder } from '../utils/context';
import { loadCharacterContextMessages } from '../utils/chatContextRange';
import { dialogueMaxTokens, resolveDialogueApi } from '../utils/characterApi';
import { injectMemoryPalace } from '../utils/memoryPalace/pipeline';
import { safeFetchJson, extractContent } from '../utils/safeApi';
import { useCropPicker } from '../components/os/ImageCropDialog';
import { blobToDataUrl, isBlobRef } from '../utils/blobRef';
import Modal from '../components/os/Modal';
import TokenImg from '../components/os/TokenImg';
import { Cake, ChartBar, ClipboardText, Storefront, CaretLeft, Plus } from '@phosphor-icons/react';
import BankAnalytics from '../components/bank/BankAnalytics';
import BankGameMenu, { hirePrice } from '../components/bank/BankGameMenu';
import BankPatisserieStudio from '../components/bank/BankPatisserieStudio';
import CafeLoungeView from '../components/bank/CafeLoungeView';
import {
    DEFAULT_POSTER_THEME,
    posterStyle,
    StaffPortrait,
    ThermalReceiptToast,
} from '../components/bank/CafePosterTheme';
import { initialBankState, migrateBankStateToV3, defaultMochi } from '../utils/bank/bankMigration';
import {
    buildReceiptReaction,
    depositGoal,
    openCafeDay,
    relationKey,
    weatherNames,
} from '../utils/bank/cafeWeatherAndZine';
import { cafeRank, serveCreation } from '../utils/bank/cafeRecipeEngine';
import { dailyReceiptReward, resolveShiftChoice, shiftDecisionReward } from '../utils/bank/cafeShift';
import { deliverShiftCard, pendingShiftOwners } from '../utils/bank/cafeShiftCards';
import {
    buildGuestbookPrompt,
    guestbookRefreshCost,
    maxGuestbookEntries,
    parseGuestbookResponse,
    pickGuestbookVisitor,
    summarizeRecentChatForGuestbook,
} from '../utils/bank/cafeGuestbook';

const tabs = [
    ['game', '茶席', Storefront],
    ['studio', '料理台', Cake],
    ['manage', '店务', ClipboardText],
    ['report', '账本', ChartBar],
] as const;
type Tab = (typeof tabs)[number][0];

export default function BankApp() {
    const { closeApp, characters, addToast, apiConfig, userProfile } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const today = useLocalDateKey();
    const [state, setState] = useState(() => initialBankState(today));
    const [transactions, setTransactions] = useState<BankTransaction[]>([]);
    const txRef = useRef<BankTransaction[]>([]);
    const charsRef = useRef(characters);
    charsRef.current = characters;
    const [dollhouse, setDollhouse] = useState<DollhouseState>({ rooms: [], activeRoomId: null });
    const [activeTab, setActiveTab] = useState<Tab>('game');
    const [staffRoom, setStaffRoom] = useState(false);
    const [orderId, setOrderId] = useState('');
    const [serving, setServing] = useState<{ orderId: string; dishId: string }>();
    const [category, setCategory] = useState<'cake' | 'drink' | 'coffee'>('cake');
    useAppShortcut(AppID.Bank, (intent) => {
        setOrderId(''); setServing(undefined); setStaffRoom(false);
        setActiveTab(tabs.find((t) => t[0] === intent.entryId)?.[0] || 'game');
    });
    const [ready, setReady] = useState(false);
    const [error, setError] = useState(false);
    const [retry, setRetry] = useState(0);
    const [cardFailed, setCardFailed] = useState(false);
    const [cardRetry, setCardRetry] = useState(0);
    const txBusy = useRef(false);
    const [receipt, setReceipt] = useState<{ note: string; message: string; bonus: number } | null>(null);
    const alive = useRef(false);
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    function serial<T>(work: () => Promise<T>): Promise<T> {
        const run = async (): Promise<T> =>
            navigator.locks ? await navigator.locks.request('sully-bank-cafe', work) : await work();
        const job = queue.current.then(run, run);
        queue.current = job.catch(() => {});
        return job;
    }
    useEffect(() => {
        alive.current = true;
        let live = true;
        setReady(false);
        setError(false);
        void serial(async () => {
            const [saved, txs, oldRoom] = await Promise.all([
                DB.getBankState(),
                DB.getAllTransactions(),
                DB.getBankDollhouse(),
            ]);
            if (!live) return;
            const room = oldRoom || saved?.shop?.dollhouse;
            if (!oldRoom && room) await DB.saveBankDollhouse(room);
            const migrated = migrateBankStateToV3(saved, charsRef.current, today);
            const next = openCafeDay(migrated, txs, charsRef.current, today, Date.now());
            next.todaySpent = sumMoney(
                txs.filter((t) => t.dateStr === today && isExpense(t)).map((t) => t.amount),
            );
            await DB.saveBankState(next);
            if (!live) return;
            if (room) setDollhouse(room);
            txRef.current = txs.sort((a, b) => b.timestamp - a.timestamp);
            setTransactions(txRef.current);
            setState(next);
            setReady(true);
            trackEvent('存钱罐开店结果', { 结果: '就绪' });
        }).catch(() => {
            if (live) {
                setError(true);
                trackEvent('存钱罐开店结果', { 结果: '读写失败' });
            }
        });
        return () => {
            live = false;
            alive.current = false;
        };
    }, [today, retry]);
    /** whenClosed：已付费的生成结果在离开店铺后仍要落库。 */
    async function update(fn: (p: BankFullState) => BankFullState, whenClosed = false) {
        return serial(async () => {
            if (!alive.current && !whenClosed) throw new Error('店铺已关闭');
            const saved = await DB.getBankState();
            if (!saved?.shop.patisserieStudio) throw new Error('请重新打开店铺');
            const next = fn(saved);
            if (next !== saved) await DB.saveBankState(next);
            if (alive.current) setState(next);
            return next;
        }).catch((e) => {
            if (alive.current && !whenClosed) addToast('店铺保存失败，请重试', 'error');
            throw e;
        });
    }
    const [showAddTxModal, setShowAddTxModal] = useState(false);
    const [showGoalModal, setShowGoalModal] = useState(false);
    const [showTutorial, setShowTutorial] = useState(false);
    const [showStaffEdit, setShowStaffEdit] = useState(false);

    // Forms
    const [txAmount, setTxAmount] = useState('');
    const [txNote, setTxNote] = useState('');
    const [txType, setTxType] = useState<'expense' | 'income'>('expense');
    const [goalName, setGoalName] = useState('');
    const [goalTarget, setGoalTarget] = useState('');

    // Staff Edit Form
    const [editingStaff, setEditingStaff] = useState<ShopStaff | null>(null);

    const owners = new Set(characters.map((char) => char.id));
    const pendingCards = (state.shop.patisserieStudio?.dailyZines || [])
        .filter(
            (issue) =>
                issue.dateStr < today ||
                !issue.shift?.choices?.length ||
                issue.shift.chosenIndex !== undefined,
        )
        .flatMap((issue) => pendingShiftOwners(issue, owners).map((owner) => ({ issue, owner })));
    const pendingKey = JSON.stringify(pendingCards.map(({ issue, owner }) => [issue.id, owner]));
    useEffect(() => {
        if (!ready) return;
        let live = true;
        setCardFailed(false);
        void (async () => {
            for (const { issue, owner } of pendingCards) {
                if (!live) return;
                await deliverShiftCard(issue, owner);
                if (!live) return;
                await update((p) => {
                    const studio = p.shop.patisserieStudio!;
                    const dailyZines = studio.dailyZines?.map((z) => z.id === issue.id && z.shift
                        ? { ...z, shift: { ...z.shift, deliveredCharIds: [...new Set([...(z.shift.deliveredCharIds || []), owner])] } }
                        : z);
                    return { ...p, shop: { ...p.shop, patisserieStudio: { ...studio, dailyZines } } };
                });
            }
        })().catch(() => { if (live) setCardFailed(true); });
        return () => { live = false; };
    }, [ready, pendingKey, cardRetry]);

    const handleAddTransaction = async () => {
        if (txBusy.current) return;
        txBusy.current = true;
        let recorded = false;
        try {
            const amount = parseLedgerAmount(txAmount);
            if (amount === null || !txNote.trim()) {
                addToast('请填写大于零的金额（最多两位小数）和内容', 'error');
                return;
            }

            const today = getLocalDateKey();

            const newTx: BankTransaction = {
                id: `tx-${Date.now()}`,
                type: txType,
                amount,
                category: 'general',
                note: txNote,
                timestamp: Date.now(),
                dateStr: today,
            };

            await DB.saveTransaction(newTx);
            recorded = true;
            trackEvent('记一笔账');

            txRef.current = [newTx, ...txRef.current];
            setTransactions(txRef.current);
            setShowAddTxModal(false);
            setTxAmount('');
            setTxNote('');
            let bonus = 0;
            await update((prev) => {
                const next = openCafeDay(prev, txRef.current, charsRef.current, today, Date.now());
                bonus = prev.shop.patisserieStudio?.rewardDate !== today && next.shop.patisserieStudio?.rewardDate === today ? dailyReceiptReward : 0;
                return {
                    ...next,
                    todaySpent: roundMoney(prev.todaySpent + (txType === 'expense' ? amount : 0)),
                };
            });
            setReceipt({ note: newTx.note, message: buildReceiptReaction(newTx), bonus });
            trackEvent('存钱罐小票结果', { 结果: '已出小票' });
        } catch {
            trackEvent('存钱罐小票结果', { 结果: recorded ? '店务保存失败' : '流水保存失败' });
            addToast(recorded ? '流水已保存，小店回执未完成。' : '流水保存失败，请重试。', 'error');
        } finally {
            txBusy.current = false;
        }
    };
    const handleDeleteTransaction = async (id: string) => {
        const tx = transactions.find((t) => t.id === id);
        if (!tx) return;
        const confirmed = await requestConfirm({
            title: '删除此账目？',
            message: `确定删除「${tx.note || '未备注'}」（${state.config.currencySymbol}${tx.amount}）吗？删除后无法恢复。`,
            confirmText: '删除',
            variant: 'danger',
        });
        if (!confirmed) return;
        await DB.deleteTransaction(id);
        trackEvent('删除一笔账');

        txRef.current = txRef.current.filter((t) => t.id !== id);
        setTransactions(txRef.current);
        await update((p) => ({
            ...openCafeDay(p, txRef.current, charsRef.current, today, Date.now()),
            todaySpent:
                tx.dateStr === today && isExpense(tx)
                    ? Math.max(0, roundMoney(p.todaySpent - tx.amount))
                    : p.todaySpent,
        }));
        addToast('记录已删除', 'success');
    };
    const handleAddGoal = async () => {
        const target = parseLedgerAmount(goalTarget);
        if (!goalName.trim() || target === null) return addToast('请填写心愿和有效金额', 'error');
        await update((p) => ({
            ...p,
            goals: [
                ...p.goals,
                {
                    id: crypto.randomUUID(),
                    name: goalName.trim(),
                    targetAmount: target,
                    currentAmount: 0,
                    isCompleted: false,
                    icon: '🎁',
                },
            ],
        }));
        trackEvent('新增一个存钱心愿');
        setShowGoalModal(false);
        setGoalName('');
        setGoalTarget('');
    };
    const handleSaveStaff = async () => {
        if (!editingStaff?.name.trim()) return;
        await update((p) => ({
            ...p,
            shop: {
                ...p.shop,
                staff: p.shop.staff.map((s) =>
                    s.id === editingStaff.id
                        ? {
                              ...s,
                              name: editingStaff.name.trim(),
                              personality: editingStaff.personality,
                              ownerCharId: editingStaff.inHouseCat ? s.ownerCharId : editingStaff.ownerCharId,
                              belongsToPlayer: editingStaff.belongsToPlayer,
                              isPet: !!(s.inHouseCat || editingStaff.ownerCharId || editingStaff.belongsToPlayer || s.isPet),
                              ...(!s.inHouseCat && !s.recruitRarity ? {
                                  avatar: editingStaff.avatar, showMochi: editingStaff.showMochi, mochiConfig: editingStaff.mochiConfig,
                              } : {}),
                          }
                        : s,
                ),
            },
        }));
        setShowStaffEdit(false);
    };
    const staffImageTargetRef = useRef<string | null>(null);
    const staffImagePicker = useCropPicker('店员头像', async blob => {
        const avatar = await blobToDataUrl(blob);
        setEditingStaff((prev) => (prev && prev.id === staffImageTargetRef.current ? { ...prev, avatar, showMochi: false } : prev));
    });
    const studio = state.shop.patisserieStudio;
    const layout = studio?.layoutMode || 'editorial';
    const toggleLayout = async () => {
        const next = layout === 'editorial' ? 'collage' : 'editorial';
        await update((p) => ({
            ...p,
            shop: { ...p.shop, patisserieStudio: { ...p.shop.patisserieStudio!, layoutMode: next } },
        }));
        trackEvent('切换甜品台排版模式', { mode: next });
    };
    async function handleResolveShift(dateStr: string, choiceIndex: number) {
        let resolved = false;
        await update((p) => {
            const next = resolveShiftChoice(p, dateStr, choiceIndex);
            resolved = next !== p;
            return next;
        });
        if (resolved) {
            trackEvent('拍板团子值班手记');
            addToast(`店长已拍板！今日值班手记定稿，领到 ${shiftDecisionReward} 甜点币`, 'success');
        }
    }
    const guestbookGeneration = useGeneration('bank:guestbook', { onSettled: outcome => {
        // 可能是离开前发起的那一轮，界面要重新读
        if (outcome === 'done') void serial(async () => {
            const saved = await DB.getBankState();
            if (saved && alive.current) setState(saved);
        }).catch(error => console.warn('[bank] 店铺刷新失败', error));
    } });
    async function handleRefreshGuestbook(preferredCharId?: string) {
        if (guestbookGeneration.running) return;
        if (state.shop.actionPoints < guestbookRefreshCost) {
            addToast(`甜点币不足（需 ${guestbookRefreshCost} 币），先去茶席出餐或记一笔账吧`, 'error');
            return;
        }
        const visitor = pickGuestbookVisitor(
            characters,
            state.shop.activeVisitor?.charId,
            preferredCharId,
        );
        if (!visitor) {
            addToast('请先创建至少一位角色再来邀请串门', 'error');
            return;
        }
        await guestbookGeneration.run('AI 生成客评中', async gen => {
            const char = structuredClone(visitor);
            const api = resolveDialogueApi(apiConfig, char);
            if (!api.baseUrl || !api.model) throw new Error('请先配置角色对话 API');
            await gen.wait(injectMemoryPalace(char));
            const recentMessages = await loadCharacterContextMessages(char);
            const chatSnippet = summarizeRecentChatForGuestbook(recentMessages);
            const curStudio = state.shop.patisserieStudio;
            const todayIssue = curStudio?.dailyZines?.[0];
            const weatherLabel =
                weatherNames[todayIssue?.weather as keyof typeof weatherNames] || '晴朗';
            const rank = cafeRank(state.shop);
            const allStaff = state.shop.staff.map(s => s.name);
            const ownedStaff = state.shop.staff
                .filter((s) => s.ownerCharId === char.id)
                .map((s) => s.name);
            const menuNames = (curStudio?.savedCreations || []).map((d) => d.name);

            const prompt = buildGuestbookPrompt({
                userName: userProfile.name || '店长',
                shopName: state.shop.shopName,
                weatherLabel,
                rankTitle: `Lv.${rank.level} ${rank.title}`,
                visitor: char,
                ownedStaffNames: ownedStaff,
                allStaffNames: [...new Set(allStaff)],
                menuNames,
                todayShift: todayIssue?.shift,
                chatSnippet,
                previousGuestbook: state.shop.guestbook || [],
            });

            const messages = await ContextBuilder.buildCharacterRequest(
                { char, user: userProfile, scene: 'apps.bank', includeDetailedMemories: true },
                [{ role: 'user', content: prompt }],
            );
            const result = await safeFetchJson(
                api.baseUrl.replace(/\/+$/, '') + '/chat/completions',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: 'Bearer ' + api.apiKey,
                    },
                    body: JSON.stringify({
                        model: api.model,
                        messages,
                        max_tokens: Math.max(800, dialogueMaxTokens(api)),
                        stream: api.stream ?? false,
                    }),
                    signal: gen.signal,
                },
                0,
                0,
                {
                    appId: 'bank',
                    appName: '存钱罐',
                    charId: char.id,
                    charName: char.name,
                    purpose: '咖啡馆访客留言',
                },
            );
            const rawReply = extractContent(result);
            if (typeof rawReply !== 'string' || !rawReply.trim()) {
                throw new Error('未收到留言正文，甜点币未扣除');
            }
            const newEntries = parseGuestbookResponse(rawReply, char);
            gen.commit();
            let committed = false;
            await update((p) => {
                if (p.shop.actionPoints < guestbookRefreshCost) return p;
                committed = true;
                const charEntry = newEntries.find((e) => e.isChar);
                return {
                    ...p,
                    shop: {
                        ...p.shop,
                        actionPoints: Math.max(0, p.shop.actionPoints - guestbookRefreshCost),
                        guestbook: [...newEntries, ...(p.shop.guestbook || [])].slice(
                            0,
                            maxGuestbookEntries,
                        ),
                        activeVisitor: {
                            charId: char.id,
                            message: charEntry?.content || newEntries[0].content,
                            timestamp: Date.now(),
                        },
                    },
                };
            }, true);
            if (!committed) throw new Error('甜点币不足，本次留言未保存');
            trackEvent('手动刷新店铺情报志');
            addToast(`${char.name}与客人们在留言簿留下了新反应！`, 'success');

            // 留言存好才写私聊，私聊里不会出现留言簿上没有的话。写不进去不影响留言。
            const own = newEntries.find((e) => e.isChar && e.charId);
            if (own) {
                try {
                    const systemMessageId = await DB.saveMessage({
                        charId: own.charId!,
                        role: 'system',
                        type: 'text',
                        content: `[系统: ${own.authorName} 拜访了${userProfile.name || '店长'}的记账App咖啡馆，并表示："${own.content}"]`,
                    });
                    await update((p) => ({
                        ...p,
                        shop: {
                            ...p.shop,
                            guestbook: (p.shop.guestbook || []).map((g) => g.id === own.id ? { ...g, systemMessageId } : g),
                        },
                    }), true);
                } catch (error) {
                    console.warn('[bank] 串门留言写入私聊失败', error);
                }
            }
        });
    }
    async function handleDeleteGuestbookEntry(entryId: string) {
        const entry = (state.shop.guestbook || []).find((g) => g.id === entryId);
        if (!entry) return;
        const confirmed = await requestConfirm({
            title: '撕下这条留言？',
            message: `确定从门廊留言簿移除「${entry.authorName}」的这条留言吗？`,
            confirmText: '删除',
            variant: 'danger',
        });
        if (!confirmed) return;
        if (entry.systemMessageId) {
            await DB.deleteMessage(entry.systemMessageId).catch(() => {});
        }
        await update((p) => ({
            ...p,
            shop: {
                ...p.shop,
                guestbook: (p.shop.guestbook || []).filter((g) => g.id !== entryId),
            },
        }));
        addToast('留言已移除', 'info');
    }
    const confirmRemoval = (title: string, message: string) =>
        requestConfirm({ title, message, confirmText: '确认', variant: 'danger' });
    return (
        <div
            className="bank-cafe"
            data-android={Capacitor.getPlatform() === 'android' || undefined}
            data-theme={studio?.posterTheme || DEFAULT_POSTER_THEME}
            data-tab={activeTab}
            data-pet-scene={{game:"在咖啡馆照看店铺",studio:"在料理台做甜点",manage:"在处理店务",report:"在看账本"}[activeTab]}
            data-layout={layout}
            style={posterStyle(studio?.posterTheme)}
        >
            {/* 深底顶栏换白字：夜场票根全程深底，深蓝毛毡只有料理台是浅底 */}
            <header className="cafe-head" data-statusbar-tone={studio?.posterTheme === 'band' || (studio?.posterTheme === 'felt' && activeTab !== 'studio') ? 'light' : undefined}>
                <button className="cafe-back" onClick={() => activeTab === 'manage' && staffRoom ? setStaffRoom(false) : closeApp()} aria-label={activeTab === 'manage' && staffRoom ? '返回店务' : '返回桌面'}>
                    <CaretLeft size={18} weight="bold" />返回
                </button>
                <strong>{state.shop.shopName}</strong>
                <small>{state.shop.actionPoints} 甜点币</small>
                <button
                    className="cafe-btn"
                    aria-label="玩法说明"
                    onClick={() => {
                        setShowTutorial(true);
                        trackEvent('打开玩法说明');
                    }}
                >
                    ?
                </button>
                <button
                    className="cafe-btn"
                    disabled={!ready}
                    onClick={() => {
                        setShowAddTxModal(true);
                        trackEvent('打开记一笔弹窗');
                    }}
                >
                    <Plus className="inline" /> 记账
                </button>
            </header>
            {!ready ? (
                <div className="cafe-sheet">
                    {error ? (
                        <button onClick={() => setRetry((v) => v + 1)}>读取失败，重新打开店铺</button>
                    ) : (
                        '正在摆好茶席…'
                    )}
                </div>
            ) : (
                <>
                    {activeTab === 'game' && (
                        <CafeLoungeView
                            shop={state.shop}
                            characters={characters}
                            currencySymbol={state.config.currencySymbol}
                            serving={serving}
                            onCook={(cat, order) => {
                                setCategory(cat);
                                setOrderId(order?.id || ''); setServing(undefined);
                                setActiveTab('studio');
                            }}
                            onServe={async (id, dish, m) => {
                                let served = false;
                                await update((p) => {
                                    const item = p.shop.patisserieStudio?.savedCreations.find(
                                        (d) => d.id === dish.id,
                                    );
                                    if (!item) return p;
                                    const shop = serveCreation(
                                        p.shop,
                                        id,
                                        item,
                                        m.categories[item.category],
                                        Date.now(),
                                    );
                                    served = shop !== p.shop;
                                    return served ? { ...p, shop } : p;
                                });
                                if (served)
                                    trackEvent('完成甜品台客人点单', {
                                        category: dish.category,
                                        matched:
                                            studio?.orders?.find((o) => o.id === id)?.category ===
                                            dish.category
                                                ? 'yes'
                                                : 'partial',
                                    });
                            }}
                            onResolveShift={handleResolveShift}
                            onRefreshGuestbook={handleRefreshGuestbook}
                            guestbookGeneration={guestbookGeneration}
                            onDeleteGuestbook={handleDeleteGuestbookEntry}
                            onDeleteIssue={async (id) => {
                                if (
                                    !(await confirmRemoval(
                                        '删除此往期手记？',
                                        '删除后将从往期值班手账中移除。',
                                    ))
                                )
                                    return;
                                await update((p) => {
                                    const s = p.shop.patisserieStudio!;
                                    return {
                                        ...p,
                                        shop: {
                                            ...p.shop,
                                            patisserieStudio: {
                                                ...s,
                                                dailyZines: s.dailyZines?.filter(
                                                    (z) => z.id !== id || z.dateStr === today,
                                                ),
                                            },
                                        },
                                    };
                                });
                            }}
                            onStar={async (id) => {
                                await update((p) => {
                                    const s = p.shop.patisserieStudio!;
                                    const items = s.dailyZines || [];
                                    if (
                                        items.filter((z) => z.starred).length >= 50 &&
                                        !items.find((z) => z.id === id)?.starred
                                    ) {
                                        addToast('星标已满 50 期', 'info');
                                        return p;
                                    }
                                    return {
                                        ...p,
                                        shop: {
                                            ...p.shop,
                                            patisserieStudio: {
                                                ...s,
                                                dailyZines: items.map((z) =>
                                                    z.id === id ? { ...z, starred: !z.starred } : z,
                                                ),
                                            },
                                        },
                                    };
                                });
                            }}
                        />
                    )}
                    {activeTab === 'studio' && (
                        <BankPatisserieStudio characters={characters}
                            shopState={state.shop}
                            initialCategory={category}
                            orderLabel={studio?.orders?.find(o => o.id === orderId && !o.fulfilled)?.hintLabel}
                            onOpenLounge={(dish) => {
                                const pending = studio?.orders?.filter(o => !o.fulfilled) || [];
                                const target = pending.find(o => o.id === orderId) || pending.find(o => o.category === dish?.category) || pending[0];
                                setServing(dish && target ? { orderId: target.id, dishId: dish.id } : undefined);
                                setOrderId(''); setActiveTab('game');
                            }}
                            currencySymbol={state.config.currencySymbol}
                            onUpdateShop={async (fn) => {
                                await update((p) => ({ ...p, shop: fn(p.shop) }));
                            }}
                            onRequestConfirm={requestConfirm}
                            onToast={addToast}
                            onTrackEvent={trackEvent}
                        />
                    )}
                    {activeTab === 'report' && (
                        <main className="flex-1 overflow-y-auto" style={{ background: 'var(--paper)' }}>
                            <BankAnalytics
                                transactions={transactions}
                                goals={state.goals}
                                currency={state.config.currencySymbol}
                                onDeleteTx={handleDeleteTransaction}
                                apiConfig={apiConfig}
                                dailyBudget={state.config.dailyBudget}
                            />
                        </main>
                    )}
                    {activeTab === 'manage' && (
                        <BankGameMenu room={staffRoom} onRoom={setStaffRoom}
                            state={state}
                            characters={characters}
                            dollhouse={dollhouse}
                            onUpdate={(fn) =>
                                update((p) => {
                                    const next = fn(p);
                                    return next.config.dailyBudget !== p.config.dailyBudget
                                        ? openCafeDay(
                                              next,
                                              txRef.current,
                                              charsRef.current,
                                              today,
                                              Date.now(),
                                          )
                                        : next;
                                })
                            }
                            onToast={(m) => addToast(m, 'info')}
                            onEvent={trackEvent}
                            onLayout={toggleLayout}
                            onAddGoal={() => {
                                setShowGoalModal(true);
                                trackEvent('打开新增心愿弹窗');
                            }}
                            onDeleteGoal={async (id) => {
                                if (await confirmRemoval('删除存钱心愿？', '此心愿罐删除后无法恢复。'))
                                    await update((p) => ({
                                        ...p,
                                        goals: p.goals.filter((g) => g.id !== id),
                                    }));
                            }}
                            onDeposit={async (id, n) => {
                                let saved = false;
                                await update((p) => {
                                    const next = depositGoal(p, id, n, 'manualSaved', Date.now());
                                    saved = next !== p;
                                    return next;
                                });
                                if (saved) trackEvent('手动存入心愿进度');
                            }}
                            onEdit={(s) => {
                                setEditingStaff({ ...s });
                                setShowStaffEdit(true);
                            }}
                            onFeed={async (id) => {
                                let fed = false;
                                await update((p) => {
                                    if (p.shop.actionPoints < 20 || !p.shop.staff.some((s) => s.id === id))
                                        return p;
                                    const s = p.shop.patisserieStudio!;
                                    const relations = { ...s.petRelations };
                                    for (const other of p.shop.staff.filter((w) => w.id !== id)) {
                                        const k = relationKey(id, other.id);
                                        relations[k] = Math.min(100, (relations[k] || 0) + 8);
                                    }
                                    fed = true;
                                    return {
                                        ...p,
                                        shop: {
                                            ...p.shop,
                                            staff: p.shop.staff.map((w) =>
                                                w.id === id ? { ...w, fatigue: 0 } : w,
                                            ),
                                            actionPoints: p.shop.actionPoints - 20,
                                            patisserieStudio: { ...s, petRelations: relations },
                                        },
                                    };
                                });
                                if (fed) {
                                    trackEvent('投喂团子店员');
                                    addToast('茶点吃完，精力已满', 'success');
                                }
                            }}
                            onHire={async (staff) => {
                                let hired = false;
                                await update((p) => {
                                    const price = hirePrice(p);
                                    const studio = p.shop.patisserieStudio!;
                                    const application = studio.recruitment;
                                    if (!Number.isFinite(price) || p.shop.actionPoints < price || p.shop.staff.some((s) => s.id === staff.id)) return p;
                                    if (
                                        staff.recruitRarity &&
                                        (!application ||
                                            application.signed ||
                                            application.date !== (studio.openingDate || getLocalDateKey()) ||
                                            staff.id !== 'application-' + application.date)
                                    )
                                        return p;
                                    hired = true;
                                    return {
                                        ...p,
                                        shop: {
                                            ...p.shop,
                                            actionPoints: p.shop.actionPoints - price,
                                            patisserieStudio: {
                                                ...p.shop.patisserieStudio!,
                                                ...(staff.recruitRarity && application ? { recruitment: { ...application, signed: true } } : {}),
                                                staffSlots: Math.max(
                                                    p.shop.patisserieStudio?.staffSlots || 1,
                                                    p.shop.staff.length + 1,
                                                ),
                                            },
                                            staff: [...p.shop.staff, staff],
                                        },
                                    };
                                });
                                if (hired) {
                                    trackEvent('雇一个新店员');
                                    addToast(staff.name + ' 已签入排班表', 'success');
                                } else addToast('岗位、余额或应聘信已变化，请查看最新排班表', 'info');
                            }}
                            onFire={async (id) => {
                                if (
                                    !(await confirmRemoval(
                                        '解雇店员？',
                                        '档案会保留在离职员工中，可随时复聘。',
                                    ))
                                )
                                    return;
                                await update((p) => {
                                    const member = p.shop.staff.find((s) => s.id === id);
                                    return member
                                        ? {
                                              ...p,
                                              shop: {
                                                  ...p.shop,
                                                  staff: p.shop.staff.filter((s) => s.id !== id),
                                              },
                                              firedStaff: [...(p.firedStaff || []), member],
                                          }
                                        : p;
                                });
                                trackEvent('解雇店员');
                            }}
                            onRehire={async (id) => {
                                await update((p) => {
                                    const member = p.firedStaff?.find((s) => s.id === id);
                                    const cost = hirePrice(p);
                                    return member && p.shop.actionPoints >= cost
                                        ? {
                                              ...p,
                                              shop: {
                                                  ...p.shop,
                                                  actionPoints: p.shop.actionPoints - cost,
                                                  patisserieStudio: {
                                                      ...p.shop.patisserieStudio!,
                                                      staffSlots: Math.max(
                                                          p.shop.patisserieStudio?.staffSlots || 1,
                                                          p.shop.staff.length + 1,
                                                      ),
                                                  },
                                                  staff: [...p.shop.staff, { ...member, fatigue: 0 }],
                                              },
                                              firedStaff: p.firedStaff?.filter((s) => s.id !== id),
                                          }
                                        : p;
                                });
                            }}
                            onDeleteStaff={async (id) => {
                                if (await confirmRemoval('彻底删除前员工？', '删除后无法重新入职。'))
                                    await update((p) => ({
                                        ...p,
                                        firedStaff: p.firedStaff?.filter((s) => s.id !== id),
                                    }));
                            }}
                        />
                    )}
                </>
            )}
            {cardFailed && <button className="cafe-btn" onClick={() => setCardRetry((n) => n + 1)}>值班手记投递未完成 · 重试</button>}
            <nav className="cafe-nav">
                {tabs.map(([id, label, Icon]) => (
                    <button
                        key={id}
                        aria-current={id === activeTab ? 'page' : undefined}
                        onClick={() => {
                            if (id !== activeTab) { setStaffRoom(false); setOrderId(''); setServing(undefined); }
                            setActiveTab(id);
                            trackEvent('切换记账 App 底部标签', { tab: id });
                        }}
                    >
                        <Icon size={20} weight={id === activeTab ? 'fill' : 'regular'} />
                        {label}
                    </button>
                ))}
            </nav>
            {receipt && <ThermalReceiptToast {...receipt} onClose={() => setReceipt(null)} />}
            {/* Premium Modals */}
            <Modal
                isOpen={showAddTxModal}
                title="记一笔"
                onClose={() => setShowAddTxModal(false)}
                footer={
                    <button
                        onClick={handleAddTransaction}
                        className="w-full py-4 bg-gradient-to-r from-[#FF8A65] to-[#FF7043] text-white font-bold rounded-2xl shadow-lg hover:shadow-xl active:scale-[0.98] transition-all text-base"
                    >
                        确认入账
                    </button>
                }
            >
                <div className="space-y-5">
                    <div className="cafe-picker-field">
                        类型{' '}
                        <SettingsSelect label="收支类型" value={txType}
                                options={[{value:'expense', label:'支出'}, {value:'income', label:'收入'}]} onChange={v => setTxType(v as 'expense' | 'income')} />
                    </div>
                    <div>
                        <label className="text-xs font-bold text-[#A1887F] uppercase tracking-wider mb-2 block">
                            金额
                        </label>
                        <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#A1887F] text-lg font-bold">
                                {state.config.currencySymbol}
                            </span>
                            <input
                                type="number"
                                value={txAmount}
                                onChange={(e) => setTxAmount(e.target.value)}
                                className="w-full bg-[#FDF6E3] border-2 border-[#E8DCC8] rounded-2xl pl-10 pr-4 py-4 text-2xl font-black text-[#5D4037] focus:border-[#FF7043] outline-none transition-colors"
                                placeholder="0.00"
                            />
                        </div>
                    </div>
                    <div>
                        <label className="text-xs font-bold text-[#A1887F] uppercase tracking-wider mb-2 block">
                            备注
                        </label>
                        <input
                            value={txNote}
                            onChange={(e) => setTxNote(e.target.value)}
                            className="w-full bg-[#FDF6E3] border-2 border-[#E8DCC8] rounded-2xl px-4 py-4 text-base font-medium text-[#5D4037] focus:border-[#FF7043] outline-none transition-colors"
                            placeholder={txType === 'income' ? '收入来源（工资 / 奖金…）' : '支出内容'}
                        />
                    </div>
                </div>
            </Modal>

            <Modal
                isOpen={showGoalModal}
                title="新目标"
                onClose={() => setShowGoalModal(false)}
                footer={
                    <button
                        onClick={handleAddGoal}
                        className="w-full py-4 bg-gradient-to-r from-[#66BB6A] to-[#43A047] text-white font-bold rounded-2xl shadow-lg hover:shadow-xl active:scale-[0.98] transition-all text-base"
                    >
                        添加目标
                    </button>
                }
            >
                <div className="space-y-5">
                    <div>
                        <label className="text-xs font-bold text-[#A1887F] uppercase tracking-wider mb-2 block">
                            目标名称
                        </label>
                        <input
                            value={goalName}
                            onChange={(e) => setGoalName(e.target.value)}
                            placeholder="例如: Nintendo Switch"
                            className="w-full bg-[#FDF6E3] border-2 border-[#E8DCC8] rounded-2xl px-4 py-4 text-base font-medium text-[#5D4037] focus:border-[#66BB6A] outline-none transition-colors"
                        />
                    </div>
                    <div>
                        <label className="text-xs font-bold text-[#A1887F] uppercase tracking-wider mb-2 block">
                            目标金额
                        </label>
                        <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#A1887F] text-lg font-bold">
                                {state.config.currencySymbol}
                            </span>
                            <input
                                type="number"
                                value={goalTarget}
                                onChange={(e) => setGoalTarget(e.target.value)}
                                placeholder="2000"
                                className="w-full bg-[#FDF6E3] border-2 border-[#E8DCC8] rounded-2xl pl-10 pr-4 py-4 text-2xl font-black text-[#5D4037] focus:border-[#66BB6A] outline-none transition-colors"
                            />
                        </div>
                    </div>
                </div>
            </Modal>

            {/* Staff Edit Modal */}
            <Modal
                isOpen={showStaffEdit}
                title="员工档案"
                onClose={() => {
                    setShowStaffEdit(false);
                    setEditingStaff(null);
                }}
                footer={
                    <button
                        onClick={handleSaveStaff}
                        className="w-full py-4 bg-gradient-to-r from-[#42A5F5] to-[#1E88E5] text-white font-bold rounded-2xl shadow-lg hover:shadow-xl active:scale-[0.98] transition-all text-base"
                    >
                        保存修改
                    </button>
                }
            >
                {editingStaff && (
                    <div className="space-y-5">
                        {editingStaff.inHouseCat && <p className="cafe-owner-label">所属角色 · 莎莉</p>}
                        {!editingStaff.inHouseCat && <div className="cafe-picker-field">店员归属
                            <SettingsSelect label="店员归属" value={editingStaff.ownerCharId || (editingStaff.belongsToPlayer ? '@player' : '')}
                                options={[{value: '', label: '咖啡店'}, {value: '@player', label: '我自己'}, ...characters.map(c => ({value: c.id, label: c.name}))]} onChange={id => setEditingStaff({...editingStaff, belongsToPlayer: id === '@player', ownerCharId: id && id !== '@player' ? id : undefined})} />
                            <small>归属从下一篇值班手记生效，参演角色会在私聊收到游戏卡。</small>
                        </div>}
                        {!editingStaff.inHouseCat && !editingStaff.recruitRarity && (
                            <div className="space-y-2 rounded-2xl bg-[#FFF6FA] p-3 border border-[#F5DCE6]">
                                <CafePetDesigner
                                    value={editingStaff.mochiConfig || defaultMochi}
                                    onChange={(config) =>
                                        setEditingStaff({
                                            ...editingStaff,
                                            mochiConfig: config,
                                            showMochi: true,
                                        })
                                    }
                                />
                                <div className="flex flex-wrap gap-2 pt-1">
                                    {editingStaff.avatar && (
                                        <button
                                            type="button"
                                            className="px-3 py-1.5 rounded-full text-xs font-bold bg-white text-[#6D4C41] border border-[#EAD4DE]"
                                            onClick={() =>
                                                setEditingStaff({ ...editingStaff, showMochi: false })
                                            }
                                        >
                                            切回上传头像
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                        <div className="flex items-center gap-4">
                            <div
                                className={`w-24 h-24 rounded-2xl bg-gradient-to-br from-[#FFF6FA] to-[#FDE8F0] border-2 border-[#F2D6E2] flex items-center justify-center text-5xl relative overflow-hidden shadow-inner ${
                                    !editingStaff.inHouseCat && !editingStaff.recruitRarity
                                        ? 'group cursor-pointer'
                                        : ''
                                }`}
                                onClick={() => {
                                    if (editingStaff.inHouseCat || editingStaff.recruitRarity) return;
                                    staffImageTargetRef.current = editingStaff.id;
                                    staffImagePicker.open();
                                }}
                            >
                                {/* 店员头像可能是图床直链 / base64 / blobref 令牌，三种都算图；其余当团子立绘显示。 */}
                                {!editingStaff.inHouseCat &&
                                !editingStaff.recruitRarity &&
                                !editingStaff.showMochi &&
                                (editingStaff.avatar.startsWith('http') ||
                                    editingStaff.avatar.startsWith('data') ||
                                    isBlobRef(editingStaff.avatar)) ? (
                                    <TokenImg
                                        value={editingStaff.avatar}
                                        className="w-full h-full object-cover"
                                    />
                                ) : (
                                    <StaffPortrait staff={editingStaff} />
                                )}
                                {!editingStaff.inHouseCat && !editingStaff.recruitRarity && (
                                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                        <span className="text-white text-xs font-bold bg-black/40 px-2 py-1 rounded-lg">
                                            上传图
                                        </span>
                                    </div>
                                )}
                            </div>
                            <div className="flex-1 space-y-3">
                                <input
                                    value={editingStaff.name}
                                    onChange={(e) =>
                                        setEditingStaff({ ...editingStaff, name: e.target.value })
                                    }
                                    className="w-full font-bold text-xl bg-transparent border-b-2 border-[#E8DCC8] focus:border-[#EE6387] outline-none text-[#5D4037] pb-1"
                                    placeholder="姓名"
                                />
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="inline-flex items-center gap-1 text-xs text-white bg-gradient-to-r from-[#8D6E63] to-[#6D4C41] px-3 py-1 rounded-full font-bold">
                                        {editingStaff.role === 'manager'
                                            ? '经理'
                                            : editingStaff.role === 'chef'
                                              ? '主厨'
                                              : '服务员'}
                                    </span>
                                    {(editingStaff.inHouseCat || editingStaff.recruitRarity) && (
                                        <span className="inline-flex items-center gap-1 text-xs text-[#9E4462] bg-[#FCE7EF] border border-[#F3BBD0] px-2.5 py-1 rounded-full font-bold">
                                            {editingStaff.inHouseCat
                                                ? '镇店专属外观'
                                                : `${editingStaff.recruitRarity} 限定外观`}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                        <div>
                            <label className="text-xs font-bold text-[#A1887F] uppercase tracking-wider mb-2 block">
                                性格 / 备注
                            </label>
                            <input
                                value={editingStaff.personality || ''}
                                onChange={(e) =>
                                    setEditingStaff({ ...editingStaff, personality: e.target.value })
                                }
                                className="w-full bg-[#FDF6E3] border-2 border-[#E8DCC8] rounded-2xl px-4 py-3 text-sm text-[#5D4037] focus:border-[#42A5F5] outline-none transition-colors"
                                placeholder="懒洋洋的，喜欢晒太阳"
                            />
                        </div>
                    </div>
                )}
            </Modal>

            <Modal isOpen={showTutorial} title="小店营业手册" onClose={() => setShowTutorial(false)}>
                <div className="text-sm space-y-3 text-stone-800">
                    <p>
                        每天开张领 15 枚甜点币。在料理台逐层选料、给作品命名并上架，再回茶席选招牌给客人盖章。
                    </p>
                    <p>
                        当天有收入或支出就领 24 币。昨天的支出与小店参考预算决定今天的值班故事，你在茶席为团子的突发状况拍板收场可另领 {shiftDecisionReward} 币。参考预算内省下的钱自动存进第一只未完成的心愿罐。
                    </p>
                    <p>
                        茶席的「门廊留言簿」可花 {guestbookRefreshCost} 币请熟人角色来串门，和客人聊聊今天店里发生的事。在店务可换海报、排班和投喂。
                    </p>
                </div>
            </Modal>
            {staffImagePicker.element}
            {confirmDialog}
        </div>
    );
}
