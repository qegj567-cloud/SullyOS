import { describe, expect, it } from 'vitest';
import { initial, closeNight, brief, readBook, saveBook, finalize, type Trip, type Ending } from './trip';
import { appendReplay, blank, partnerLead, seed, stamp, companion, single, inspect } from './ink';
import { arrival, ending, openingText, present, replySlip } from './WinterWords';

describe('窗边的当事人',()=>{
    it('只向后续段落提供已演出的桥段和确实翻开的图案',()=>{
        const t:Trip={...initial('solo'),stage:'exchange',ending:'exchange',
            visits:[{choice:'play',place:'shop',lead:'章悬在纸上',result:'纸飞走了',event:'按铃',prop:'商品标签'}],
            theirs:companion(blank(),'狐狸')};
        expect(brief(t,'demo').plan).toMatchObject({'shop.lead':'章悬在纸上','shop.result':'纸飞走了'});
        expect(brief(t,'demo').plan?.['ui.exchangeMotif']).toBeUndefined();
        expect(brief({...t,stage:'call'},'demo').plan?.['ui.exchangeMotif']).toBe('狐狸');
        expect(JSON.stringify(brief({...t,blocked:['shop'],revision:1},'demo'))).not.toMatch(/章悬在纸上|纸飞走了|撰稿人陪逛/);
    });

    it('开场只有纸飞机的两道折面，重画不会加上旧航线',()=>{
        const ink=seed();
        expect(ink[0].paths).toHaveLength(2);
        expect(ink[0].paths.flatMap(p=>p.points).every(p=>p.x>.34&&p.x<.69)).toBe(true);
        expect(inspect(appendReplay([],ink,'all',0),ink)).toBe('exact');
    });
    it('点票根只预选，读档后仍可改选并确认',()=>{
        const t:Trip={...initial('demo'),stage:'zero',round:3,preview:'tomorrow'};
        const record=saveBook(undefined,t.lane,{version:1,past:[],active:t});
        const again=readBook(record,t.lane).active!;
        expect(again.preview).toBe('tomorrow');
        expect(again.ending).toBeUndefined();
        expect(again.attempted).toEqual([]);
        const change={...again,preview:'minute' as const};
        expect(closeNight(change,change.preview).ending).toBe('minute');
    });
    it('同样的开窗行为和抗议产生四种不同的动作，零历史不引用往事',()=>{
        const replies=new Set(),slips=new Set();
        for(const voice of ['quiet','grand','friend','sully'] as const){
            const t=initial('solo',voice);
            replies.add(replySlip(t));
            const sample=openingText(t,'open');
            slips.add(sample.slip);
            const words=[sample.response,sample.slip,replySlip(t),present(t).giftText].join('');
            expect(words).not.toMatch(/去年|还记得|每次你|又像以前|聊天记录/);
            if(voice!=='sully')expect(words).not.toMatch(/尾巴|萨利|小满|我爱你/);
        }
        expect(slips.size).toBe(4);
        expect(replies.size).toBe(4);
    });
    it('独自复刻自己的一笔时，同伴不能冒领署名',()=>{
        const t=initial('solo','sully');
        t.first=stamp(blank(),'星',{x:.3,y:.4});
        t.last=appendReplay([],t.first,'all',0);
        expect(inspect(t.last,t.first)).toBe('exact');
        expect(single(t.first,'partner')).toBeUndefined();
        expect(arrival(t,'exact')).not.toContain('临时加戏');
        t.first=companion(t.first);
        expect(arrival(t,'exact')).toContain('临时加戏');
    });
    it('只把已选店的预告和短版标题交给展开请求，选中的礼物在放下前也不发',()=>{
        const t:Trip={...initial('solo'),stage:'door',place:'cinema',gift:'未送出',
            scripts:{1:{'hook.cinema':'第一排','hook.shop':'未选商品'},2:{'cinema.title':'小雪','theatre.title':'未选戏剧'}}};
        const b=brief(t,'demo');
        expect(b.plan).toMatchObject({'hook.cinema':'第一排','cinema.title':'小雪'});
        expect(JSON.stringify(b)).not.toMatch(/未选|未送出/);
        expect(brief({...t,offered:true},'demo').gift).toBe('未送出');
    });
    it('先复刻再换画不在散场时宣称两张重合',()=>{
        const t:Trip={...initial('solo'),first:seed(),last:partnerLead(blank()),windowState:'exact'};
        const titles=new Set<string>();
        for(const k of ['again','minute','tomorrow','exchange'] as Ending[]){
            const result=ending(t,k);
            expect(result.final).not.toContain('一笔也不差');
            expect(result.final.length).toBeGreaterThan(200);
            titles.add(result.note);
        }
        expect(titles.size).toBe(4);
    });
    it('忽略损坏的正文、重复计费槽与缺少去向的记录，不影响同一身份的已完结存档',()=>{
        const good=finalize({...initial('solo'),ending:'again'},'none');
        for(const bad of [{stage:'letter'},{gift:null},{attempted:[2,2]},{scripts:{1:{open:[]}}},{stage:'call',ending:'other'}]){
            const record=saveBook(undefined,'solo',{version:1,active:{...initial('solo'),...bad} as Trip,past:[good]});
            const b=readBook(record,'solo');
            expect(b.active).toBeUndefined();
            expect(b.past).toEqual([good]);
        }
    });
});
