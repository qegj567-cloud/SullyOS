import { describe, expect, it } from 'vitest';
import { parseWindowScript, windowContract, type Brief, type Job } from './windowScript';

const plan = {
    'ui.sampleReply':'接话看奖券', 'ui.shopCorrection':'补签改字', 'ui.shopEarly':'短评改写',
    'ui.besideMotif':'雪花', 'ui.exchangeMotif':'鲸鱼',
    'theatre.result':'幕布夹住纸偶', 'shop.lead':'红章悬空',
    'shop.result':'印到了桌角', 'cinema.title':'隐藏片名', 'ui.unknown':'额外说明',
};
const visit={place:'shop',prop:'商品标签',event:'收下商品标签'};
function task(job:Job, args:Partial<Brief>={}) {
    return windowContract(job,{runId:'test',scope:'local',version:1,memory:false,
        humor:'playful',visited:[],blocked:[],facts:[],plan,...args},[]).user;
}

describe('第六分钟 · 通用剧本只拿本段的接话和事实',()=>{
    it('开场只给抗议接话，店铺和重访输入按进度分离',()=>{
        expect(task(1)).toContain('接话看奖券');
        expect(task(1)).not.toMatch(/短评改写|隐藏片名|幕布夹住纸偶|印到了桌角|补签改字|额外说明/);
        const first=task(2,{place:'shop'});
        expect(first).toContain('补签改字');
        expect(first).not.toMatch(/短评改写|印到了桌角/);
        const cafe=task(3,{visited:[visit]});
        expect(cafe).toContain('只写咖啡馆');
        expect(cafe).not.toMatch(/地点.字段|幕布夹住纸偶|隐藏片名/);
        const revisit=task(4,{visited:[visit]});
        expect(revisit).toContain('短评改写');
        expect(revisit).toContain('印到了桌角');
        expect(revisit).not.toMatch(/幕布夹住纸偶|隐藏片名|额外说明/);
    });
    it('只写已选作品与到过的店的新题，不发送未读作品或其他商店预告',()=>{
        const first=task(2,{place:'shop',plan:{'hook.shop':'一张价签','hook.awards':'一座奖台'}});
        expect(first).toContain('一张价签');
        expect(first).toContain('shop.review');
        expect(first).not.toMatch(/一座奖台|awards\.|portrait\.|cinema\.|theatre\./);
        const second=task(3,{place:'portrait',visited:[visit]});
        expect(second).toContain('portrait.extra');
        expect(second).not.toMatch(/shop\.part1|cinema\.title/);
        const fourth=task(4,{visited:[visit,{...visit,place:'cinema'}],blocked:['cinema']});
        expect(fourth).toContain('shop.reveal');
        expect(fourth).not.toContain('cinema.challenge');
    });
    it('新题整组校验，缺项、重复选项、错误索引均整组回落，不影响礼物',()=>{
        const c=windowContract(4,{runId:'test',scope:'local',version:1,memory:false,
            humor:'gentle',visited:[visit],blocked:[],facts:[]},[]);
        const group={challenge:'碰上差评怎么办？',option1:'改库存',option2:'改价签',option3:'换角色',option4:'请评论者当店员',intent:'2',reveal:'我把星星贴回价签上。'};
        const read=(s:object)=>parseWindowScript(JSON.stringify({gift:'拆开了。',shop:s}),c);
        expect(read(group)).toMatchObject({'shop.intent':'2','shop.option1':'改库存','shop.reveal':group.reveal});
        for(const bad of [{...group,intent:'5'},{...group,option1:group.option2},{...group,reveal:''},{...group,challenge:'<b>坏值'}])
            expect(read(bad)).toEqual({gift:'拆开了。'});
    });
    it('预写谈话覆盖分歧与停留，回答只出现在已授权接话中，片尾只带固定立场',()=>{
        const fifth=task(5,{answer:'不应出现在预写中',answerApproved:true});
        for(const k of ['tease','here','unsure','forever','alone','keep','real','holiday'])expect(fifth).toContain('talk.'+k);
        for(let i=1;i<=4;i++)expect(fifth).toContain('idle'+i);
        expect(fifth).not.toContain('不应出现在预写中');
        expect(()=>task(7,{answer:'试一试'})).toThrow();
        expect(()=>task(7,{answerApproved:true,answer:' '})).toThrow();
        expect(task(6,{ending:'tomorrow',answer:'只限本地',plan:{'ui.thought':'别的隐私','ui.invitation':'no'}})).toContain('不再邀请');
        expect(task(6,{ending:'tomorrow',answer:'只限本地',plan:{'ui.thought':'别的隐私','ui.invitation':'不确定输入'}})).not.toMatch(/只限本地|别的隐私|不确定输入/);
    });
    it('同一次 G6 写窗画三句，旧版、残缺、超长、抄信或缺祝福时仅放弃三句',()=>{
        const c=windowContract(6,{runId:'test',scope:'local',version:1,memory:false,
            humor:'gentle',ending:'minute',visited:[],blocked:[],facts:[]},[]);
        const lines={pv1:'刚才两只杯子碰了一下。',pv2:'我一个人可碰不出这个声音。',pv3:'圣诞快乐。'};
        const note='给你留了个好位置。';
        const read=(patch:object)=>parseWindowScript(JSON.stringify({note,...patch}),c);
        expect(read({...lines,pv3:'「圣诞快乐。」'})).toEqual({note,...lines});
        for(const bad of [{},{pv3:'明天见。'},{pv2:'短'.repeat(35)},{pv1:note},{pv1:'<img>'},{pv2:lines.pv1}])
            expect(read(Object.keys(bad).length?{...lines,...bad}:{})).toEqual({note});
        expect(task(5)).not.toContain('pv1');
    });
    it('修正和撤回后不带出旧文案',()=>{
        for(const args of [{blocked:['shop'],visited:[visit]},{visited:[{...visit,correction:'换了名字'}]}]){
            expect(task(4,args)).not.toMatch(/短评改写|印到了桌角|红章悬空/);
        }
    });
    it('再逛一次只用仍保留的店，全撤回时改为开窗',()=>{
        const args={ending:'again',plan:{'ui.focusPlace':'cinema'},visited:[visit,{...visit,place:'cinema'}]};
        expect(task(6,args)).toContain('"focusPlace":"cinema"');
        expect(task(6,{...args,blocked:['cinema']})).toContain('"focusPlace":"shop"');
        expect(task(6,{...args,blocked:['cinema','shop']})).toContain('开窗的小戏');
    });
    it('成品不能暴露重放轨迹，交换图案只跟已选交换结局',()=>{
        const glass=task(5);
        expect(glass).toContain('只看见成品');
        expect(glass).toContain('"besideMotif":"雪花"');
        expect(glass).not.toContain('exchangeMotif');
        const exchange=task(6,{ending:'exchange'});
        expect(exchange).toContain('"exchangeMotif":"鲸鱼"');
        expect(exchange).not.toMatch(/besideMotif|00:01/);
        expect(task(6,{ending:'minute',facts:['柜台回来后的选择 beside']})).toContain('"besideMotif":"雪花"');
        expect(task(6,{ending:'minute'})).not.toContain('exchangeMotif');
    });
});
