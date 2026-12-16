import {describe,expect,it} from 'vitest';
import {LANDMARKS,postcardOrder,archiveOrder,printRank} from './islands';
import {buildPostcardArtworkSVG,landscapeSlots,POSTCARDS} from '../../components/desktopPet/postcardArt';

describe('桌宠旅行插画',()=>{
  it('图鉴只展示完整风景，不留下旅伴的道具或投影',()=>{
    for(const card of POSTCARDS)for(const special of [false,true]){
      const svg=buildPostcardArtworkSVG(card,'guide',{dual:false,paperGrain:false,special,sceneryOnly:true});
      expect(svg,card.id).toContain('viewBox="0 0 540 420"');
      expect(svg,card.id).toContain('<g class="pc-layer-shadow"></g>');
      expect(svg,card.id).toContain('<g class="pc-layer-prop"></g>');
    }
  });
  it('色序覆盖全部存档地标，黑白影院独立收尾',()=>{
    const ranks=LANDMARKS.flatMap((_,s)=>[0,1].map(v=>printRank({s,v})));
    expect([...ranks].sort((a,b)=>a-b)).toEqual(ranks.map((_,i)=>i));
    for(const order of [postcardOrder,archiveOrder]){
      expect([...order].sort((a,b)=>a-b)).toEqual(LANDMARKS.map((_,i)=>i));
      expect(LANDMARKS[order[order.length-1]].id).toBe('last_commit');
    }
  });
  it('每站特印独立构图，脚下有接触阴影，泡汤除外',()=>{
    const seen=new Set<string>();
    for(const card of POSTCARDS)for(const special of [false,true]){
      const svg=buildPostcardArtworkSVG(card,'art',{dual:true,special,paperGrain:false});
      const background=svg.split('class="pc-layer-back">')[1].split('class="pc-layer-shadow"')[0];
      expect(background).toBeTruthy();
      expect(seen.has(background),card.id).toBe(false);
      seen.add(background);
      expect(svg.match(/url\(#art-footShadow\)/g)?.length||0).toBe(card.id==='localhost_onsen'?0:2);
    }
  });
  it('每个地标的两种版别都能独立绘制及容纳旅伴',()=>{
    expect(POSTCARDS.map(c=>c.id).sort()).toEqual(LANDMARKS.map(s=>s.id).sort());
    for(const card of POSTCARDS)for(const special of [false,true])for(const dual of [false,true]){
      const svg=buildPostcardArtworkSVG(card,'card-'+card.id,{dual,special,paperGrain:true});
      expect(svg,card.id).not.toMatch(/NaN|undefined|Infinity/);
      expect(svg).toContain('data-card-slot="'+card.id+'"');
      const ids=new Set(Array.from(svg.matchAll(/\bid="([^"]+)"/g),m=>m[1]));
      for(const [,id] of svg.matchAll(/url\(#([^)]+)\)/g))expect(ids.has(id),id).toBe(true);
      for(const [,id] of svg.matchAll(/<use href="#([^"]+)"/g)){
        expect(id).toMatch(new RegExp('^card-'+card.id+'-'));
        expect(ids.has(id),id).toBe(true);
      }
      const slots=landscapeSlots(card,dual,special);
      expect(slots).toHaveLength(dual ? 2 : 1);
      for(const {x,y,w,h} of slots){
        expect(Math.min(x,y,w,h),card.id).toBeGreaterThan(0);
        expect(x+w,card.id).toBeLessThanOrEqual(540);
        expect(y+h,card.id).toBeLessThanOrEqual(420);
      }
    }
  });
  it('风景构图不改写特印和汤屋毛巾的位置',()=>{
    for(const card of POSTCARDS){
      const original=structuredClone(card.poseDual);
      const slots=landscapeSlots(card,true,false);
      if(card.id==='localhost_onsen')expect(slots).toEqual(original);
      else expect(slots[0].y+slots[0].h).toBeCloseTo(slots[1].y+slots[1].h);
      expect(landscapeSlots(card,true,true)).toEqual(original);
    }
  });
});
