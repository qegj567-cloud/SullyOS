// @vitest-environment jsdom
import { settleTurns } from './testSettle';
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {describe, it, expect, vi} from 'vitest';
import {DB} from './db';
import {readLibraryDecorations, saveLibraryDecoration, writeDecorationOrigin} from './decorationLibrary';
import {replaceWorkshopCss} from './decorationWorkshop';
import {renderChatDecorationSample} from '../components/chat/ChatDecorationSample';

vi.mock('../hooks/useLocalBackHandler', () => ({useLocalBackHandler: () => {}}));
vi.mock('../components/share/BeautyPresetPreview', () => ({default: () => null}));
vi.mock('../components/chat/ChatLayoutSettings', () => ({default: () => null}));
vi.mock('../components/chat/AvatarFrameImageEditor', () => ({default: () => null}));
vi.mock('../components/chat/CssCodeEditor', () => ({default: () => null}));
vi.mock('../components/chat/DecorationPresetThumb', () => ({
    DecorationMiniPreview: () => null,
    default: ({entry, onChoose}: any) => React.createElement('button', {'data-choose': entry.name, onClick: onChoose}, entry.name),
}));

import BeautyShareChannel from '../components/appearance/BeautyShareChannel';
import ChatAppearanceWardrobe from '../components/chat/ChatAppearanceWardrobe';
import DecorationDraftEditor from '../components/chat/DecorationDraftEditor';
import {OSPreviewProvider} from '../context/OSContext';
import {mergeChatFineTune} from './chatFineTuneCss';
import {PRESET_THEMES} from '../components/chat/ChatConstants';
import type {CharacterProfile} from '../types';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

async function waitForUi(ready: () => boolean) {
    for (let attempt = 0; attempt < 50 && !ready(); attempt++) {
        await act(async () => { await settleTurns(20); });
    }
    expect(ready()).toBe(true);
}

const makeFramePreset = (name: string, url: string) => ({
    format: 'sullyos-chat-decoration' as const,
    version: 1 as const,
    name,
    parts: {css: replaceWorkshopCss('', 'avatar', `.sully-chat-avatar-wrap::after { content: ""; background: url("${url}"); }`)},
});

it('聊天装扮的「我」允许单独显示禁止二改白框下的角色头像', async () => {
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const css = '.sully-chat-avatar-wrap{display:none!important}.sully-chat-timestamp{color:green}';
    const key = 'test-locked-avatar-choice';
    const origin = {kind:'imported' as const,credit:'白框作者',allowRemix:false,allowRedistribute:false};
    await writeDecorationOrigin(key,origin);
    let char = {id:'locked-avatar',name:'阿月',chromeCustomCss:css,chatFineTune:{enabled:false,chatBubbleFontSize:16}} as CharacterProfile;
    await DB.saveAsset('decoration_applied_'+char.id,key);
    const updateCharacter = vi.fn((id:string, update:(previous:CharacterProfile)=>Partial<CharacterProfile>) => {
        expect(id).toBe(char.id);
        char={...char,...update(char)};
    });
    const os={characters:[char],theme:{chatBubbleFontSize:13},activeCharacterId:char.id,customThemes:[],customIcons:{},
        appearancePresets:[],updateCharacter,registerBackHandler:()=>()=>{},closeApp:()=>{}} as any;
    const host=document.createElement('div');
    document.body.append(host);
    const root=createRoot(host);
    try {
        await act(async()=>root.render(React.createElement(OSPreviewProvider,{value:os},React.createElement(ChatAppearanceWardrobe,{
            character:char,theme:os.theme,themes:[PRESET_THEMES.default],updateCharacter:vi.fn(),updateTheme:vi.fn(),
            onSaveBubble:vi.fn(),onBgUpload:vi.fn(),onOpenWorkshop:vi.fn(),onClose:vi.fn(),
        }))));
        await act(async()=>document.querySelector<HTMLButtonElement>('[aria-label="我 · 当前搭配"]')!.click());
        await waitForUi(()=>!!document.querySelector('[aria-label="调整个人头像"]'));
        await act(async()=>document.querySelector<HTMLButtonElement>('[aria-label="调整个人头像"]')!.click());
        const button=(label:string)=>Array.from(document.querySelectorAll<HTMLButtonElement>('.decoration-draft button')).find(b=>b.textContent===label)!;
        await act(async()=>button('全部显示').click());
        expect(updateCharacter).toHaveBeenCalledOnce();
        expect(mergeChatFineTune(os.theme,char.chatFineTune)).toMatchObject({chatAvatarLayoutManual:true,chatAvatarVisibility:'both',chatBubbleFontSize:13});
        expect(char.chatFineTune?.enabled).toBe(false);
        expect(char.chromeCustomCss).toBe(css);
        expect(await DB.getAsset('decoration_applied_'+char.id)).toBe(key);
        expect(button('保存当前搭配').disabled).toBe(true);
        expect(button('应用搭配').disabled).toBe(true);
        expect(document.body.querySelector('textarea')).toBeNull();
    } finally {
        await act(async()=>root.unmount());
        host.remove();
        vi.unstubAllGlobals();
    }
});

describe('dual avatar frame wardrobe & outfit workflow', () => {
    it('lets outfit composer pick separate user and role frames and preserves per-side remix locks on sequential apply', async () => {
        const frameRole = makeFramePreset('伤到我了', 'https://example.com/hurt.png');
        const frameUser = makeFramePreset('我的头像框', 'https://example.com/mine.png');
        const idRole = await saveLibraryDecoration(frameRole, {kind: 'imported', credit: '作者甲', allowRemix: false, allowRedistribute: false});
        const idUser = await saveLibraryDecoration(frameUser, {kind: 'self'});
        await writeDecorationOrigin(idRole, {kind: 'imported', credit: '作者甲', allowRemix: false, allowRedistribute: false});
        await writeDecorationOrigin(idUser, {kind: 'self'});

        let currentChar: any = {id: 'sully', name: 'Sully', avatar: '', chromeCustomCss: ''};
        const host = document.createElement('div');
        document.body.append(host);
        const root = createRoot(host);
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        vi.stubGlobal('IntersectionObserver', class {
            cb: any;
            constructor(cb: any) { this.cb = cb; }
            observe() { this.cb([{isIntersecting: true}]); }
            disconnect() {}
        });

        const makeOs = () => ({
            theme: {},
            characters: [currentChar],
            activeCharacterId: 'sully',
            customThemes: [],
            customIcons: {},
            appearancePresets: [],
            registerBackHandler: () => () => {},
            closeApp: () => {},
            exportAppearancePreset: async () => new Blob(),
            importAppearancePreset: async () => '',
            updateTheme: async () => {},
            updateCharacter: async (_id: string, patch: any) => { currentChar = {...currentChar, ...patch}; },
            addCustomTheme: async () => {},
        } as any);

        HTMLDialogElement.prototype.showModal ??= function () { this.setAttribute('open', ''); };
        HTMLDialogElement.prototype.close ??= function () { this.removeAttribute('open'); };
        const changeSelect = (el: HTMLSelectElement, val: string) => {
            Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, val);
            el.dispatchEvent(new Event('change', {bubbles: true}));
        };

        try {
            // 1. Outfit composer: pick separate frames for role and user via the target toggle
            const onApply = vi.fn();
            const editableRole = makeFramePreset('角色框', 'https://example.com/role-edit.png');
            const editableUser = makeFramePreset('用户框', 'https://example.com/user-edit.png');
            const sources = [
                {id: 'src-role', name: '角色框', kind: 'chat-decoration' as const, categories: ['chat', 'avatar'] as any, contents: '头像框', attributionKey: async () => 'src-role', read: async () => editableRole},
                {id: 'src-user', name: '用户框', kind: 'chat-decoration' as const, categories: ['chat', 'avatar'] as any, contents: '头像框', attributionKey: async () => 'src-user', read: async () => editableUser},
            ];
            await writeDecorationOrigin('src-role', {kind: 'self'});
            await writeDecorationOrigin('src-user', {kind: 'self'});

            await act(async () => root.render(React.createElement(DecorationDraftEditor, {
                preset: {format: 'sullyos-chat-decoration', version: 1, name: 'Sully的搭配', parts: {css: ''}},
                origin: {kind: 'self'},
                theme: {} as any,
                sources,
                onOpenWorkshop: () => {},
                onClose: () => {},
                onSaved: () => {},
                onApply,
            })));

            const openAvatarShelf = () => Array.from(document.querySelectorAll('.decoration-current-grid button')).find(b => b.textContent?.includes('头像框')) as HTMLButtonElement;
            await act(async () => openAvatarShelf().click());
            const aiToggle = Array.from(document.querySelectorAll('.decoration-avatar-target button')).find(b => b.textContent === '角色使用（TA）') as HTMLButtonElement;
            expect(aiToggle).toBeTruthy();
            await act(async () => aiToggle.click());
            await act(async () => (document.querySelector('[data-choose="角色框"]') as HTMLButtonElement).click());

            await act(async () => openAvatarShelf().click());
            const userToggle = Array.from(document.querySelectorAll('.decoration-avatar-target button')).find(b => b.textContent === '用户使用（我）') as HTMLButtonElement;
            await act(async () => userToggle.click());
            await act(async () => (document.querySelector('[data-choose="用户框"]') as HTMLButtonElement).click());

            const applyOutfitBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent === '应用搭配') as HTMLButtonElement;
            await act(async () => applyOutfitBtn.click());
            expect(onApply).toHaveBeenCalledTimes(1);
            const builtCss = onApply.mock.calls[0][0].parts.css as string;
            expect(builtCss).toContain('role-edit.png');
            expect(builtCss).toContain('message-ai');
            expect(builtCss).toContain('user-edit.png');
            expect(builtCss).toContain('message-user');

            // Thumbnail renders both avatars side by side when user and role wear different frames
            const thumb = renderChatDecorationSample(onApply.mock.calls[0][0], 'conversation', 'avatar');
            expect(thumb.markup).toContain('sample-avatar-pair');
            expect(thumb.markup).toContain('sully-chat-message-ai');
            expect(thumb.markup).toContain('sully-chat-message-user');

            // 2. Sequential wardrobe apply preserves both frames AND keeps the first author's no-remix lock
            await act(async () => root.render(React.createElement(OSPreviewProvider, {value: makeOs()}, React.createElement(BeautyShareChannel, {
                presets: [],
                onExport: async () => new Blob(),
                onImport: async () => '',
                onBusyChange: () => {},
                targetCharacterId: 'sully',
                initialCategory: 'avatar',
            }))));
            await waitForUi(() => !!document.querySelector('[aria-label="预览 伤到我了"]'));

            // Apply frame 1 to role (TA)
            await act(async () => (document.querySelector('[aria-label="预览 伤到我了"]') as HTMLButtonElement).click());
            await waitForUi(() => Array.from(document.querySelectorAll('dialog button')).some(b => b.textContent === '立即应用' && !(b as HTMLButtonElement).disabled));
            await act(async () => (Array.from(document.querySelectorAll('dialog button')).find(b => b.textContent === '立即应用') as HTMLButtonElement).click());
            await waitForUi(() => !!document.querySelector('[aria-label="头像框应用对象"]'));
            await act(async () => changeSelect(document.querySelector('[aria-label="头像框应用对象"]') as HTMLSelectElement, 'ai'));
            await act(async () => (Array.from(document.querySelectorAll('[role="dialog"] button')).find(b => b.textContent === '立即应用') as HTMLButtonElement).click());
            await waitForUi(() => currentChar.chromeCustomCss.includes('hurt.png'));

            // Re-render with updated character and apply frame 2 to user (我)
            await act(async () => root.render(React.createElement(OSPreviewProvider, {value: makeOs()}, React.createElement(BeautyShareChannel, {
                presets: [],
                onExport: async () => new Blob(),
                onImport: async () => '',
                onBusyChange: () => {},
                targetCharacterId: 'sully',
                initialCategory: 'avatar',
            }))));
            await act(async () => (document.querySelector('[aria-label="预览 我的头像框"]') as HTMLButtonElement).click());
            await waitForUi(() => Array.from(document.querySelectorAll('dialog button')).some(b => b.textContent === '立即应用' && !(b as HTMLButtonElement).disabled));
            await act(async () => (Array.from(document.querySelectorAll('dialog button')).find(b => b.textContent === '立即应用') as HTMLButtonElement).click());
            await waitForUi(() => !!document.querySelector('[aria-label="头像框应用对象"]'));
            await act(async () => changeSelect(document.querySelector('[aria-label="头像框应用对象"]') as HTMLSelectElement, 'user'));
            await act(async () => (Array.from(document.querySelectorAll('[role="dialog"] button')).find(b => b.textContent === '立即应用') as HTMLButtonElement).click());
            await waitForUi(() => currentChar.chromeCustomCss.includes('mine.png'));

            expect(currentChar.chromeCustomCss).toContain('hurt.png');
            expect(currentChar.chromeCustomCss).toContain('mine.png');
            const savedSlots = JSON.parse((await DB.getAsset('decoration_slots_sully')) || '{}');
            expect(Object.keys(savedSlots)).toEqual(expect.arrayContaining(['css:avatar:ai', 'css:avatar:user']));
            expect(savedSlots['css:avatar:ai']).not.toBe(savedSlots['css:avatar:user']);

            // Deleting a claimed frame only removes the collection item after explicit confirmation.
            const frameActions = () => host.querySelector('[aria-label="我的头像框的操作"]')!;
            const clickAction = async (label: string) => {
                const button = Array.from(frameActions().querySelectorAll('button')).find(b => b.textContent === label);
                expect(button).toBeTruthy();
                await act(async () => button!.click());
            };
            const clickDialog = async (label: string) => {
                await waitForUi(() => !!document.body.querySelector('.beauty-confirm-dialog'));
                const button = Array.from(document.body.querySelectorAll('.beauty-confirm-dialog button')).find(b => b.textContent === label);
                expect(button).toBeTruthy();
                await act(async () => (button as HTMLButtonElement).click());
            };
            await clickAction('删除');
            await clickDialog('取消');
            expect((await readLibraryDecorations()).some(p => p._libraryId === idUser)).toBe(true);

            // Re-render with both frames active: both cards show "使用中", and opening "我的搭配" still locks remix because role frame forbids remix
            await act(async () => root.render(React.createElement(OSPreviewProvider, {value: makeOs()}, React.createElement(BeautyShareChannel, {
                presets: [],
                onExport: async () => new Blob(),
                onImport: async () => '',
                onBusyChange: () => {},
                targetCharacterId: 'sully',
                initialCategory: 'avatar',
            }))));
            await waitForUi(() => document.querySelectorAll('.wardrobe-usage').length === 2);
            expect(Array.from(document.querySelectorAll('.wardrobe-usage')).map(el => el.textContent)).toEqual(['使用中', '使用中']);
            await act(async () => (document.querySelector('[aria-label="我 · 当前搭配"]') as HTMLButtonElement).click());
            await waitForUi(() => !!document.body.textContent?.includes('当前搭配包含禁止二改的作品'));

            // Close draft, restore default for avatar category, and confirm "我的搭配" is no longer deadlocked by stale applied lock
            await act(async () => (Array.from(document.querySelectorAll('.decoration-draft header button')).find(b => b.textContent?.includes('返回')) as HTMLButtonElement).click());
            await act(async () => (Array.from(document.querySelectorAll('.wardrobe-file-actions button')).find(b => b.textContent === '摘下头像框') as HTMLButtonElement).click());
            await waitForUi(() => !!host.querySelector('[aria-label="确认摘下"]'));
            await act(async () => (Array.from(host.querySelectorAll('[aria-label="确认摘下"] button')).find(b => b.textContent === '确认摘下') as HTMLButtonElement).click());
            await waitForUi(() => !currentChar.chromeCustomCss.includes('hurt.png'));
            await act(async () => root.render(React.createElement(OSPreviewProvider, {value: makeOs()}, React.createElement(BeautyShareChannel, {
                presets: [],
                onExport: async () => new Blob(),
                onImport: async () => '',
                onBusyChange: () => {},
                targetCharacterId: 'sully',
                initialCategory: 'avatar',
            }))));
            await act(async () => (document.querySelector('[aria-label="我 · 当前搭配"]') as HTMLButtonElement).click());
            await waitForUi(() => !!document.querySelector('.decoration-draft'));
            expect(document.body.textContent).not.toContain('当前搭配包含禁止二改的作品');

            await act(async () => (Array.from(document.querySelectorAll('.decoration-draft header button')).find(b => b.textContent?.includes('返回')) as HTMLButtonElement).click());
            await clickAction('删除');
            await clickDialog('删除');
            await waitForUi(() => !host.querySelector('[aria-label="我的头像框的操作"]'));
            expect((await readLibraryDecorations()).some(p => p._libraryId === idUser)).toBe(false);
            expect((await readLibraryDecorations()).some(p => p._libraryId === idRole)).toBe(true);

            // Mixed CSS frame on role + legacy bubble avatarDecoration on user renders dual-avatar preview
            const mixedThumb = renderChatDecorationSample({
                format: 'sullyos-chat-decoration',
                version: 1,
                name: '混搭双框',
                parts: {
                    css: replaceWorkshopCss('', 'avatar', '.sully-chat-avatar-wrap:where(.sully-chat-message-ai *)::after { content: ""; }'),
                    bubbles: {
                        id: 'mixed',
                        name: '混搭气泡',
                        type: 'custom',
                        user: {backgroundColor: '#fff', textColor: '#000', borderRadius: 20, opacity: 1, avatarDecoration: 'https://example.com/bubble-user.png'},
                        ai: {backgroundColor: '#fff', textColor: '#000', borderRadius: 20, opacity: 1},
                    },
                },
            }, 'conversation', 'avatar');
            expect(mixedThumb.markup).toContain('sample-avatar-pair');
            expect(mixedThumb.markup).toContain('https://example.com/bubble-user.png');
        } finally {
            await act(async () => root.unmount());
            host.remove();
            vi.unstubAllGlobals();
        }
    });
});
