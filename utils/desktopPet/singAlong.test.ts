// @vitest-environment jsdom
import {createElement, type ContextType} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {afterEach, expect, it, vi} from 'vitest';
import {resolve} from 'node:path';
import {createSongScore} from './singAlong';
import {SongClockContext} from '../../context/MusicContext';
import {usePetConcert} from '../../components/desktopPet/usePetConcert';
import {petEvent} from './actions';

vi.mock('./actions',()=>({petEvent:vi.fn()}));
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();});
const lines=[{t:0,text:'作词：测试'},{t:2,text:'轻轻的风'},{t:5,text:'窗外的雨'},{t:18,text:'再来一次'}];

it('前奏、署名和间奏不冒歌词，换句前举麦，跳转和回放直接按媒体时间采样',()=>{
    const at=createSongScore(lines,22);
    expect(at(0).text).toBe('');
    expect(at(1.9).lift).toBeGreaterThan(.5);
    expect(at(2)).toMatchObject({text:'轻轻的风',progress:0,vowel:0,lift:1});
    expect(at(2.3).vowel).toBeGreaterThan(.8);
    expect(at(5.4).text).toBe('窗外的雨');
    expect(at(12)).toMatchObject({text:'',lift:0,vowel:0});
    expect(at(18.1).text).toBe('再来一次');
    expect(at(2.3).text).toBe('轻轻的风');
    expect(at(22).text).toBe('');
    const hum=createSongScore([],10)(.81);
    expect(hum.text).toBe('');
    expect(hum.vowel).toBeGreaterThan(.3);
    for (const rows of [[{t:0,text:'纯音乐，请欣赏'}],[{t:0,text:'[Instrumental]'}]]) {
        expect(createSongScore(rows,10)(.2)).toMatchObject({text:'',vowel:0});
    }
});

it('多人优先一起听，换人、休息、暂停、切歌、减弱动态和长句使用同一播放时钟',()=>{
    const media={matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()};
    vi.stubGlobal('matchMedia',()=>media);
    const disconnect=vi.fn();
    vi.stubGlobal('ResizeObserver',class { observe(){} disconnect=disconnect; });
    const el=document.createElement('div'),root=createRoot(el);
    let concert!:ReturnType<typeof usePetConcert>,time=2.3;
    function Host(){
        concert=usePetConcert(['a','b']);
        const viewport=createElement('span',{},createElement('span',{ref:concert.lyric}));
        return createElement('div',{className:'pet-travel'},createElement('div',{className:'pet-at'},
            createElement('div',{className:'pet-lyric'},viewport)));
    }
    const clock={time:()=>time,playing:true,lyric:lines,partners:['b'],duration:22,track:12};
    function render(value:ContextType<typeof SongClockContext>){
        flushSync(()=>root.render(createElement(SongClockContext.Provider,{value},createElement(Host))));
    }
    try {
        render(clock);
        expect(concert.lead).toBe('b');
        concert.started(true);concert.started(true);
        const strip=el.querySelector<HTMLElement>('.pet-lyric')!;
        const ink=strip.querySelector<HTMLElement>('span span')!;
        Object.defineProperty(el.firstChild,'clientWidth',{value:360});
        Object.defineProperty(strip.parentElement,'offsetWidth',{value:80});
        Object.defineProperty(strip,'offsetWidth',{value:200});
        Object.defineProperty(ink.parentElement,'clientWidth',{value:180});
        Object.defineProperty(ink,'scrollWidth',{value:380});
        concert.sample!();
        expect(el.textContent).toBe('轻轻的风');
        expect(strip.style.getPropertyValue('--lyric-offset')).toBe('60px');
        expect(ink.dataset.lyric).toBe('轻轻的风');
        time=4.8;concert.sample!();
        expect(ink.style.transform).toBe('translateX(-204px)');
        time=11;concert.sample!();
        expect(el.textContent).toBe('');
        flushSync(()=>concert.choose('a'));
        expect(concert.lead).toBe('a');
        render({...clock,playing:false});
        expect(concert.lead).toBeUndefined();
        render(clock);
        expect(concert.lead).toBe('a');
        flushSync(()=>concert.choose(''));
        expect(concert.lead).toBe('');
        render({...clock,track:13});
        expect(concert.lead).toBe('b');
        concert.started(true);
        expect(vi.mocked(petEvent).mock.calls).toEqual([['跟唱开始'],['指定主唱'],['这首休息'],['跟唱开始']]);
        media.matches=true;
        flushSync(()=>media.addEventListener.mock.calls[0][1]());
        expect(concert.lead).toBeUndefined();
        render(null);
        expect(concert.available).toBe(false);
    } finally {root.unmount();}
    expect(media.removeEventListener).toHaveBeenCalled();
    expect(disconnect).toHaveBeenCalled();
});

it('握麦点跟随下巴，唱段变换嘴型，间奏还原，停靠剪裁保持固定',async()=>{
    const {concert}=await import(resolve('public/like520/vector-studio/motions/sing.js').replaceAll('\\','/'));
    const sample=createSongScore(lines,22);
    let time=2.3;
    const at=concert(()=>sample(time),{chin:[236,300]},true);
    const pose=at(1);
    expect(pose.mouth).toBe('mouth_02');
    const [,hand]=pose.grip({chin:[226,300]});
    const [mic]=pose.midProps();
    expect(mic.getAttribute('stroke')).toBe('none');
    expect(mic.querySelector('[stroke]:not([stroke="none"])')).toBeNull();
    expect(mic.getAttribute('transform')).toContain('translate('+hand.join(' ')+')');
    const [,moved]=pose.grip({chin:[230,310]});
    expect(moved[0]-hand[0]).toBeCloseTo(4);
    expect(moved[1]-hand[1]).toBeCloseTo(10);
    time=2;expect(at(2).mouth).toBe('mouth_04');
    time=12;expect(at(3)).toMatchObject({restMouth:true,clip:{y:pose.edge}});
    expect(at(3).midProps()[0]).toBe(mic);
});
