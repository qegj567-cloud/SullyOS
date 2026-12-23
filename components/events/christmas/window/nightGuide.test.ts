import {describe,expect,it} from 'vitest';
import {chapter,instruction} from './NightGuide';
import {forecast} from './PredictionScene';
import {readBook,saveBook,initial,finalize,type Trip} from './trip';
const start=initial('demo');
const visit={place:'shop' as const,choice:'play' as const,prop:'吊牌',lead:'入场',result:'看完',event:'收下'};
const restore=(active:Trip)=>readBook(saveBook(undefined,active.lane,{version:1,active,past:[]}),active.lane).active;

describe('第六分钟的行程与续玩',()=>{
    it('follows the player through both rewinds and waits for an explicit departure',()=>{
        const states:Partial<Trip>[]=[{stage:'sample'},{stage:'shop'},{stage:'tree'},{stage:'return',round:2},{stage:'return',round:3},{stage:'talk',round:3},{stage:'stay',round:3},{stage:'zero',round:3}];
        expect(states.map(step=>chapter({...start,...step}))).toEqual([0,1,2,3,4,5,6,7]);
        expect(instruction({...start,stage:'solo',round:3})).toContain('纸飞机');
        expect(instruction({...start,stage:'stay',round:3})).toContain('结束约会');
        expect(instruction({...start,stage:'zero',round:3,preview:'again'})).toContain('确认');
    });
    it('keeps a reading bookmark, and updates directions for editing and collecting',()=>{
        const t:Trip={...start,stage:'shop',place:'shop',reading:{place:'shop',fraction:.52}};
        expect(restore(t)?.reading?.fraction).toBe(.52);
        expect(restore({...t,reading:{place:'shop',fraction:55}})).toBeUndefined();
        expect(instruction(t)).toContain('第一站');
        expect(instruction({...t,draft:{editing:true}})).toContain('换这版');
        expect(instruction({...t,draft:{finished:{visit}}})).toContain('下一站');
        expect(instruction({...t,visits:[visit],draft:{finished:{visit}}})).toContain('咖啡馆');
    });
    it('keeps a prewritten answer sealed and does not invent a second stop',()=>{
        const t:Trip={...start,stage:'prediction',round:2,visits:[visit],scripts:{4:{'shop.intent':'2','shop.option1':'A','shop.option2':'B','shop.option3':'C','shop.option4':'D','shop.challenge':'新消息','shop.reveal':'先封好'}}};
        const card=forecast(t);
        expect(card).toMatchObject({intent:1,answer:'先封好'});
        const resumed=restore({...t,forecastCard:{...card,guess:'我的猜法'}})!;
        expect(resumed.forecastCard).toEqual({...card,guess:'我的猜法'});
        expect(instruction(resumed)).toContain('钟声');
        expect(instruction({...resumed,visits:[visit,{...visit,place:'cinema'}]})).toContain('下一封');
        expect(restore({...t,forecastCard:{...card,options:[]}})).toBeUndefined();
    });
    it('remembers a pause but omits a free reply from the finished album',()=>{
        const paused:Trip={...start,stage:'talk',round:3,talk:{step:'pause',thought:'alone'}};
        expect(instruction(restore(paused)!)).toContain('倒计时');
        const done=finalize({...paused,stage:'album',ending:'minute',talk:{step:'snack',ask:true,answer:'私人回复'},scripts:{7:{response:'私人文字'}},attempted:[1,2,3,4,5,7,6]},'none');
        expect(JSON.stringify(done)).not.toContain('私人');
        expect(restore(done)?.attempted).toHaveLength(7);
    });
});
