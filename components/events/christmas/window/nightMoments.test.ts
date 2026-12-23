import {describe,expect,it} from 'vitest';
import {initial,clock,type Trip} from './trip';
import {answerLine,conversationText,quietAfter,responseMood,tomorrowYes,type TalkState} from './windowDialogue';
import {midnightLine} from './nightMoments';
import {finaleLines} from './finaleLines';
import {printForFilm} from './reelPlan';
import {companion,stamp} from './ink';
import {windowLightSvg} from './WindowLight';

const t:Trip={...initial('winter'),stage:'stay',round:3,ending:undefined};
const reply=(answer:string):TalkState=>({step:'reply',thought:'alone',answer});
describe('窗边的第六分钟',()=>{
    it('keeps the player’s wish for company through the reply, midnight and the film',()=>{
        const talk=reply('我不想一个人了，明天来陪我吧');
        expect(responseMood(talk)).toBe('stay');
        expect(answerLine(talk)).toContain('明天我来');
        expect(quietAfter(talk)).not.toBe('');
        expect(midnightLine({...t,talk})).toContain('已经到了');
        expect(finaleLines({...t,talk},'甲','乙')[2]).toContain('盼着见你');
        expect(tomorrowYes(reply('当然想见你'))).toBe(true);
    });
    it.each(['明天我想自己待着','明天我不想见你','不约了','明天没空','不要跟我见面'])('respects a clear refusal, %s',answer=>{
        const talk=reply(answer);
        expect(responseMood(talk)).toBe('no');
        expect(tomorrowYes(talk)).toBe(false);
        expect(midnightLine({...t,talk})).not.toContain('答应');
    });
    it.each(['我还是很寂寞，想再坐一会儿','我不想走','不要走','不想一个人','能不能抱抱我','我还不知道'])('leaves room instead of teasing, %s',answer=>{
        const talk=reply(answer);
        expect(responseMood(talk)).not.toBe('no');
        expect(tomorrowYes(talk)).toBe(false);
        expect(quietAfter(talk)).toBeTruthy();
    });
    it('keeps the long answer without requiring cinema, and respects a skipped replay',()=>{
        const scene=conversationText({...t,scripts:{5:{'talk.alone':'完整回答'}}},{step:'thought',thought:'alone',watched:false},'乙',true);
        expect(scene.voice).toBe('完整回答');
        expect(scene.query).not.toContain('没什么用了');
    });
    it('reaches the second chime from one or two letters and never rewinds on reconsideration',()=>{
        const card={place:'shop' as const,challenge:'问题',options:['甲','乙','丙','丁'],intent:1,answer:'回答',guess:'乙'};
        const first={place:'shop' as const,choice:'play' as const,prop:'纸袋',lead:'A',result:'B',event:'C'};
        const second={...first,place:'cinema' as const};
        const turn:Trip={...t,round:2,stage:'prediction',visits:[first],forecastCard:card};
        expect(clock(turn)).toBe('23:59');
        expect(clock({...turn,visits:[first,second]})).toBe('23:56');
        expect(clock({...turn,visits:[first,second],predictions:[card]})).toBe('23:59');
        expect(clock({...t,stage:'talk'})).toBe('23:59');
        expect(clock(t)).toBe('00:00');
        expect(clock({...t,stage:'zero'})).toBe(clock(t));
    });
    it('keeps a late addition to the shared window in the end shot',()=>{
        const first=companion(stamp([],'心',{x:.42,y:.4},'me'));
        const last=companion(first,'雪花');
        expect(printForFilm({...t,first,last})).toBe(last);
    });
    it('constructs a self-contained vector town, without embedded bitmap resources',()=>{
        const svg=decodeURIComponent(windowLightSvg().split(',')[1]);
        expect(svg).toContain('<svg ');
        expect(svg).toContain('<path ');
        expect(svg).not.toMatch(/<image|<script|<foreignObject|data:image|href="(?!#)/i);
    });
});
