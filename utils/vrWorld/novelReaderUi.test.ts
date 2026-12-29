// @vitest-environment jsdom
import { settleTurns } from '../testSettle';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DB } from '../db';
import { buildAnnotation, buildNovelAsync } from './novel';
import { VRNovelReader } from '../../apps/vrWorld/VRNovelReader';
import type { CharacterProfile } from '../../types';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const novel = await buildNovelAsync('夜航船', '第一段春水初生。\n\n第二段春林初盛。');

describe('VRNovelReader · 书内批注编辑与删除交互', () => {
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;
    const characters = [
        { id: 'char_1', name: '苏离' },
        { id: 'char_2', name: '陆星' },
    ] as CharacterProfile[];

    beforeEach(async () => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
        await DB.deleteVRNovel(novel.id);
        await DB.saveVRNovel(novel);
    });

    afterEach(async () => {
        await act(async () => {
            root.unmount();
        });
        container.remove();
        document.body.innerHTML = '';
        await DB.deleteVRNovel(novel.id);
    });

    const flush = async () => {
        await act(async () => {
            await settleTurns();
        });
    };

    it.each([
        ['page', false], ['scroll', false], ['page', true],
    ] as const)('在 %s 模式（原文预览 %s）逐段缩进，同一片段内的换行不改变批注锚点', async (mode, peek) => {
        localStorage.setItem('vr_reader_mode', mode);
        const lines = ['顶格的第一段。', '“带 引号的第二段。”', '原有缩进的第三段。'];
        const text = lines[0] + '\r\n  ' + lines[1] + '\n\n　　' + lines[2];
        const stored = { ...novel, segments: [{ idx: 0, chars: text.length, text }] };
        const ann = buildAnnotation({ novelId: novel.id, segIdx: 0, authorId: 'char_1', authorName: '苏离', content: '这段的批注' });
        await DB.saveVRAnnotation(ann);
        try {
            await act(async () => {
                root.render(React.createElement(VRNovelReader, { novel: stored, characters, initialSeg: 0, peek, onClose: () => {} }));
            });
            await flush();
            const anchor = container.querySelector('[data-seg="0"]')!;
            const paragraphs = Array.from(anchor.querySelectorAll<HTMLParagraphElement>('p')).filter(p => p.style.textIndent === '2em');
            expect(paragraphs.map(p => p.textContent)).toEqual(lines);
            expect(container.querySelectorAll('[data-seg]')).toHaveLength(1);
            expect(anchor.querySelector(`[data-annotation-id="${ann.id}"]`)).toBeTruthy();
        } finally {
            localStorage.removeItem('vr_reader_mode');
        }
    });

    it('支持右键/长按打开批注菜单，编辑保存后即时刷新，删除需二次确认且取消保留现场', async () => {
        const ann1 = {
            ...buildAnnotation({ novelId: novel.id, segIdx: 0, authorId: 'char_1', authorName: '苏离', content: '抽风的OOC原批注' }),
            id: 'vrann_ui_1',
            createdAt: 1000,
        };
        const ann2 = {
            ...buildAnnotation({ novelId: novel.id, segIdx: 0, authorId: 'char_2', authorName: '陆星', content: '附议你说的', targetAnnotationId: ann1.id }),
            id: 'vrann_ui_2',
            createdAt: 1100,
        };
        await DB.saveVRAnnotation(ann1);
        await DB.saveVRAnnotation(ann2);

        await act(async () => {
            root.render(React.createElement(VRNovelReader, { novel, characters, onClose: () => {} }));
        });
        await flush();

        expect(container.textContent).toContain('抽风的OOC原批注');
        expect(container.textContent).toContain('回应');

        const annNode = container.querySelector(`[data-annotation-id="${ann1.id}"]`) as HTMLElement;
        expect(annNode).toBeTruthy();
        await act(async () => {
            annNode.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        });

        const editBtn = Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === '编辑批注');
        expect(editBtn).toBeTruthy();
        await act(async () => {
            editBtn!.click();
        });

        const textarea = document.body.querySelector('textarea[aria-label="批注内容"]') as HTMLTextAreaElement;
        expect(textarea).toBeTruthy();
        expect(textarea.value).toBe('抽风的OOC原批注');

        await act(async () => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
            setter.call(textarea, '改回贴合苏离性格的温和批注');
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const saveBtn = Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === '保存');
        await act(async () => {
            saveBtn!.click();
        });
        await flush();

        expect(container.textContent).toContain('改回贴合苏离性格的温和批注');
        expect(container.textContent).not.toContain('抽风的OOC原批注');
        expect((await DB.getVRAnnotations(novel.id)).find(a => a.id === ann1.id)?.content).toBe('改回贴合苏离性格的温和批注');

        const updatedNode = container.querySelector(`[data-annotation-id="${ann1.id}"]`) as HTMLElement;
        await act(async () => {
            updatedNode.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        });
        const delBtn = Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === '删除批注');
        await act(async () => {
            delBtn!.click();
        });
        await flush();

        const cancelConfirm = Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === '取消');
        expect(cancelConfirm).toBeTruthy();
        await act(async () => {
            cancelConfirm!.click();
        });
        await flush();
        expect(container.textContent).toContain('改回贴合苏离性格的温和批注');

        await act(async () => {
            updatedNode.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        });
        const delBtn2 = Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === '删除批注');
        await act(async () => {
            delBtn2!.click();
        });
        await flush();

        const confirmDelete = Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === '删除');
        expect(confirmDelete).toBeTruthy();
        await act(async () => {
            confirmDelete!.click();
        });
        await flush();

        expect(container.textContent).not.toContain('改回贴合苏离性格的温和批注');
        expect(container.textContent).toContain('附议你说的');
        expect(container.textContent).not.toContain('回应');
        expect((await DB.getVRAnnotations(novel.id)).map(a => a.id)).toEqual([ann2.id]);
    });
});
