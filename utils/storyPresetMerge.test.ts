import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import type { StoryTheaterPresetPrompt as Prompt } from '../types';
import { DB } from './db';
import { shareOrDownloadFile } from './shareExport';
import {
    addStoryPresetGroup, BUILTIN_NIGHT_SCREENING_PRESET as latest, compileStoryPreset,
    downloadStoryPreset, duplicateStoryPreset, getStoryPresetPromptGroups, moveStoryPresetPromptToGroup, parseStoryTheaterPreset,
} from './storyTheater';
import { planStoryPresetMerge } from './storyPresetMerge';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';

vi.mock('./shareExport', () => ({ shareOrDownloadFile: vi.fn(async () => 'downloaded') }));
const extra: Prompt = { id: 'mine', name: '我的文风', enabled: true, role: 'system', content: '保留我的段落。' };
const name = '合并副本';

describe('夜班放映室合并去重', () => {
    it('保留新版顺序和新增条目，旧分组里的个人规则留在原位置，开关、正文和参数可单独取舍', () => {
        const source = duplicateStoryPreset(latest);
        const doc = source.document;
        doc.generation = { ...doc.generation, temperature: 0.3 };
        doc.assistantPrefill = '旧版预填';
        const edited = doc.prompts.find(p => p.id === 'nmj-v69-custom-plot')!;
        Object.assign(edited, { name: '我的剧情', content: '旧版改过', enabled: true, role: 'user' });
        const removed = 'nmj-v69-intimacy-control';
        doc.prompts = doc.prompts.filter(p => p.id !== removed);
        const end = 'nmj-v64-section-story-end';
        doc.prompts.splice(doc.prompts.findIndex(p => p.id === end), 0, extra, { ...extra, id: 'two', content: '第二条' });
        const before = JSON.stringify([source, latest]);
        const plan = planStoryPresetMerge(source);
        expect(plan.conflicts.map(c => c.current.id)).toEqual([edited.id]);
        expect(plan.generationChanged).toBe(true);
        expect(plan.switches.size).toBe(1);
        const merged = plan.merge({ name });
        expect(merged.builtIn).toBe(false);
        expect([source.id, latest.id]).not.toContain(merged.id);
        const prompts = merged.document.prompts;
        expect(prompts.length).toBe(latest.document.prompts.length + 2);
        expect(prompts.filter(p => !['mine','two'].includes(p.id))).toEqual(latest.document.prompts);
        const index = prompts.findIndex(p => p.id === end);
        expect(prompts.slice(index - 2, index).map(p => p.id)).toEqual(['mine', 'two']);
        expect(merged.document.generation).toEqual(latest.document.generation);
        const old = plan.merge({ name, keep: new Set([edited.id]), useSwitches: true, useGeneration: true });
        expect(old.document.prompts).toContainEqual(edited);
        expect(old.document.assistantPrefill).toBe(doc.assistantPrefill);
        expect(old.document.generation).toEqual(doc.generation);
        expect(old.document.prompts.some(p => p.id === removed)).toBe(true);
        expect(JSON.stringify([source, latest])).toBe(before);
    });

    it('同正文同角色去重，同名不同正文和不同消息位置保留，槽位及分组边界不重复注入', () => {
        const source = duplicateStoryPreset(latest);
        source.document = addStoryPresetGroup(source.document, '我的分组');
        const prompts = source.document.prompts;
        prompts.find(p => p.id === 'chatHistory')!.enabled = false;
        const first = latest.document.prompts.find(p => p.enabled && p.content)!;
        prompts.splice(-1, 0, extra, { ...extra }, { ...extra, id: 'other-id', content: '  保留我的段落。\r\n' },
            { ...extra, id: 'same-name', content: '另一段落', enabled: false },
            { ...extra, id: 'other-role', role: 'user' },
            { ...first, id: 'same-as-builtin' }, { ...extra, id: 'fake-history', marker: 'history' });
        const plan = planStoryPresetMerge(source);
        const merged = plan.merge({ name, useSwitches: true });
        expect(plan.additions.map(p => p.id)).toEqual(['mine', 'same-name', 'other-role']);
        const group = getStoryPresetPromptGroups(merged.document).at(-1)!;
        expect(group.label).toBe('我的分组');
        expect(group.promptIds.slice(1, -1)).toEqual(['mine', 'same-name', 'other-role']);
        expect(new Set(merged.document.prompts.map(p => p.id)).size).toBe(plan.total);
        const { messages } = compileStoryPreset({
            preset: merged, userName: '我', characterNames: ['甲'],
            slots: { actors: '甲', persona: '我', scenario: '车站', worldBefore: '', worldAfter: '' },
            historyMessages: [{ role: 'user', content: '上一层原文' }],
        });
        expect(messages.filter(m => m.content.includes(extra.content)).map(m => m.role)).toEqual(['system', 'user']);
        expect(messages.filter(m => m.content.includes('上一层原文'))).toHaveLength(1);
        expect(messages.some(m => m.content.includes('另一段落'))).toBe(false);
    });

    it('旧副本把内置条目移进自建组时，新版排回原位且不拆散自建组', () => {
        const source = duplicateStoryPreset(latest);
        const doc = addStoryPresetGroup(source.document, '自建组');
        const key = getStoryPresetPromptGroups(doc).at(-1)!.key;
        const id = 'nmj-v69-custom-plot';
        source.document = moveStoryPresetPromptToGroup(doc, id, key);
        source.document.prompts.splice(-1, 0, extra);
        const merged = planStoryPresetMerge(source).merge({ name });
        const groups = getStoryPresetPromptGroups(merged.document);
        expect(groups.find(g => g.key === 'story')?.promptIds).toContain(id);
        expect(groups.find(g => g.key === key)?.promptIds.slice(1, -1)).toEqual([extra.id]);
    });

    it('正常导出、重新导入和整库恢复都保留合并副本，重复升级不叠加条目', async () => {
        const source = duplicateStoryPreset(latest);
        source.document = addStoryPresetGroup(source.document, '新增规则');
        source.document.prompts.splice(-1, 0, extra);
        const copy = planStoryPresetMerge(source).merge({ name });
        await downloadStoryPreset(copy);
        const { content, fileName } = vi.mocked(shareOrDownloadFile).mock.calls[0][0];
        const imported = parseStoryTheaterPreset(String(content), fileName);
        expect(imported.document.prompts).toEqual(copy.document.prompts);
        expect(planStoryPresetMerge(imported).merge({ name }).document.prompts).toEqual(copy.document.prompts);
        await DB.saveStoryTheaterPreset(copy);
        const backup = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
        await DB.deleteStoryTheaterPreset(copy.id);
        await importUserSpaces(backup);
        expect(await DB.getStoryTheaterPresets()).toContainEqual(copy);
    });
});
