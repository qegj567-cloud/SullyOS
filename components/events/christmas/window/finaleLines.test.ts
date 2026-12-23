import { describe, expect, it } from 'vitest';
import { finaleLines } from './finaleLines';
import { companion, stroke } from './ink';
import { initial, type Trip } from './trip';

const t:Trip={...initial('pv'),round:3,stage:'end',ending:'minute',talk:{step:'snack',thought:'alone'}};
const local=(patch:Partial<Trip>,special=false)=>finaleLines({...t,...patch},'同伴','一二三四五六七八',special);

describe('读完信后的窗画字幕',()=>{
    it('四个结局都有自己的开场，祝福短到能留在同一幅画上',()=>{
        const openings=new Set<string>();
        for(const ending of ['again','minute','tomorrow','exchange'] as const)
            for(const voice of ['sully','quiet','friend','grand'] as const)
                for(const invitation of ['yes','no','skip','unsure',undefined] as const){
                    const lines=local({ending,voice,talk:{step:'snack',thought:'alone',invitation}});
                    openings.add(lines[0]);
                    expect(lines).toHaveLength(3);
                    expect(lines[1]).toContain('寂寞');
                    expect(lines[2]).toContain('圣诞快乐');
                    expect(lines[2].includes('盼着见你')).toBe(invitation==='yes');
                    expect(lines.every(s=>s.length<=34)).toBe(true);
                }
        expect(openings.size).toBe(4);
    });
    it('空白和同伴独自画时不捏造合画，真有两人笔迹才谈到它们',()=>{
        const mine=stroke([],[{x:.2,y:.2,t:0},{x:.7,y:.8,t:200}],'pen');
        expect(local({last:companion([],'纸飞机')})[0]).not.toContain('笔迹');
        expect(local({first:companion(mine,'纸飞机')})[0]).toContain('笔迹');
    });
    it('愿意和婉拒有各自的祝福，自由回答留在本地且不照抄',()=>{
        const own=local({talk:{step:'snack',answer:'我想自己待着，不约了'}},true);
        expect(own[2]).toBe(local({talk:{step:'snack',invitation:'no'}},true)[2]);
        expect(own.join('')).not.toMatch(/明天|不约/);
        expect(local({talk:{step:'snack',thought:'holiday'}})[1]).not.toMatch(/寂寞|孤独/);
        expect(finaleLines(t,'同伴','特别特别特别长的玩家名字')[2]).not.toContain('特别');
    });
    it('新字幕可直接播放，旧版或不合适的台词完整回落',()=>{
        const arr=['灯还亮着。','我喜欢你在的这一桌。','圣诞快乐。'];
        const p={pv1:arr[0],pv2:arr[1],pv3:arr[2]};
        expect(local({scripts:{6:p}})).toEqual(arr);
        const fallback=local({});
        expect(local({scripts:{6:{note:'旧票根'}}})).toEqual(fallback);
        expect(local({scripts:{6:{...p,pv3:'圣诞快乐。明天见！'}}})).toEqual(fallback);
        expect(local({scripts:{6:{...p,pv2:''}}})).toEqual(fallback);
    });
});
