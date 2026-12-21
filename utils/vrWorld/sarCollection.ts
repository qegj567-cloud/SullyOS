import { FISH_CATALOG, STORY_CATCH_CATALOG, FISHING_RARITY_LABELS as rarityNames, fishingSeasonLabel, migrateFishingCollection, WEATHER_LABELS, type FishingMarketState, type FishHats, type FishSpecies } from './fishingMarket';
import { SAR_ALL_MODULES } from './sarGacha';
import { SAR_MODULE_CATALOG } from './sarModuleShop';
import { rememberSARCollections } from './sarCollectionJournal';
import { HALLOWEEN_CANDIES, HALLOWEEN_COSTUMES } from './kanataHalloween';
import { CHRISTMAS_COSTUMES, CHRISTMAS_PHASES, CHRISTMAS_TITLES, christmasCompleted } from './kanataChristmas';
import type { HolidayTalk } from './kanataHolidayScenes';
import { isSARNpcCollectible } from './sarNpcPreference';

export type SARCollectionCategory = 'fish' | 'dinosaur' | 'chip' | 'module' | 'halloween' | 'christmas';
export type SARCollectionEntry = FishHats & {
    id: string; category: SARCollectionCategory; title: string; description: string; tag: string;
    collected: boolean; owned: number; source: string; speciesId?: string;
    memory?: HolidayTalk;
    photo?: string;
    season?: string;
};
export const SAR_COLLECTION_CATEGORIES = [
    { id: 'fish', title: '鱼类', description: '水面之下的相遇' },
    { id: 'dinosaur', title: '恐龙', description: '橡皮泥模型与惊喜蛋' },
    { id: 'chip', title: '芯片', description: '变体与故事的可能性' },
    { id: 'module', title: '模块', description: '收集不同的表达方式' },
    { id: 'halloween', title: '万圣节', description: '装扮、糖果与万圣夜的回忆' },
    { id: 'christmas', title: '圣诞节', description: '节日装扮与圣诞特快的回忆' },
] as const;

function collectionSource(species: FishSpecies, known: boolean) {
    if (species.id === 'aiven-chimera') return known ? '艾文的三星回忆 · 只此一只。' : '和艾文相处下去，也许会收到一份特别的礼物。';
    if (species.id === 'dinosaur-egg') return '艾文的三星话题赠送。';
    if (species.id === 'halloween-dinosaur') return '2026 万圣节 · 完整读完艾文的特殊对话，收到一只万圣小恐龙。';
    if (species.id === 'christmas-dinosaur') return '2026 年 12 月 25 日 · 完整读完艾文的圣诞节对话，收到一只圣诞小恐龙。';
    const when = species.season ? '每年 12 月至次年 2 月可钓，' : '';
    return `彼方水域 · ${when}${species.weathers.map(kind => WEATHER_LABELS[kind]).join('、')}时更常出现。也可通过实物交易或赠送获得。`;
}

/** Distinct historical collection and current quantity deliberately remain separate. */
export const sarCollectionEntries = (input: FishingMarketState, actorId: string, npcEnabled = true): SARCollectionEntry[] => {
    const state = rememberSARCollections(migrateFishingCollection(input));
    const journal = state.sarCollection?.actors[actorId];
    const fishRecords = new Set((state.collectionEntries || []).filter(entry => entry.actorId === actorId).map(entry => entry.speciesId));
    const ownedFish = new Map<string, number>();
    const hats = new Map<string, FishHats>();
    for (const item of state.inventory) {
        if (item.ownerId !== actorId) continue;
        ownedFish.set(item.speciesId, (ownedFish.get(item.speciesId) || 0) + 1);
        if (item.halloweenHat || item.christmasHat) {
            const found = hats.get(item.speciesId) || {};
            if (item.halloweenHat) found.halloweenHat = true;
            if (item.christmasHat) found.christmasHat = true;
            hats.set(item.speciesId, found);
        }
    }
    const entries: SARCollectionEntry[] = [...FISH_CATALOG, ...STORY_CATCH_CATALOG].filter(s=>s.id!=='dinosaur-egg'||state.sarFamiliarity?.unlocks.includes('eggs')||fishRecords.has(s.id)||ownedFish.has(s.id)).map(species => ({
        id: species.id, category: species.category === 'fish' ? 'fish' : 'dinosaur', title: species.name, description: species.id === 'aiven-chimera' && !fishRecords.has(species.id) && !ownedFish.has(species.id)
            ? '形状有点奇怪。还不知道它究竟是什么。' : species.blurb,
        speciesId: species.id, ...hats.get(species.id), tag: rarityNames[species.rarity], collected: fishRecords.has(species.id) || ownedFish.has(species.id), owned: ownedFish.get(species.id) || 0,
        season: fishingSeasonLabel(species),
        source: collectionSource(species, fishRecords.has(species.id) || ownedFish.has(species.id)),
    }));
    for (const chip of SAR_ALL_MODULES) {
        const owned = actorId === 'user' ? state.sarCommerce?.gacha.collection[chip.id] || 0 : 0;
        entries.push({ id: chip.id, category: 'chip', title: chip.title, description: chip.summary,
            tag: chip.pool === 'story' ? '故事芯片' : '变体芯片', collected: !!journal?.chips.includes(chip.id) || owned > 0, owned,
            source: actorId === 'user' ? `扭蛋机 · ${chip.pool === 'story' ? '异界坐标' : '人格异格'}卡池。` : '角色短篇演绎使用临时芯片，不计入永久收集。',
        });
    }
    const moduleTags = { voice: '语气', bond: '关系', genre: '风格', stage: '场景' };
    for (const module of SAR_MODULE_CATALOG) {
        const owned = actorId === 'user' ? state.sarCommerce?.moduleShop.inventory[module.id] || 0 : state.sarCharacterModules?.[actorId]?.[module.id] || 0;
        entries.push({ id: module.id, category: 'module', title: module.title, description: module.description,
            tag: moduleTags[module.category], collected: !!journal?.modules.includes(module.id) || owned > 0, owned,
            source: actorId === 'user' ? '模块商店 · 留意每日货架。买下后收录，装载用掉也会保留记录。' : '角色自己购买的模块会收录。被别人装载的效果不等于拥有这枚模块。',
        });
    }
    if (actorId === 'user') {
        const event = state.kanataHalloween;
        for (const c of HALLOWEEN_CANDIES) entries.push({ id: c.id, category: 'halloween', title: c.name, description: c.description, tag: '糖果', collected: !!event?.candies[c.id], owned: event?.candies[c.id] || 0, source: '万圣节期间点击彼方小人，选择「不给糖就捣蛋！！」。' });
        for (const c of HALLOWEEN_COSTUMES) entries.push({ id: c.id, category: 'halloween', title: c.name, description: '今年万圣夜穿过的小装扮。脱下后，这份回忆也会留下。', tag: '装扮', collected: !!event?.collectedCostumes.includes(c.id), owned: event?.collectedCostumes.includes(c.id) ? 1 : 0, source: '角色进入彼方随机穿上；点击角色也可以随机更换一件不同的装扮。' });
        for (const outfit of CHRISTMAS_COSTUMES) {
            const collected = !!state.kanataChristmas?.collectedCostumes?.includes(outfit.id);
            entries.push({ id: outfit.id, category: 'christmas', title: outfit.name, tag: '装扮',
                description: '小人穿过的圣诞装扮。脱下或活动结束后，图鉴仍会保留。', collected, owned: collected ? 1 : 0,
                source: '2026 年 12 月 20–25 日，小人进入彼方房间时随机穿上。点小人可以换装。' });
        }
        if (npcEnabled) for (const npc of ['caian', 'aiven'] as const) {
            const halloween = !!event?.completed.includes(npc);
            entries.push({
                id: `halloween-memory-${npc}`, category: 'halloween', memory: { holiday: 'halloween', npc },
                title: npc === 'caian' ? '凯恩 · 万圣夜快乐' : '艾文 · 幽灵不会说话',
                description: npc === 'caian' ? '可爱的衣服、南瓜灯，还有一份重要成员的意见。' : '真正的管理员没有档期，但礼物已经准备好了。',
                tag: '特殊对话', collected: halloween, owned: halloween ? 1 : 0,
                source: '完整读完万圣节特殊对话后收录，可以重看，不重复发放礼物。',
            });
        }
        const photo = state.kanataChristmas?.photo;
        if (npcEnabled && photo) entries.push({
            id: 'christmas-photo', category: 'christmas', title: '圣诞特快 · 合照', tag: '拍立得', photo,
            description: '全程一米四。', source: '2026 年 12 月 25 日，在 SAR 活动室拍下的合照。', collected: true, owned: 1,
        });
        if (npcEnabled) for (const phase of CHRISTMAS_PHASES) {
            const episode = christmasMemories[phase];
            for (const npc of ['caian', 'aiven'] as const) {
                const collected = christmasCompleted(state.kanataChristmas, phase).includes(npc);
                const [title, description] = episode[npc];
                entries.push({
                    id: phase === 'christmas' ? `christmas-memory-${npc}` : `christmas-memory-${phase}-${npc}`,
                    category: 'christmas', memory: { holiday: 'christmas', npc, phase }, title, description,
                    tag: CHRISTMAS_TITLES[phase], collected, owned: collected ? 1 : 0,
                    source: `2026 年 ${episode.time}（本机时间），在活动室读完对应对话。收录后随时可以重看。`,
                });
            }
        }
    }
    return npcEnabled ? entries : entries.filter(entry => !isSARNpcCollectible(entry.id)).map(entry => ({
        ...entry, description: entry.description.replace('艾文捏的小霸王龙', '橡皮泥小霸王龙').replace('——艾文坚持这么说。', '。'),
    }));
};
const christmasMemories = {
    prelude: {
        time: '12 月 21 日至 24 日中午 12 点前',
        caian: ['凯恩 · 试车', '卷尺从茶几拉到了窗边。一米四，够不够一起去旅行？'],
        aiven: ['艾文 · 钓到一顶帽子', '一顶拇指大的红帽子。先别松线，帽檐底下好像还有什么。'],
    },
    eve: {
        time: '12 月 24 日中午 12 点至当天结束',
        caian: ['凯恩 · 平安夜的小推车', '前面的乘客请收一下腿，今天的小推车上只有苹果。'],
        aiven: ['艾文 · 围巾里的霸王龙', '小恐龙不见了。可艾文手里的围巾，怎么长出了一条尾巴？'],
    },
    christmas: {
        time: '12 月 25 日全天',
        caian: ['凯恩 · 靠窗座', '一张手写车票。发车时间那栏擦了好几遍，最后写着「等你坐好」。'],
        aiven: ['艾文 · 小小检票员', '一只戴红帽子的霸王龙。轻轻碰一碰它的铃铛，听听是谁在响。'],
    },
} as const;

export const sarCollectionProgress = (entries: SARCollectionEntry[]) => SAR_COLLECTION_CATEGORIES.map(category => {
    const items = entries.filter(entry => entry.category === category.id);
    return { ...category, collected: items.filter(entry => entry.collected).length, total: items.length };
}).filter(category => category.total > 0);
