// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import StoryTheaterEditor from '../components/date/story/StoryTheaterEditor';
import StoryTheaterSession from '../components/date/story/StoryTheaterSession';
import { DB } from './db';
import { retrieveMemories } from './memoryPalace/pipeline';
import { createBlankStoryPreset, createStoryTheaterDraft, storyTheaterThreadId } from './storyTheater';
import type { CharacterProfile, StoryTheaterEntry } from '../types';

const os = vi.hoisted(() => ({
    theme: {}, addToast: vi.fn(), registerBackHandler: () => () => {}, updateCharacter: vi.fn(),
    userProfile: { name: '小满', avatar: '', bio: '' },
    characters: ['阿云', '小北'].map((name, idx) => ({
        id: 'actor-input-' + idx, name, systemPrompt: '设定' + name, avatar: '', memories: [],
        contextRangeMode: 'manual', contextLimit: 20, contextRangePolicyVersion: 1,
        memoryPalaceEnabled: true, memoryPalaceInjection: '过期的日常召回', roomPlatesInjection: '过期的门牌',
    })) as unknown as CharacterProfile[],
    apiConfig: { baseUrl: 'https://test.invalid', apiKey: 'test', model: 'test' },
    memoryPalaceConfig: { embedding: { baseUrl: 'test', apiKey: 'test', model: 'test', dimensions: 2 } },
}));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));
vi.mock('./memoryPalace/pipeline', async orig => ({
    ...await orig<typeof import('./memoryPalace/pipeline')>(),
    retrieveMemories: vi.fn(async (_messages: unknown[], charId: string) => '既有记忆' + charId),
}));
const [actor, mask] = os.characters;
const preset = createBlankStoryPreset();
preset.document.prompts.splice(3, 0, { id: 'persona', name: '面具', marker: 'user', enabled: true, role: 'system', content: '' });
let root: ReturnType<typeof createRoot>, host: HTMLDivElement, entry: StoryTheaterEntry;
beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    HTMLElement.prototype.scrollIntoView = vi.fn();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    entry = { ...createStoryTheaterDraft(), title: '渡口', archiveMode: 'manual', characterIds: [actor.id],
        mask: { type: 'character', id: mask.id }, characterContextLimits: { [actor.id]: 1, [mask.id]: 0 } };
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    vi.unstubAllGlobals();
});

it.each([true, false])('模式和身份锁定为 %s 时重复选择虚构剧场不关闭记忆输入，保存时保留角色面具的 0 条原文', async (locked: boolean) => {
    const save = vi.fn();
    await act(async () => root.render(React.createElement(StoryTheaterEditor, {
        initial: entry, characters: os.characters, user: os.userProfile, masks: [], presets: [preset],
        modeLocked: locked, maskLocked: locked, onCancel: vi.fn(), onSave: save,
        onManualArchive: vi.fn(), onImportPreset: vi.fn(), onOpenMaskBox: vi.fn(), onEditPreset: vi.fn(),
    })));
    const toggle = host.querySelector<HTMLButtonElement>('[aria-label="记忆输入"]')!;
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    act(() => toggle.click());
    const fiction = Array.from(host.querySelectorAll('button')).find(button => button.textContent === '虚构剧场')!;
    expect(fiction.disabled).toBe(locked);
    expect(fiction.getAttribute('aria-pressed')).toBe('true');
    act(() => fiction.click());
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    const limits = Array.from(host.querySelectorAll<HTMLInputElement>('label input[type=number]'))
        .filter(input => input.closest('label')?.textContent?.includes('最近原文'));
    expect(limits.map(input => input.value)).toEqual(['1', '0']);
    await act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === '保存并进入')!.click());
    expect(save.mock.calls[0][0]).toMatchObject({ carryCharacterMemory: true, writesToCharacterMemory: false,
        characterContextLimits: entry.characterContextLimits });
});

it.each([true, false])('记忆输入为 %s 时核对续写请求和落盘原文', async (enabled: boolean) => {
    const send = vi.fn(async (_url: string, _request: RequestInit) =>
        new Response(JSON.stringify({ choices: [{ message: { content: '冬至夜交接兵符' } }] })));
    vi.stubGlobal('fetch', send);
    entry.carryCharacterMemory = enabled;
    await DB.saveStoryTheater(entry);
    for (const [charId, content] of [[actor.id, '超出范围'], [actor.id, '青梅伞'], [mask.id, '不附上的面具对话']]) {
        await DB.saveMessage({ charId, content, role: 'assistant', type: 'text', metadata: { source: 'chat' } });
    }
    const originals = () => Promise.all(os.characters.map(char => DB.getMessagesByCharId(char.id, true)));
    const before = await originals();
    await act(async () => root.render(React.createElement(StoryTheaterSession, {
        entry, preset, masks: [], onBack: vi.fn(), onEdit: vi.fn(), archiveError: '',
        onArchiveSaved: vi.fn(), onArchiveError: vi.fn(), onEntryChange: vi.fn(),
    })));
    const button = host.querySelector<HTMLButtonElement>('[aria-label="继续当前剧情"]')!;
    await act(async () => { await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true); });
    expect(button.disabled).toBe(false);
    await act(async () => {
        button.click();
        await vi.waitFor(async () => {
            expect((await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true)).at(-1)?.content).toContain('冬至夜交接兵符');
        });
    });
    expect(send).toHaveBeenCalledTimes(1);
    const request = JSON.parse(String(send.mock.calls[0][1].body));
    const prompt = request.messages.map((m: {content: string}) => m.content).join('\n');
    expect(prompt).toContain('设定阿云');
    expect(prompt).not.toMatch(/过期的|超出范围|不附上的面具对话/);
    expect(retrieveMemories).toHaveBeenCalledTimes(enabled ? 2 : 0);
    if (enabled) {
        expect(prompt).toContain('青梅伞');
        expect(prompt).toContain('本分支各人物的知情范围');
        for (const { id } of os.characters) expect(prompt).toContain('既有记忆' + id);
        for (const args of vi.mocked(retrieveMemories).mock.calls) expect(args.at(-1)).toMatchObject({ fictionalInput: true });
    } else {
        expect(prompt).not.toMatch(/青梅伞|既有记忆actor-input|日常背景开始/);
    }
    expect(await originals()).toEqual(before);
    expect(os.updateCharacter).not.toHaveBeenCalled();
});
