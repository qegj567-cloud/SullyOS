import {resolveLocalObservation} from './localObservation';
import {isSelfPet} from './self';
import {observationModes,parseObservation} from './observation';
import {DB} from '../db';
import {PET_STATE_KEY, PET_API_KEY, parsePetRecord, releasedPets} from './petRecord';
import type {PetState} from './state';
import {petThemeKind} from './theme';
import {androidPetStatus,hasAndroidPet,hasSavedScreenshotFolder,remembersScreenshotFolder} from './androidPet';

function appearance(s:PetState) {
    return {
        桌宠已放出: ['0','1','2','3'][releasedPets(s).length],
        桌宠明暗: s.tide === 'night' ? '暗版' : '亮版',
        桌宠光点: s.glints === false ? '关' : '开',
        桌宠背景: s.backdropId ? '自定义' : '默认',
        桌宠切回手办: s.stillIds?.length ? '有' : '无',
    };
}

export async function petSnapshot() {
    const [raw, slot] = await Promise.all([DB.getAsset(PET_STATE_KEY), DB.getAsset(PET_API_KEY)]);
    const s = resolveLocalObservation(parsePetRecord(raw));
    const packs = Object.values(s.corpora || {});
    let hasPack = false;
    if (packs.length) {
        const {cleanCorpus} = await import('./localReactions');
        hasPack = packs.some(pack => Object.keys(cleanCorpus(pack)).length > 0);
    }
    // Keep the existing snapshot width and the original background labels for legacy palettes.
    const flags = appearance(s);
    const kind = petThemeKind(s.theme);
    return {
        ...flags,
        桌宠背景: kind === '原三色' ? flags.桌宠背景 : `${flags.桌宠背景}·${kind}色`,
        ...(hasAndroidPet()?{桌宠记住截图提醒:remembersScreenshotFolder()?'开':'关'}:{}),
        桌宠语料包: hasPack?'有':'无',
        桌宠借眼: observationModes[parseObservation(s.observation)?.mode??'manual'],
        桌宠启用: s.enabled ? '开' : '关',
        桌宠出勤: ['0', '1', '2', '3'][s.active.length],
        桌宠独立API: slot && JSON.parse(slot) ? '已设置' : '未设置',
    };
}

export async function petHelpSnapshot() {
    const [raw, slot] = await Promise.all([DB.getAsset(PET_STATE_KEY), DB.getAsset(PET_API_KEY)]);
    const {parsePets,resolvePetScalePx,resolveRoamMode} = await import('./state');
    const s = resolveLocalObservation(parsePets(raw));
    const mobile = hasAndroidPet() ? await androidPetStatus().then(status => ({
        手机桌宠:status.supported ? status.activePetId ? (status.screenshots?'已开启，截图后询问':'已开启') : status.granted ? '未开启' : '待授权' : '不支持',
        ...(status.persistentScreenshots?{截图后问我:status.screenshots
            ? hasSavedScreenshotFolder(status)?'已开启，已记住':'本次已开启'
            : hasSavedScreenshotFolder(status)?'已暂停，已记住':'未开启'}:{}),
    })).catch(()=>({手机桌宠:'未能读取'})) : undefined;
    return {
        ...appearance(s),
        桌宠主题色: petThemeKind(s.theme),
        ...mobile,
        桌宠语料包: Object.values(s.corpora||{}).some(pack=>Object.keys(pack).length)?'有':'无',
        桌宠借眼: s.active.length===1 && isSelfPet(s.active[0]) ? '仅自己出勤，无法借眼' : observationModes[s.observation?.mode??'manual'],
        桌宠启用: s.enabled ? '开' : '关',
        桌宠出勤: ['0', '1', '2', '3'][s.active.length],
        活动方式: {stroll: '自由散步', edge: '贴边巡游', stay: '乖乖定点'}[resolveRoamMode(s)],
        屏幕大小像素: resolvePetScalePx(s),
        贴边收纳: releasedPets(s).filter(id=>s.pets[id].peek).length+' 位',
        本地碎碎念: s.auto ? '约每1分钟' : '关',
        桌宠独立API: slot && JSON.parse(slot) ? '已设置' : '未设置',
    };
}
