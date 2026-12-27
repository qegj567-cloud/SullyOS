import { atelierGroups, prepareSignature, signatures } from './atelierRecipes';
import { parseLedgerAmount } from '../../utils/bankLedger';
import { cafeRank, evaluateCreationStats, partLocked, ingredientPackPrices, stamps } from '../../utils/bank/cafeRecipeEngine';
import React, { useEffect, useMemo, useState } from 'react';
import {
    Cake,
    Coffee,
    PintGlass,
    Shuffle,
    Trash,
    BookBookmark,
    X,
} from '@phosphor-icons/react';
import { BankMochiPetConfig, BankPatisserieCreation, BankShopState, DrinkCraftConfig } from '../../types';
import {
    PatisserieCategoryKey,
    PatisserieManifest,
    PatisserieSlotSpec,
    buildDefaultSelection,
    buildRandomSelection,
    getCachedPatisserieManifest,
    loadPatisserieManifest,
    paintSlots,
    partTint, selectedCakeColors,
    type CakeColors,
} from '../../utils/bankPatisseriePsd';
import {
    DRINK_PALETTE_PRESETS,
    ICE_OPTIONS,
    LATTE_ART_OPTIONS,
    SWEETNESS_OPTIONS,
    normalizeDrinkCraft,
    savedMix,
    type DrinkPalettePreset,
} from '../../utils/bank/cafeDrinkMix';
import { CafeDrinkGlass } from './CafeDrinkGlass';
import { CafeStirBar } from './CafeStirBar';
import {
    AtelierPartStrip,
    CAKE_COLOR_CHANNELS,
    CAKE_PRESET_STYLES,
    CAKE_SLOT_LABELS,
    buildCakePresetLayers,
} from './CakeGame';
import { PatisseriePartImage } from './PatisseriePartImage';
import { StaffPortrait, staffOwnerLabel } from './CafePosterTheme';
import { CakePartColors } from './CakePartColors';
import './cakeGame.css';

interface BankPatisserieStudioProps {
    shopState: BankShopState;
    characters?: readonly { id: string; name: string }[];
    initialCategory: PatisserieCategoryKey;
    onOpenLounge: (dish?: BankPatisserieCreation) => void;
    orderLabel?: string;
    currencySymbol: string;
    onUpdateShop: (updater: (prev: BankShopState) => BankShopState) => Promise<void>;
    onRequestConfirm: (opts: {
        title: string;
        message: string;
        confirmText?: string;
        variant?: 'danger' | 'warning';
    }) => Promise<boolean>;
    onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
    onTrackEvent?: (name: string, props?: Record<string, string>) => void;
}

const CATEGORY_META: Array<{
    key: PatisserieCategoryKey;
    title: string;
    defaultPrice: number;
    Icon: typeof Cake;
}> = [
    { key: 'cake', title: '圆鼓甜品', defaultPrice: 38, Icon: Cake },
    { key: 'drink', title: '微弧冰饮', defaultPrice: 28, Icon: PintGlass },
    { key: 'coffee', title: '黑猫咖啡', defaultPrice: 34, Icon: Coffee },
];

const DRINK_SLOT_LABELS: Record<string, string> = {
    drink_s00: '冰杯',
    drink_s01: '茶汤底',
    drink_s02: '分层带',
    drink_s03: '鲜果冰',
    drink_s04: '搅拌棒',
    drink_s05: '雪顶盖',
    drink_s06: '顶果',
    drink_s07: '杯盖',
    coffee_s00: '杯座',
    coffee_s01: '奶咖底',
    coffee_s02: '浓缩波',
    coffee_s03: '方冰',
    coffee_s04: '奶盖拉花',
    coffee_s05: '顶插片',
    coffee_s06: '黑猫杯罩',
};

type ActiveDrawer = null | 'pet' | 'menu';

export const BankPatisserieStudio: React.FC<BankPatisserieStudioProps> = ({
    shopState, characters = [],
    initialCategory = 'cake',
    orderLabel, onOpenLounge,
    currencySymbol,
    onUpdateShop,
    onRequestConfirm,
    onToast,
    onTrackEvent,
}) => {
    const [manifest, setManifest] = useState<PatisserieManifest | null>(() => getCachedPatisserieManifest());
    const [loadError, setLoadError] = useState<string | null>(null);
    const [activeCategory, setActiveCategory] = useState<PatisserieCategoryKey>(initialCategory);
    const [activeTabKey, setActiveTabKey] = useState<string>('presets');
    const [finishing, setFinishing] = useState<boolean>(false);
    const [saving, setSaving] = useState<boolean>(false);
    const [drawer, setDrawer] = useState<ActiveDrawer>(null);

    const [selections, setSelections] = useState<
        Record<PatisserieCategoryKey, Record<string, string | null>>
    >(() => {
        const init = getCachedPatisserieManifest();
        if (!init) return { cake: {}, drink: {}, coffee: {} };
        return {
            cake: buildDefaultSelection(init.categories.cake),
            drink: buildDefaultSelection(init.categories.drink),
            coffee: buildDefaultSelection(init.categories.coffee),
        };
    });
    const [mixAmounts, setMixAmounts] = useState<Record<PatisserieCategoryKey, number>>({
        cake: 0,
        drink: 0,
        coffee: 0,
    });
    const [drinkCrafts, setDrinkCrafts] = useState<Record<'drink' | 'coffee', DrinkCraftConfig>>({
        drink: {},
        coffee: {},
    });
    const [mixSession, setMixSession] = useState(0);
    const [lastChangedSlot, setLastChangedSlot] = useState<string | null>(null);
    const [recipeName, setRecipeName] = useState<string>('');
    const [cakeColors, setCakeColors] = useState<CakeColors>({});
    const [price, setPrice] = useState('');


    const studioState = shopState.patisserieStudio;
    const companion = shopState.staff.find(s => s.id === studioState?.companionStaffId)
        || shopState.staff.find(s => s.id === studioState?.dutyStaffId) || shopState.staff[0];
    const companionName = companion?.name || '店长';

    const savedCreations = studioState?.savedCreations || [];
    const packs = studioState?.unlockedPartPacks || [];
    const rank = cafeRank(shopState);

    useEffect(() => {
        let cancelled = false;
        loadPatisserieManifest()
            .then((data) => {
                if (cancelled) return;
                setManifest(data);
                setSelections({
                    cake: buildDefaultSelection(data.categories.cake),
                    drink: buildDefaultSelection(data.categories.drink),
                    coffee: buildDefaultSelection(data.categories.coffee),
                });
            })
            .catch((err) => {
                if (!cancelled) setLoadError(err?.message || '素材清单加载失败');
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const currentCatSpec = manifest?.categories[activeCategory] || null;
    const currentSelection = selections[activeCategory] || {};
    const currentMix = mixAmounts[activeCategory];
    const currentDrinkCraft = activeCategory !== 'cake' ? drinkCrafts[activeCategory] : undefined;

    const [subSlot, setSubSlot] = useState('');
    const [completed, setCompleted] = useState<{
        dish: BankPatisserieCreation;
        earned: string[];
        tags: string[];
    } | null>(null);
    useEffect(() => {
        setActiveCategory(initialCategory);
        setActiveTabKey('presets');
        setSubSlot('');
        setCompleted(null);
        setFinishing(false);
    }, [initialCategory]);
    const groups: Record<string, number[]> = atelierGroups[activeCategory];
    const groupSlots = (groups[activeTabKey] || []).flatMap(i =>
        currentCatSpec?.slots.filter(slot => slot.key === activeCategory + '_s' + String(i).padStart(2, '0')) || []);
    const activeSlot = groupSlots.find(slot => slot.key === subSlot) || groupSlots[0];

    function updateDrinkCraft(patch: Partial<DrinkCraftConfig>) {
        if (activeCategory === 'cake') return;
        setDrinkCrafts((prev) => ({
            ...prev,
            [activeCategory]: {
                ...prev[activeCategory],
                ...patch,
            },
        }));
    }

    function applyDrinkPreset(preset: DrinkPalettePreset) {
        if (activeCategory === 'cake') return;
        setDrinkCrafts((prev) => ({
            ...prev,
            [activeCategory]: {
                ...prev[activeCategory],
                palette: { ...preset.palette },
                bottomRatio: preset.bottomRatio,
                topRatio: preset.topRatio,
                fizz: preset.fizz,
                ice: preset.ice,
                sweetness: preset.sweetness,
                technique: 'layered',
                strokes: [],
            },
        }));
        setMixAmounts((prev) => ({ ...prev, [activeCategory]: 0 }));
    }

    const handleSwitchCategory = (cat: PatisserieCategoryKey) => {
        setCompleted(null);
        setActiveCategory(cat);
        setActiveTabKey('presets');
        setFinishing(false);
        setLastChangedSlot(null);
    };

    function startNextDish() {
        if (!currentCatSpec) return;
        setCompleted(null); setActiveTabKey('presets'); setLastChangedSlot(null);
        setSelections(prev => ({...prev, [activeCategory]: buildDefaultSelection(currentCatSpec)}));
        if (activeCategory === 'cake') setCakeColors({});
        else {
            setDrinkCrafts(prev => ({...prev, [activeCategory]: {}}));
            setMixAmounts(prev => ({...prev, [activeCategory]: 0}));
            setMixSession(n => n + 1);
        }
    }

    const handleSelectPart = (slotKey: string, partId: string | null) => {
        setSelections((prev) => ({
            ...prev,
            [activeCategory]: {
                ...prev[activeCategory],
                [slotKey]: partId,
            },
        }));
        if (activeCategory !== 'cake' && currentSelection[slotKey] !== partId) {
            setMixAmounts((prev) => ({ ...prev, [activeCategory]: 0 }));
            const isLiquidArtSlot = /_s0[12]$/.test(slotKey);
            setDrinkCrafts((prev) => ({
                ...prev,
                [activeCategory]: {
                    ...prev[activeCategory],
                    ...(isLiquidArtSlot ? { palette: undefined } : {}),
                    technique: 'layered',
                    strokes: [],
                },
            }));
        }
        setLastChangedSlot(`${slotKey}:${partId || 'none'}`);
    };

    async function choosePart(slot: PatisserieSlotSpec, id: string | null) {
        if (!id || !partLocked(slot, id, packs)) return handleSelectPart(slot.key, id);
        const cost = ingredientPackPrices[activeCategory];
        if (shopState.actionPoints < cost) return onToast('甜点币不足', 'info');
        if (
            !(await onRequestConfirm({
                title: '解锁进阶食材包？',
                message: '消耗 ' + cost + ' 甜点币解锁本品类的全部进阶食材。',
                confirmText: '解锁',
            }))
        )
            return;
        let unlocked = false;
        await onUpdateShop((prev) => {
            const s = prev.patisserieStudio!;
            if (s.unlockedPartPacks?.includes(activeCategory)) { unlocked = true; return prev; }
            if (prev.actionPoints < cost) return prev;
            unlocked = true;
            return {
                ...prev,
                actionPoints: prev.actionPoints - cost,
                patisserieStudio: {
                    ...s,
                    unlockedPartPacks: [...(s.unlockedPartPacks || []), activeCategory],
                },
            };
        });
        if (unlocked) handleSelectPart(slot.key, id);
        else onToast('甜点币不足', 'info');
    }

    const handleRandomize = () => {
        if (!currentCatSpec) return;
        setSelections((prev) => ({
            ...prev,
            [activeCategory]: buildRandomSelection({
                ...currentCatSpec,
                slots: currentCatSpec.slots.map((slot) => ({
                    ...slot,
                    items: slot.items.filter((p) => !partLocked(slot, p.id, packs)),
                })),
            }),
        }));
        setMixAmounts((prev) => ({ ...prev, [activeCategory]: 0 }));
        if (activeCategory !== 'cake') {
            const catPresets = DRINK_PALETTE_PRESETS.filter((p) => p.category === activeCategory);
            const usePreset = Math.random() < 0.65 && catPresets.length > 0;
            const pickedPreset = catPresets[Math.floor(Math.random() * catPresets.length)];
            const artPool = LATTE_ART_OPTIONS.map((a) => a.id);
            setDrinkCrafts((prev) => ({
                ...prev,
                [activeCategory]: usePreset
                    ? {
                          palette: { ...pickedPreset.palette },
                          bottomRatio: pickedPreset.bottomRatio,
                          topRatio: pickedPreset.topRatio,
                          fizz: pickedPreset.fizz,
                          ice: pickedPreset.ice,
                          sweetness: pickedPreset.sweetness,
                          technique: 'layered',
                          strokes: [],
                          ...(activeCategory === 'coffee'
                              ? { latteArt: artPool[Math.floor(Math.random() * artPool.length)] }
                              : {}),
                      }
                    : {},
            }));
        }
        setMixSession((n) => n + 1);
        setLastChangedSlot(`rand-${Date.now()}`);
    };

    const suggestedName = useMemo(() => {
        if (!currentCatSpec) return '主厨手作特调';
        const pickedNames: string[] = [];
        for (const slot of currentCatSpec.slots) {
            const pid = currentSelection[slot.key];
            if (!pid) continue;
            const item = slot.items.find((i) => i.id === pid);
            if (item && !/底影|背衬|高光|圆盘|接触影|底壳/.test(item.name)) {
                pickedNames.push(item.name.slice(0, 4));
            }
        }
        if (pickedNames.length >= 2) {
            return `${pickedNames[0]}${pickedNames[pickedNames.length - 1]}`;
        }
        return pickedNames[0] || currentCatSpec.label;
    }, [currentCatSpec, currentSelection]);

    const handleSaveCreation = async () => {
        if (!currentCatSpec || saving) return false;
        if (savedCreations.length >= rank.capacity) {
            onToast('餐牌展位已满，可下架一款或提升声望。', 'info');
            return false;
        }
        const customPrice = price ? parseLedgerAmount(price) : null;
        if (price && customPrice === null) {
            onToast('售价须大于零，最多两位小数。', 'error');
            return false;
        }
        setSaving(true);
        try {
            const finalName = (recipeName.trim() || suggestedName).slice(0, 18);
            const meta = CATEGORY_META.find((c) => c.key === activeCategory)!;
            const layerSnapshot: Record<string, string | null> = {};
            for (const slot of currentCatSpec.slots) {
                const pid = currentSelection[slot.key];
                const found = pid ? slot.items.find((it) => it.id === pid) : null;
                layerSnapshot[slot.key] = found && !found.src.startsWith('data:') ? found.id : pid || null;
            }

            const normalizedCraft =
                activeCategory !== 'cake' ? normalizeDrinkCraft(currentDrinkCraft) : undefined;
            const newCreation: BankPatisserieCreation = {
                id: `pat-${crypto.randomUUID()}`,
                category: activeCategory,
                name: finalName,
                layers: layerSnapshot,
                ...(activeCategory === 'cake' && Object.keys(cakeColors).length
                    ? { cakeColors: selectedCakeColors(currentSelection, cakeColors) }
                    : {}),
                ...(normalizedCraft ? { drinkCraft: normalizedCraft } : {}),
                stirred: currentMix > 0,
                ...(currentMix > 0 ? { stirAmount: currentMix } : {}),
                price:
                    customPrice ??
                    meta.defaultPrice + Object.values(layerSnapshot).filter(Boolean).length * 2,
                createdAt: Date.now(),
            };

            let earned = 0;
            let newStamps: string[] = [];
            const dishStats = evaluateCreationStats(newCreation, currentCatSpec);
            let listed = false;
            await onUpdateShop((prev) => {
                const prevStudio = prev.patisserieStudio || {
                    layoutMode: 'editorial',
                    savedCreations: [],
                };
                if (prevStudio.savedCreations.length >= cafeRank(prev).capacity) return prev;
                const known = prevStudio.discoveredStamps || [];
                const found = dishStats.stamps.filter((id) => !known.includes(id));
                earned = found.length;
                newStamps = found;
                listed = true;
                const nextList = [newCreation, ...prevStudio.savedCreations];
                return {
                    ...prev,
                    appeal: (prev.appeal || 100) + 8,
                    actionPoints: prev.actionPoints + earned * 50,
                    patisserieStudio: {
                        ...prevStudio,
                        savedCreations: nextList,
                        menuCount: (prevStudio.menuCount ?? prevStudio.savedCreations.length) + 1,
                        discoveredStamps: [...known, ...found],
                    },
                };
            });
            if (!listed) { onToast('餐牌展位已满', 'info'); return false; }
            setCompleted({ dish: newCreation, earned: newStamps, tags: dishStats.tags.slice(0, 5) });
            if (earned) onTrackEvent?.('点亮甜品名品邮票');
            setRecipeName('');
            setPrice('');
            setFinishing(false);
            onTrackEvent?.('上架自制甜品特调', { category: activeCategory });
            onToast(
                `「${finalName}」已上架！${earned ? '新邮票 +' + earned + '，甜点币 +' + earned * 50 : '店铺人气 +8'}`,
                'success',
            );
            return true;
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteCreation = async (item: BankPatisserieCreation) => {
        const ok = await onRequestConfirm({
            title: '下架这款招牌作品？',
            message: `确定从本店招牌单移除「${item.name}」吗？`,
            confirmText: '移除',
            variant: 'danger',
        });
        if (!ok) return;
        await onUpdateShop((prev) => {
            const prevStudio = prev.patisserieStudio;
            if (!prevStudio) return prev;
            return {
                ...prev,
                patisserieStudio: {
                    ...prevStudio,
                    savedCreations: prevStudio.savedCreations.filter((c) => c.id !== item.id),
                },
            };
        });
        onTrackEvent?.('下架自制甜品特调');
        onToast('已从招牌菜单移除', 'info');
    };

    const handleLoadSavedCreation = (item: BankPatisserieCreation) => {
        setCompleted(null);
        setActiveCategory(item.category);
        setActiveTabKey('presets'); setSubSlot('');
        setDrawer(null);
        setFinishing(false);
        setMixSession((n) => n + 1);
        setPrice(String(item.price));
        setRecipeName(item.name);
        if (item.category === 'cake') setCakeColors(selectedCakeColors(item.layers, item.cakeColors));
        if (item.category !== 'cake') {
            setDrinkCrafts((prev) => ({
                ...prev,
                [item.category]: item.drinkCraft ? structuredClone(item.drinkCraft) : {},
            }));
        }
        setSelections((prev) => ({
            ...prev,
            [item.category]: { ...item.layers },
        }));
        setMixAmounts((prev) => ({
            ...prev,
            [item.category]: savedMix(item),
        }));
        onToast(`已载入「${item.name}」配方`, 'info');
    };

    const renderLayeredPreview = (
        catKey: PatisserieCategoryKey,
        layerMap: Record<string, string | null>,
        sizeClass: string,
        amount = 0,
        animateSlotKey?: string | null,
        colors?: CakeColors,
        craft?: DrinkCraftConfig,
    ) => {
        const spec = manifest?.categories[catKey];
        if (!spec) return null;
        if (catKey !== 'cake') {
            return (
                <div className={`relative select-none pointer-events-none ${sizeClass}`}>
                    <CafeDrinkGlass spec={spec} layers={layerMap} amount={amount} craft={craft} />
                </div>
            );
        }
        return (
            <div className={`relative select-none pointer-events-none ${sizeClass}`}>
                {paintSlots(spec).map((slot) => {
                    const chosenId = layerMap[slot.key];
                    if (!chosenId) return null;
                    const part = slot.items.find((it) => it.id === chosenId);
                    if (!part) return null;
                    const shouldPop = animateSlotKey === `${slot.key}:${chosenId}`;

                    return (
                        <PatisseriePartImage
                            key={part.src}
                            src={part.src}
                            tint={partTint(part.id, colors)}
                            alt={part.name}
                            className={`absolute inset-0 w-full h-full object-contain transition-transform duration-300 ${
                                shouldPop ? 'scale-[1.03]' : ''
                            }`}
                            draggable={false}
                        />
                    );
                })}
            </div>
        );
    };

    if (loadError) {
        return (
            <div className="atelier-root items-center justify-center p-6 text-center">
                <p className="text-sm font-bold mb-1">料理台素材读取失败</p>
                <p className="text-xs opacity-75">{loadError}</p>
            </div>
        );
    }

    if (!manifest || !currentCatSpec) {
        return (
            <div className="atelier-root items-center justify-center text-sm opacity-75">
                正在准备料理台…
            </div>
        );
    }

    const flavor = evaluateCreationStats(
        {
            category: activeCategory,
            layers: currentSelection,
            drinkCraft: currentDrinkCraft,
            stirred: currentMix > 0,
            stirAmount: currentMix,
        },
        currentCatSpec,
    );

    const defaultPrice =
        CATEGORY_META.find((m) => m.key === activeCategory)!.defaultPrice +
        Object.values(currentSelection).filter(Boolean).length * 2;

    const activeCakeColorChannel =
        activeCategory === 'cake' && activeSlot ? CAKE_COLOR_CHANNELS[activeSlot.key] : undefined;
    const activePart = activeSlot?.items.find(part => part.id === currentSelection[activeSlot.key]);

    const workbench = (
        <div className="atelier-workbench" data-finishing={finishing || undefined}>
            {/* 1. Minimalist Top Strip */}
            <div className="atelier-topbar">
                <div className="atelier-cats" role="tablist" aria-label="料理品类">
                    {CATEGORY_META.map(({ key, title, Icon }) => {
                        const active = activeCategory === key;
                        return (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={active}
                                disabled={saving} onClick={() => handleSwitchCategory(key)}
                            >
                                <Icon size={14} weight={active ? 'fill' : 'regular'} />
                                <span>{title}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="atelier-tools">
                    <button
                        type="button"
                        className="atelier-menu-btn"
                        aria-label="我的餐牌与邮票"
                        title="招牌餐牌与邮票册"
                        onClick={() => setDrawer(drawer === 'menu' ? null : 'menu')}
                    >
                        <BookBookmark size={16} weight="regular" />
                        <span>餐牌 ({savedCreations.length}/{rank.capacity})</span>
                    </button>
                </div>
            </div>

            {orderLabel && <div className="atelier-order-note">点单制作中 · {orderLabel}</div>}
            {/* 2. Maximized Center Hero Stage */}
            <div className="atelier-stage">
                <svg className="atelier-sparkles" viewBox="0 0 320 260" aria-hidden="true">
                    <path d="M52 54 l3 9 9 3 -9 3 -3 9 -3 -9 -9 -3 9 -3 z" fill="currentColor" />
                    <path d="M270 46 l2.2 6.8 6.8 2.2 -6.8 2.2 -2.2 6.8 -2.2 -6.8 -6.8 -2.2 6.8 -2.2 z" fill="currentColor" />
                    <path d="M256 178 l2.5 7.5 7.5 2.5 -7.5 2.5 -2.5 7.5 -2.5 -7.5 -7.5 -2.5 7.5 -2.5 z" fill="currentColor" />
                    <circle cx="66" cy="172" r="3" fill="currentColor" opacity="0.6" />
                </svg>
                {completed ? <div className="atelier-pedestal" aria-label={completed.dish.name}>
                    {renderLayeredPreview(completed.dish.category, completed.dish.layers, 'atelier-hero-art', savedMix(completed.dish), null, completed.dish.cakeColors, completed.dish.drinkCraft)}
                </div> : activeCategory === 'cake' ? (
                    <div className="atelier-pedestal" role="img" aria-label="当前蛋糕">
                        {renderLayeredPreview(
                            'cake',
                            currentSelection,
                            'atelier-hero-art',
                            0,
                            lastChangedSlot,
                            cakeColors,
                        )}
                    </div>
                ) : (
                    <CafeStirBar
                        key={activeCategory + mixSession}
                        category={activeCategory}
                        spec={currentCatSpec}
                        layers={currentSelection}
                        companion={companionName}
                        amount={currentMix}
                        craft={currentDrinkCraft}
                        onChangeMix={(mixed, nextCraft) => {
                            setMixAmounts((prev) => ({ ...prev, [activeCategory]: mixed }));
                            if (nextCraft) {
                                setDrinkCrafts((prev) => ({ ...prev, [activeCategory]: nextCraft }));
                            }
                        }}
                    />
                )}

                {!finishing && !completed && (
                    <div className="atelier-stage-footer">
                        <button
                            type="button"
                            className="atelier-dice-btn"
                            aria-label="随机搭配"
                            title="随机灵感"
                            onClick={handleRandomize}
                        >
                            <Shuffle size={17} weight="regular" />
                        </button>

                        <button
                            type="button"
                            className="atelier-done-btn"
                            onClick={() => setFinishing(true)}
                        >
                            做好了
                        </button>
                    </div>
                )}
            </div>

            {/* 3. Cute Minimalist Bottom Sheet */}
            <div className="atelier-sheet">
                {!finishing && !completed && (
                    <button
                        type="button"
                        className="atelier-mochi-peek"
                        aria-label="选择陪伴店员"
                        title={`陪伴团子：${companionName}（选择在职店员）`}
                        onClick={() => setDrawer(drawer === 'pet' ? null : 'pet')}
                    >
                        {companion ? <StaffPortrait staff={companion} /> : <span>选店员</span>}
                    </button>
                )}
                <div className="atelier-sheet-handle" aria-hidden="true" />
                {completed ? (
                    <div className="atelier-completed" role="status">
                        <span className="atelier-completed-kicker">✦ 新品已收入本店餐牌 ✦</span>
                        <h2>{completed.dish.name}</h2>
                        <p className="atelier-completed-meta">
                            定价 {currencySymbol}
                            {completed.dish.price}
                            {completed.tags.length > 0 ? ` · ${completed.tags.join(' / ')}` : ''}
                        </p>
                        {completed.earned.length > 0 && (
                            <p className="atelier-completed-stamp">
                                点亮新邮票：{stamps.filter((s) => completed.earned.includes(s.id)).map((s) => s.name).join('、')}（+{completed.earned.length * 50} 甜点币）
                            </p>
                        )}
                        <div className="atelier-completed-actions">
                            <button
                                type="button"
                                className="atelier-done-btn"
                                onClick={() => onOpenLounge(completed.dish)}
                            >
                                端去茶席招待客人 →
                            </button>
                            <div className="atelier-completed-sub">
                                <button
                                    type="button"
                                    className="atelier-ghost-btn"
                                    onClick={() => setDrawer('menu')}
                                >
                                    查看本店餐牌
                                </button>
                                <button
                                    type="button"
                                    className="atelier-ghost-btn"
                                    onClick={startNextDish}
                                >
                                    再做一款
                                </button>
                            </div>
                        </div>
                    </div>
                ) : finishing ? (
                    <form
                        className="atelier-finish"
                        onSubmit={(e) => {
                            e.preventDefault();
                            void handleSaveCreation();
                        }}
                    >
                        {flavor.tags.length > 0 && (
                            <small style={{ fontSize: 12, opacity: 0.85 }}>
                                风味印记：{flavor.tags.slice(0, 6).join(' · ')}
                            </small>
                        )}
                        <div className="atelier-finish-fields">
                            <input
                                maxLength={18}
                                aria-label="作品名称"
                                placeholder={suggestedName}
                                value={recipeName}
                                onChange={(e) => setRecipeName(e.target.value)}
                            />
                            <input
                                aria-label="菜单售价"
                                inputMode="decimal"
                                placeholder={`${currencySymbol}${defaultPrice}`}
                                value={price}
                                onChange={(e) => setPrice(e.target.value)}
                            />
                        </div>
                        <div className="atelier-finish-actions">
                            <button
                                type="button"
                                className="atelier-ghost-btn"
                                disabled={saving}
                                onClick={() => setFinishing(false)}
                            >
                                继续微调
                            </button>
                            <button type="submit" className="atelier-done-btn" disabled={saving}>
                                上架到餐牌
                            </button>
                        </div>
                    </form>
                ) : (
                    <>
                        <div className="atelier-tabs-row">
                            <div className="atelier-tabs" role="tablist" aria-label="部件分类">
                                {['presets', ...Object.keys(groups), ...(activeCategory === 'cake' ? [] : ['口味微调'])].map(key =>
                                    <button key={key} type="button" aria-pressed={key === activeTabKey} onClick={() => { setActiveTabKey(key); setSubSlot(''); }}>
                                        {key === 'presets' ? activeCategory === 'cake' ? '推荐搭配' : '招牌搭配' : key}
                                    </button>)}
                            </div>

                        </div>
                        {activeCakeColorChannel && activeSlot && activePart && activePart.id !== 'cake_s00_p00' && (
                            <CakePartColors key={activePart.id}
                                part={activePart}
                                label={CAKE_SLOT_LABELS[activeSlot.key] || activeSlot.label}
                                value={cakeColors[activePart.id]}
                                fallback={activeCakeColorChannel[1]}
                                onChange={color => setCakeColors(prev => {
                                    const next = { ...prev };
                                    if (color) next[activePart.id] = color;
                                    else delete next[activePart.id];
                                    return next;
                                })}
                            />
                        )}

                        {/* Tab Content: Presets / Mixology OR Clean Part Strip */}
                        {activeTabKey === 'presets' && activeCategory === 'cake' ? (
                            <div className="atelier-presets">
                                {CAKE_PRESET_STYLES.map((style) => {
                                    const layers = buildCakePresetLayers(currentCatSpec, style, packs);
                                    const isMatch =
                                        Object.keys(layers).every((k) => layers[k] === currentSelection[k]) &&
                                        Object.values(layers).every(id => !id || partTint(id, cakeColors) === partTint(id, style.colors));
                                    return (
                                        <button
                                            key={style.name}
                                            type="button"
                                            className="atelier-preset-card"
                                            aria-pressed={isMatch}
                                            onClick={() => {
                                                setSelections((prev) => ({ ...prev, cake: layers }));
                                                setCakeColors(selectedCakeColors(layers, style.colors));
                                            }}
                                        >
                                            <span className="atelier-sample" aria-hidden="true">
                                                {renderLayeredPreview(
                                                    'cake',
                                                    layers,
                                                    'atelier-sample-art',
                                                    0,
                                                    null,
                                                    style.colors,
                                                )}
                                            </span>
                                            <span>{style.name}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        ) : activeTabKey === 'presets' && activeCategory !== 'cake' ? (
                            <div className="atelier-presets atelier-signatures">
                                {signatures[activeCategory].map((recipe) => {
                                    const { layers, craft } = prepareSignature(
                                        activeCategory,
                                        recipe,
                                        currentCatSpec,
                                        packs,
                                    );
                                    const selected =
                                        Object.entries(layers).every(
                                            ([key, id]) => currentSelection[key] === id,
                                        ) &&
                                        JSON.stringify(normalizeDrinkCraft(currentDrinkCraft)) ===
                                            JSON.stringify(normalizeDrinkCraft(craft));
                                    return (
                                        <button
                                            type="button"
                                            className="atelier-preset-card"
                                            key={recipe.name}
                                            aria-pressed={selected}
                                            onClick={() => {
                                                setSelections((prev) => ({
                                                    ...prev,
                                                    [activeCategory]: layers,
                                                }));
                                                setDrinkCrafts((prev) => ({
                                                    ...prev,
                                                    [activeCategory]: craft,
                                                }));
                                                setMixAmounts((prev) => ({
                                                    ...prev,
                                                    [activeCategory]: 0,
                                                }));
                                                setMixSession((n) => n + 1);
                                                setRecipeName(recipe.name);
                                            }}
                                        >
                                            <span className="atelier-sample" aria-hidden="true">
                                                {renderLayeredPreview(
                                                    activeCategory,
                                                    layers,
                                                    'atelier-sample-art',
                                                    0,
                                                    null,
                                                    undefined,
                                                    craft,
                                                )}
                                            </span>
                                            <span>{recipe.name}</span>
                                            <small className="atelier-preset-sub">{recipe.subtitle}</small>
                                        </button>
                                    );
                                })}
                            </div>
                        ) : activeTabKey === '口味微调' && activeCategory !== 'cake' ? (
                            <div className="atelier-mix-panel">
                                <div className="atelier-chip-row">
                                    {DRINK_PALETTE_PRESETS.filter((p) => p.category === activeCategory).map(
                                        (preset) => (
                                            <button
                                                key={preset.id}
                                                type="button"
                                                className="atelier-chip"
                                                onClick={() => applyDrinkPreset(preset)}
                                            >
                                                {preset.name}
                                            </button>
                                        ),
                                    )}
                                    {normalizeDrinkCraft(currentDrinkCraft) && (
                                        <button
                                            type="button"
                                            className="atelier-chip"
                                            onClick={() => {
                                                setDrinkCrafts((prev) => ({ ...prev, [activeCategory]: {} }));
                                                setMixAmounts((prev) => ({ ...prev, [activeCategory]: 0 }));
                                            }}
                                        >
                                            还原原色
                                        </button>
                                    )}
                                </div>

                                <div className="atelier-chip-row">
                                    {(
                                        [
                                            ['bottom', '底浆', activeCategory === 'coffee' ? '#fff8ec' : '#f25774'],
                                            ['middle', '主液', activeCategory === 'coffee' ? '#ebd7c0' : '#ffb356'],
                                            ['top', '顶萃', activeCategory === 'coffee' ? '#462314' : '#fff6d8'],
                                        ] as const
                                    ).map(([channel, label, fallback]) => (
                                        <label key={channel} className="atelier-color-pill cursor-pointer">
                                            <span
                                                className="atelier-color-swatch"
                                                style={{
                                                    backgroundColor:
                                                        currentDrinkCraft?.palette?.[channel] || fallback,
                                                }}
                                            >
                                                <input
                                                    type="color"
                                                    aria-label={label + '颜色'}
                                                    value={currentDrinkCraft?.palette?.[channel] || fallback}
                                                    onChange={(e) => {
                                                        const old = currentDrinkCraft?.palette || {
                                                            bottom:
                                                                activeCategory === 'coffee' ? '#fff8ec' : '#f25774',
                                                            middle:
                                                                activeCategory === 'coffee' ? '#ebd7c0' : '#ffb356',
                                                            top:
                                                                activeCategory === 'coffee' ? '#462314' : '#fff6d8',
                                                        };
                                                        updateDrinkCraft({
                                                            palette: { ...old, [channel]: e.target.value },
                                                        });
                                                    }}
                                                />
                                            </span>
                                            <span>{label}</span>
                                        </label>
                                    ))}
                                    {ICE_OPTIONS.map((opt) => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            className="atelier-chip"
                                            aria-pressed={(currentDrinkCraft?.ice || 'regular') === opt.id}
                                            onClick={() => updateDrinkCraft({ ice: opt.id })}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>

                                <div className="atelier-chip-row">
                                    {SWEETNESS_OPTIONS.map((opt) => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            className="atelier-chip"
                                            aria-pressed={(currentDrinkCraft?.sweetness || 'regular') === opt.id}
                                            onClick={() => updateDrinkCraft({ sweetness: opt.id })}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                    {(
                                        [
                                            [0, '无泡'],
                                            [55, '微泡'],
                                            [90, '满泡'],
                                        ] as const
                                    ).map(([val, label]) => (
                                        <button
                                            key={label}
                                            type="button"
                                            className="atelier-chip"
                                            aria-pressed={(currentDrinkCraft?.fizz || 0) === val}
                                            onClick={() => updateDrinkCraft({ fizz: val })}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                    {activeCategory === 'coffee' &&
                                        LATTE_ART_OPTIONS.filter((a) => a.id !== 'none').map((art) => (
                                            <button
                                                key={art.id}
                                                type="button"
                                                className="atelier-chip"
                                                aria-pressed={currentDrinkCraft?.latteArt === art.id}
                                                onClick={() =>
                                                    updateDrinkCraft({
                                                        latteArt:
                                                            currentDrinkCraft?.latteArt === art.id
                                                                ? 'none'
                                                                : art.id,
                                                    })
                                                }
                                            >
                                                拉花·{art.label}
                                            </button>
                                        ))}
                                </div>
                            </div>
                        ) : (
                            activeSlot && (<>
                                {groupSlots.length > 1 && <div className="atelier-subslots">{groupSlots.map(slot => <button key={slot.key} aria-pressed={slot.key === activeSlot.key}
                                    onClick={() => setSubSlot(slot.key)}>{CAKE_SLOT_LABELS[slot.key] || DRINK_SLOT_LABELS[slot.key] || slot.label}</button>)}</div>}
                                <AtelierPartStrip
                                    slot={activeSlot}
                                    selection={currentSelection}
                                    packs={packs}
                                    colors={activeCategory === 'cake' ? cakeColors : undefined}
                                    onChoose={(s, id) => void choosePart(s, id)}
                                /></>
                            )
                        )}
                    </>
                )}
            </div>
        </div>
    );

    return (
        <div className="cafe-studio atelier-root">
            {workbench}
            {/* 4. On-Demand Overlay Drawers (Menu & Stamps / Pet Workshop) */}
            {drawer && (
                <div className="atelier-drawer-backdrop" onClick={() => setDrawer(null)}>
                    <div className="atelier-drawer-panel space-y-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-between">
                            <strong className="text-sm">
                                {drawer === 'menu'
                                    ? `招牌餐牌（${savedCreations.length}/${rank.capacity}）`
                                    : '选择陪伴店员'}
                            </strong>
                            <button
                                type="button"
                                className="before:absolute before:-inset-[3px] before:content-[''] atelier-icon-btn"
                                aria-label="关闭面板"
                                onClick={() => setDrawer(null)}
                            >
                                <X size={15} />
                            </button>
                        </div>

                        {drawer === 'menu' && (
                            <>
                                {savedCreations.length === 0 ? (
                                    <p className="text-xs opacity-70 py-4 text-center">
                                        还没有上架作品，做好第一份甜品后点「做好了」即可收入餐牌。
                                    </p>
                                ) : (
                                    <div className="grid grid-cols-3 gap-2">
                                        {savedCreations.map((item) => (
                                            <div
                                                key={item.id}
                                                className="relative rounded-2xl p-2 flex flex-col items-center text-center"
                                                style={{
                                                    background: 'color-mix(in srgb, var(--ink) 4.5%, var(--paper))',
                                                }}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => void handleDeleteCreation(item)}
                                                    title="移除这款作品"
                                                    className="z-10 before:absolute before:-top-1.5 before:-right-1.5 before:-bottom-3.5 before:-left-3.5 before:content-[''] absolute top-1.5 right-1.5 p-1 rounded-full opacity-60 hover:opacity-100"
                                                >
                                                    <Trash size={12} />
                                                </button>
                                                <button
                                                    type="button"
                                                    className="flex w-full flex-col items-center"
                                                    aria-label={'载入配方 · ' + item.name}
                                                    onClick={() => handleLoadSavedCreation(item)}
                                                >
                                                    {renderLayeredPreview(
                                                        item.category,
                                                        item.layers,
                                                        'w-16 h-16',
                                                        savedMix(item),
                                                        null,
                                                        item.cakeColors,
                                                        item.drinkCraft,
                                                    )}
                                                    <span className="text-xs font-semibold mt-1 line-clamp-1">
                                                        {item.name}
                                                    </span>
                                                    <span className="text-[11px] opacity-85">
                                                        {currencySymbol}
                                                        {item.price}
                                                    </span>
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                <details className="text-xs pt-2">
                                    <summary className="cursor-pointer font-semibold py-1">
                                        名品邮票册 · {studioState?.discoveredStamps?.length || 0}/24
                                    </summary>
                                    <div className="space-y-1 pt-2 opacity-85">
                                        {stamps.map((stamp) => (
                                            <p key={stamp.id}>
                                                {studioState?.discoveredStamps?.includes(stamp.id) ? '◆' : '◇'}{' '}
                                                {stamp.name} ·{' '}
                                                {stamp.parts
                                                    .map(
                                                        (id) =>
                                                            manifest.categories[stamp.category].slots
                                                                .flatMap((s) => s.items)
                                                                .find((p) => p.id === id)?.name,
                                                    )
                                                    .join(' ＋ ')}
                                            </p>
                                        ))}
                                    </div>
                                </details>
                            </>
                        )}

                        {drawer === 'pet' && (
                            <div className="cafe-companion-grid">
                                {!shopState.staff.length && <p>还没有在职店员。可到店务的团子休息室招募。</p>}
                                {shopState.staff.map(staff => <button key={staff.id} aria-pressed={companion?.id === staff.id}
                                    onClick={async () => {
                                        await onUpdateShop(prev => !prev.staff.some(s => s.id === staff.id) ? prev : ({
                                            ...prev, patisserieStudio: {...prev.patisserieStudio!, companionStaffId:staff.id},
                                        }));
                                        setDrawer(null);
                                    }}>
                                    <StaffPortrait staff={staff}/><strong>{staff.name}</strong><small>{staffOwnerLabel(staff, characters)}</small>
                                </button>)}
                            </div>
                        )}

                    </div>
                </div>
            )}
        </div>
    );
};

export default BankPatisserieStudio;
