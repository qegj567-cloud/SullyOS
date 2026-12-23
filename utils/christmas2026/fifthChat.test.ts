// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ChristmasEventCard from '../../components/chat/ChristmasEventCard';
import type { CharacterProfile, UserProfile } from '../../types';
import { createChristmasChatMessagePair, formatChristmasEventCardForContext, makeWindowCard, tryParseChristmasEventChatCard } from '../christmasChatCard';
import { ChatPrompts } from '../chatPrompts';
import { normalizeMessageContent } from '../messageFormat';
import { DB } from '../db';
import { handleLocalBack } from '../localBackHandlers';
import { resolveCharacterUser } from '../userPersona';
import { fifthLaneOf, makeNight, saveAlbum, type Night } from './fifthBook';
import { saveChristmasChatPair } from './records';

const os = vi.hoisted(() => ({ useOS: vi.fn() }));
vi.mock('../../context/OSContext', () => os);

const route = (id: string, stops = ['圣诞百货', '人类观察研究所', '雪夜电影院', '广场颁奖台', '街头木偶剧场']) =>
    makeWindowCard(id, '甲', '乙', stops, ['一起看烟花', '第五分钟']);

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('第五分钟 · 送回私聊的双人票', () => {
    it('旧票也能识别成第五分钟，只保留路线，零家店也能抵达咖啡馆', () => {
        const parsed = tryParseChristmasEventChatCard({
            ...route('old'), title: '圣诞约会', echoLines: ['信件原文'], summary: '私人回答', drawing: ['一只小狗'],
        })!;
        expect(JSON.stringify(parsed)).not.toMatch(/信件原文|私人回答|一只小狗/);
        expect(formatChristmasEventCardForContext(parsed, 'char')).toContain('你和乙');
        expect(formatChristmasEventCardForContext(parsed)).toContain('甲和乙');
        expect(parsed.summary).toContain('圣诞百货、人类观察研究所、雪夜电影院、广场颁奖台、街头木偶剧场');
        const markup = renderToStaticMarkup(createElement(ChristmasEventCard, {card: parsed}));
        expect(markup).toContain('data-edition="fifth-minute"');
        expect(markup).toContain('平安夜　·　23:55 → 00:00');
        expect(markup).not.toMatch(/商场|活动说明|市集时间/);
        expect(markup).toContain('圣诞夜市');
        expect(markup).toContain('零点烟花');
        expect(markup).not.toMatch(/重温这晚|选了|最后的选择/);
        expect(route('none', []).summary).toContain('街角咖啡馆');
        expect(route('none', []).summary).not.toMatch(/选择|逛过/);
    });

    it('节后带回旧票根，真实消息时间保留，私聊和归档单独读祝福也知道来源', () => {
        const sent = Date.UTC(2027, 0, 9, 8);
        const [stub, blessing] = createChristmasChatMessagePair('role', {...route('winter'), summary:'刚刚一起过了平安夜'}, '圣诞快乐。', sent);
        const ticket = {...stub, id:1};
        const wish = {...blessing, id:2};
        const card = tryParseChristmasEventChatCard(JSON.parse(ticket.content))!;
        expect(card.timestamp).toBe(sent);
        expect(wish.timestamp).toBe(sent + 1);
        const char: CharacterProfile = {id:'role', name:'甲', memories:[], avatar:'', description:'', systemPrompt:'隔着时空通信'};
        const user: UserProfile = {name:'乙', avatar:'', bio:''};
        const history = (message: typeof ticket | typeof wish) =>
            ChatPrompts.buildMessageHistory([message], 10, char, user, []).apiMessages[0].content;
        for (const text of [history(ticket), normalizeMessageContent(ticket,'甲','乙'),formatChristmasEventCardForContext(card)]) {
            expect(text).toContain('一起逛了「怪奇圣诞夜市」');
            expect(text).toContain('平安夜是市集时间');
            expect(text).toContain('票根本身不代表线下见过面');
            expect(text).not.toContain('刚刚一起过了平安夜');
        }
        for (const text of [history(wish), normalizeMessageContent(wish,'甲','乙')]) {
            expect(text).toContain('当时的祝福');
            expect(text).toContain('圣诞快乐。');
        }
        expect(wish.content).toBe('圣诞快乐。');
        const plain = {...wish, metadata:{...wish.metadata, isReturnMessage:false}};
        expect(normalizeMessageContent(plain,'甲','乙')).toBe(wish.content);
    });

    it('写卡后中断，连续点两次重试只补祝福。再寄一场不会覆盖原来的卡和祝福', async () => {
        const id = crypto.randomUUID();
        const first = {card:route('first'), message:'第一晚的祝福'};
        const second = {card:route('second', []), message:'第二晚的祝福'};
        const saveOnce = DB.saveMessageOnce;
        const save = vi.spyOn(DB, 'saveMessageOnce').mockImplementationOnce(saveOnce)
            .mockRejectedValueOnce(Error('interrupted'));
        try {
            await expect(saveChristmasChatPair(id, first)).rejects.toThrow('interrupted');
        } finally {
            save.mockRestore();
        }
        expect((await DB.getMessagesByCharId(id,true)).map(m=>m.type)).toEqual(['score_card']);
        await Promise.all([saveChristmasChatPair(id,first), saveChristmasChatPair(id,first)]);
        await saveChristmasChatPair(id,second);
        const msgs = await DB.getMessagesByCharId(id,true);
        expect(msgs.map(m=>[m.type,m.metadata?.christmasRunId])).toEqual([
            ['score_card','first'], ['text','first'], ['score_card','second'], ['text','second'],
        ]);
        expect(msgs[1].content).toBe(first.message);
        expect(msgs[3].content).toBe(second.message);
    });

    it('从私聊重读较早一场，按身份精确查找，关闭返回原按钮，不请求模型', async () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
        const network = vi.fn();
        vi.stubGlobal('fetch', network);
        const char:CharacterProfile = {id:'role',name:'甲',userPersona:{name:'乙'},memories:[],avatar:'',description:'',systemPrompt:''};
        const userProfile:UserProfile = {name:'全局',avatar:'',bio:''};
        const lane = fifthLaneOf(char, resolveCharacterUser(userProfile,char));
        const past:Night[] = ['second','first'].map(id => ({
            ...makeNight(lane,true,true), id, stage:'album', sent:true,
            midnight:{narration:['窗外','雪落'],wake:'抬头。',wish:'祝福'+id},
            parcel:{present:'糖',reaction:'给。',letter:'私信'+id},
        }));
        char.specialMomentRecords = {christmas_2026: saveAlbum(undefined,lane,{version:1,past})};
        const original = JSON.stringify(char);
        os.useOS.mockReturnValue({characters:[char],userProfile,apiConfig:{}});
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        const click = async (sel:string) => act(async()=>{
            const button = document.querySelector<HTMLButtonElement>(sel)!;
            button.focus();
            button.click();
        });
        try {
            const replay = {charId:char.id,portal:(node:React.ReactNode)=>createPortal(node,document.body)};
            await act(async()=>root.render(createElement(ChristmasEventCard,{card:route('first'),replay})));
            const trigger = host.querySelector('button')!;
            trigger.focus();
            await act(async()=>{trigger.click(); await import('../../components/chat/FifthChatReplay');});
            await vi.waitFor(()=>expect(document.querySelector('[role="dialog"]')?.textContent).toContain('祝福first'));
            expect(document.querySelector('[data-act="mail"]')).toBeNull();
            await click('[data-act="reread"]');
            expect(document.body.textContent).toContain('私信first');
            expect(document.body.textContent).not.toContain('私信second');
            await act(async()=>{document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
            expect(document.body.textContent).not.toContain('私信first');
            await act(async()=>{handleLocalBack();});
            expect(document.querySelector('[role="dialog"]')).toBeNull();
            expect(document.activeElement).toBe(trigger);
            os.useOS.mockReturnValue({characters:[{...char,userPersona:{name:'丙'}}],userProfile,apiConfig:{}});
            await act(async()=>trigger.click());
            expect(document.body.textContent).toContain('找不到这一晚');
            expect(document.body.textContent).not.toContain('祝福first');
            expect(network).not.toHaveBeenCalled();
            expect(JSON.stringify(char)).toBe(original);
        } finally {
            await act(async()=>root.unmount());
            host.remove();
        }
    }, 20000);
});
