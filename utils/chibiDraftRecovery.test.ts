import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createCreatorDraftStorage } from './creatorDraftStorage';
import { createSpaceStorage, spaceCreatorDraftKey } from './userSpaces';

const html = readFileSync('public/like520/character_creator.html', 'utf8');
const section = (start: string, end: string) => html.slice(html.indexOf(start), html.indexOf(end));
it('empty reset drafts fall through to saved state; real unfinished drafts remain recoverable', () => {
    const apply = vi.fn(() => true);
    const context = { IS_EMBEDDED: true, creatorDraftEnabled: true, getDraftKey: () => 'draft', applyFullState: apply, localStorage: {getItem: () => JSON.stringify({selected:{skin:null,decor:[]}}), removeItem: vi.fn()}, console };
    const code = 'function getDraftStorage() { return localStorage; }' + section('function tryLoadDraft()', 'async function clearDraft()');
    expect(runInNewContext(code + ';tryLoadDraft()', context)).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    context.localStorage.getItem = () => JSON.stringify({selected:{skin:'skin_1'}});
    expect(runInNewContext(code + ';tryLoadDraft()', context)).toBe(true);
    expect(apply).toHaveBeenCalled();
    // 临时捏人（init.temporary）不读草稿，避免把上次的半成品带进来
    apply.mockClear();
    expect(runInNewContext(code + ';tryLoadDraft()', { ...context, creatorDraftEnabled: false })).toBe(false);
    expect(apply).not.toHaveBeenCalled();
});

const draftCode = section('function getDraftStorage()', '/* 把一份导出过的完整 state')
    + section('function tryLoadDraft()', '/* 把所有会改 state 的入口');

it.each([
    ['default', 'vr_user', 'like520_cc_draft_k_vr_user'],
    ['u_second', 'vr_user', 'like520_cc_draft_k_vr_user'],
    ['default', undefined, 'like520_cc_draft_char_小:白'],
    ['u_second', undefined, 'like520_cc_draft_char_小:白'],
])('捏人器通过宿主在 %s 载入、保存和清除 %s，其他用户不受影响', async (space, id, logical) => {
    const name = '小:白';
    const key = spaceCreatorDraftKey(id, 'char', name, space);
    const expected = key ? 'like520_cc_draft_k_' + key : 'like520_cc_draft_char_' + name;
    const view = createSpaceStorage(localStorage, space!);
    const other = createSpaceStorage(localStorage, 'u_other');
    const flush = vi.fn().mockResolvedValue(undefined);
    const saved = { selected: { skin: 'skin_01' } };
    const state = { selected: { skin: 'skin_02' } };
    const storage = createCreatorDraftStorage(space!, expected, view, flush);
    const applyFullState = vi.fn(() => true);
    const write = vi.fn();
    let timer: () => Promise<void>;
    const context = {
        IS_EMBEDDED: true, creatorDraftEnabled: true, LIKE520_DRAFT_KEY: key,
        LIKE520_MODE: 'char', LIKE520_CHAR_NAME: name, state, applyFullState, console,
        window: { sullyCreatorDraft: storage }, localStorage: { setItem: write },
        setTimeout: (fn: () => Promise<void>) => { timer = fn; return 1; }, clearTimeout: vi.fn(),
    };
    try {
        other.setItem(logical!, 'other');
        view.setItem(logical!, JSON.stringify(saved));
        const api = runInNewContext(draftCode + ';({ tryLoadDraft, saveDraft, clearDraft })', context);
        expect(api.tryLoadDraft()).toBe(true);
        expect(applyFullState).toHaveBeenCalledWith(saved);
        api.saveDraft();
        await timer!();
        expect(view.getItem(logical!)).toBe(JSON.stringify(state));
        await api.clearDraft();
        expect(view.getItem(logical!)).toBeNull();
        expect(other.getItem(logical!)).toBe('other');
        expect(flush).toHaveBeenCalledTimes(2);
        expect(write).not.toHaveBeenCalled();
        await expect(storage.removeItem('like520_cc_draft_k_another')).rejects.toThrow('不匹配');
    } finally {
        other.removeItem(logical!);
        view.removeItem(logical!);
    }
});

it('草稿键不匹配和旧数据损坏时都不覆盖原文', async () => {
    const key = 'like520_cc_draft_k_u_two:vr_user';
    const storage = createCreatorDraftStorage('u_one', key, localStorage, vi.fn());
    expect(() => storage.getItem(key)).toThrow('不匹配');
    await expect(storage.setItem(key, '{}')).rejects.toThrow('不匹配');
    const removeItem = vi.fn(), setTimeout = vi.fn();
    const context = {
        IS_EMBEDDED: true, creatorDraftEnabled: true, LIKE520_DRAFT_KEY: 'vr_user',
        window: {}, localStorage: { getItem: () => '{', removeItem }, setTimeout, console: { warn: vi.fn() },
    };
    const api = runInNewContext(draftCode + ';({ tryLoadDraft, saveDraft, clearDraft })', context);
    expect(api.tryLoadDraft()).toBe(false);
    api.saveDraft();
    await api.clearDraft();
    expect(removeItem).not.toHaveBeenCalled();
    expect(setTimeout).not.toHaveBeenCalled();
});
it('restore button reapplies a full saved snapshot and never confirms or overwrites host data', () => {
    const button: any = {};
    const saved = {selected:{skin:'skin_1'}, tintColor:{skin:{color:'#f0d3bb'}}, flipped:{fronthair:true}};
    const apply = vi.fn(() => true), clear = vi.fn(), render = vi.fn();
    const code = section("document.getElementById('btnRestoreSaved').onclick", 'document.getElementById("btnSave").onclick');
    runInNewContext(code, {document:{getElementById:()=>button}, LIKE520_SAVED_STATE:saved, applyFullState:apply, clearDraft:clear, renderPanel:render, renderCharacter:render, toast:vi.fn()});
    button.onclick();
    expect(apply).toHaveBeenCalledWith(saved); expect(clear).toHaveBeenCalledOnce(); expect(render).toHaveBeenCalledTimes(2);
});
