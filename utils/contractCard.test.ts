import { describe, expect, it, vi } from 'vitest';
import type { Anniversary, Task, CharacterProfile } from '../types';
import { ChatPrompts } from './chatPrompts';
import { ChatParser } from './chatParser';
import { ContextBuilder } from './context';
import { classifyLLMOutput } from '../worker/amsg/src/classifier';
import { DB } from './db';
import { anniversaryHint, formatContractCardForContext, taskCard } from './contractCard';
import { buildLifeRecordInjection } from './lifeRecords';
import { getLocalDateKey, addLocalDays } from './localDate';
import { normalizeMessageContent, formatMessageForPrompt } from './messageFormat';

const today = getLocalDateKey();
function capsule(id:string): Task {
    return {id, title:'冬日来信', supervisorId:id, tone:'gentle', createdAt:1, deadline:addLocalDays(today,1), isCompleted:false,
        pactKind:'capsule', createdBy:'char', capsuleNote:'只能在拆封后看见'};
}
describe('私聊与记忆中的时光契约',()=>{
    it('重复交付只生成一封信，创建卡在解锁日之后也不带信文',async()=>{
        const task = capsule('card-replay');
        await Promise.all([DB.saveContractTask(task,undefined,true),DB.saveContractTask(task,undefined,true)]);
        const [msg,...others] = await DB.getMessagesByCharId(task.id,true);
        expect(others).toHaveLength(0);
        expect(JSON.stringify(msg)).not.toContain(task.capsuleNote);
        for (const author of ['user','char'] as const) {
            const unsafe = {...taskCard(task,'created',author),body:task.capsuleNote};
            expect(formatContractCardForContext(unsafe,'2099-01-01')).not.toContain(task.capsuleNote);
            expect(normalizeMessageContent({...msg,metadata:{contractCard:unsafe}},'TA','我')).not.toContain(task.capsuleNote);
        }
        expect(formatMessageForPrompt(msg,'TA','我')).toContain('未到解锁日前请勿提前剧透');
        const due = {...task,deadline:today};
        await DB.saveTask(due,task);
        await DB.saveContractTask({...due,isCompleted:true,completedAt:Date.now()},due);
        const history = await DB.getMessagesByCharId(task.id,true);
        expect(history).toHaveLength(2);
        expect(formatMessageForPrompt(history[1],'TA','我')).toContain(task.capsuleNote);
    });
    it('Worker 通知不带信文，含两个动作的重放只落两张卡，排程待确认',async()=>{
        const source = '留给未来。\n[[ACTION:CONTRACT | 胶囊 | 新年 | 2099-01-01 | 测试密封正文]]\n[[ACTION:CONTRACT | 日程 | 逛书店 | 2099-01-01 12:00]]';
        const result = classifyLLMOutput(source);
        expect(result.kind).toBe('finish');
        if (result.kind !== 'finish') throw Error('分类异常');
        expect(result.sanitizedBody).toBe('留给未来。');
        expect(result.directives.map(d=>d.type)).toEqual(['contract','contract']);
        const charId = 'contract-chat-replay';
        const receive = ()=>ChatParser.parseAndExecuteActions(source,charId,'TA',vi.fn(),undefined,'Europe/Paris',undefined,{activeMsg2:{messageId:'parcel'}});
        await receive(); await receive();
        const cards = await DB.getMessagesByCharId(charId,true);
        expect(cards).toHaveLength(2);
        expect(JSON.stringify(cards)).not.toContain('测试密封正文');
        const tasks = (await DB.getAllTasks()).filter(t=>t.supervisorId===charId);
        expect(tasks.find(t=>t.pactKind==='capsule')?.capsuleNote).toBe('测试密封正文');
        expect(tasks.find(t=>t.pactKind==='appointment')?.proposedAppointment?.charId).toBe(charId);
        expect(await DB.getContractRecords(charId)).toEqual([]);
        await DB.deleteTask(tasks[0].id); await receive();
        expect(await DB.getMessagesByCharId(charId,true)).toHaveLength(2);
        expect((await DB.getAllTasks()).some(t=>t.id===tasks[0].id)).toBe(false);
    });

    it('替换原卡，归档或手动删除后新增，删除留言不去修改已归档历史',async()=>{
        const original:Anniversary = {id:'card-note',charId:'card-note',date:today,title:'秋天'};
        const latest = async()=>(await DB.getAllAnniversaries(original.id))[0];
        const notes = ()=>DB.getMessagesByCharId(original.charId,true);
        await DB.saveAnniversary(original);
        await DB.saveAnniversaryThought(original,'第一句');
        const id = (await latest()).thoughtMessageId!;
        await DB.saveAnniversaryThought(await latest(),'第二句');
        expect((await notes()).map(m=>[m.id,m.metadata.contractCard.body])).toEqual([[id,'第二句']]);
        localStorage.setItem('mp_lastMsgId_'+original.charId,String(id));
        try {
            await DB.saveAnniversaryThought(await latest());
            expect((await notes())[0].metadata.contractCard.body).toBe('第二句');
            expect((await latest()).thoughtMessageId).toBeUndefined();
            await DB.saveAnniversaryThought(await latest(),'第三句');
            const third = (await latest()).thoughtMessageId!;
            await DB.deleteMessage(third);
            await DB.saveAnniversaryThought(await latest(),'第四句');
            expect((await latest()).thoughtMessageId).toBeGreaterThan(third);
            await DB.saveAnniversaryThought(await latest());
            expect((await notes()).map(m=>m.id)).toEqual([id]);
        } finally { localStorage.removeItem('mp_lastMsgId_'+original.charId); }
    });
    it('纪念日仅在所属分册和当地命中日注入，包含累计开始日',()=>{
        const event:Anniversary = {id:'a',charId:'r',title:'初见',kind:'elapsed',date:today};
        expect(anniversaryHint([event],'r',today)).toContain('初见');
        expect(anniversaryHint([event],'s',today)).toBe('');
        expect(anniversaryHint([event],'r',addLocalDays(today,1))).toBe('');
    });
    it('请求取数按角色索引和用户本地日期命中',async()=>{
        await DB.saveAnniversary({id:'today-role',charId:'today-role',title:'只在今天',date:today});
        const char: CharacterProfile = {id:'today-role',name:'TA',avatar:'',description:'朋友',memories:[],systemPrompt:'角色设定'};
        const user = {name:'我'} as import('../types').UserProfile;
        const privateParts = () => ChatPrompts.buildSystemPromptParts(char,user,[],[],[],[],undefined,undefined,undefined,undefined,undefined,undefined,{scene:'chat.private'});
        expect((await privateParts()).volatileState).toContain('[今日纪念日]');
        const app = await ContextBuilder.buildCharacterRequest({char,user,scene:'apps.timeContract'},[{role:'user',content:'请留言'}]);
        expect(JSON.stringify(app)).not.toContain('[今日纪念日]');
        expect(await ContextBuilder.todayAnniversaryHint('today-role')).toContain('[今日纪念日]');
        await DB.saveAnniversary({id:'today-role',charId:'today-role',title:'只在今天',date:addLocalDays(today,1)});
        expect((await privateParts()).volatileState).not.toContain('[今日纪念日]');
        expect(await ContextBuilder.todayAnniversaryHint('today-role')).toBe('');
    });

    it('待办按本地闭区间和开关注入，角色契约和已完成项除外',async()=>{
        const task:Task = {...capsule('todo-range'),pactKind:'personal',supervisorId:'',startDate:addLocalDays(today,-1),deadline:addLocalDays(today,1),title:'画稿',timeSlot:'晚上'};
        await DB.saveTask(task);
        await DB.saveTask({...task,id:'done',title:'已经做完',isCompleted:true});
        const char = {id:'reader',lifeRecordEnabled:true,lifeRecordWaterEnabled:false,lifeRecordSleepEnabled:false,lifeRecordDietEnabled:false,lifeRecordCustomEnabled:false,lifeRecordExpenseEnabled:false,lifeRecordPeriodEnabled:false,lifeRecordMedEnabled:false,lifeRecordExerciseEnabled:false} as CharacterProfile;
        const summary = ()=>buildLifeRecordInjection(char,'我',{forFirePack:false});
        expect(await summary()).toContain('今日用户待办：晚上 画稿（预计');
        expect(await summary()).not.toContain('已经做完');
        expect(await summary()).not.toContain('冬日来信');
        await DB.saveLifeRecordSettings({id:'main',hiddenModules:['todo']});
        expect(await summary()).toBe('');
        await DB.saveLifeRecordSettings({id:'main'});
        char.lifeRecordTodoEnabled = false;
        expect(await summary()).toBe('');
    });
});
