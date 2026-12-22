import React, { useState } from 'react';
import { type Performance, Aside, Take, useArt } from './Shops';
import { Medal, GoldenLetter, Marionettes, Actor } from './StageArt';
import './stageShops.css';

export function Ceremony({ text: s, name, user, onDone, company }: Performance) {
    const [open, reveal] = useState(false);
    const [flipped, reverse] = useState(false);
    const [vote, elect] = useState<number>();
    const art = useArt('awards',s.art);
    return <>
        <div className="fs-ceremony">
            <header className="ft-award">
                <small>★　CHRISTMAS　AWARDS　★</small>
                <h1>{s.title}</h1>
                <Medal flipped={flipped} kind={art.index} />
                {art.picker}
                <p>{s.rule}</p>
            </header>
            <h3>本届提名</h3><small>投出你的观众票，想改随时换一位</small>
            {[s.entry, s.rivalA, s.rivalB].map((line, i) =>
                <div key={i}>
                    <button className="fs-nomination" type="button" data-act={'awards-vote-'+i}
                        aria-pressed={vote === i} onClick={() => elect(i)}>
                        <i>{['Ⅰ','Ⅱ','Ⅲ'][i]}</i><span>{i === 0 && <strong>{user}　</strong>}{line}</span>
                        <b aria-hidden>{vote === i ? '✓' : '投'}</b>
                    </button>
                    {vote === i && <div className="fs-vote" role="status">
                        <small>观众票　·　已投给第 {i + 1} 位</small>
                        {[s.evidenceA,s.evidenceB,s.evidenceC][i]}
                    </div>}
                </div>)}
            {s.appealNote && <Aside id="awards-inspect" title="请主持人当众查票">{s.appealNote}</Aside>}
            <h3>评委席突然有人站了起来</h3>
            <p>{s.objection}</p>
            <p className="fs-excuse"><strong>{name}　</strong>{s.excuse}</p>
            <button type="button" className="fs-envelope" data-act="awards-open" aria-expanded={open}
                onClick={() => reveal(!open)}>
                <GoldenLetter open={open} />
                <span>{open ? '折起获奖名单' : '拆开金色信封'}</span>
            </button>
            {open && <div className="fs-winner" role="status">
                <small>★　获奖者　★</small><h3>{user}</h3><p>{s.winner}</p>
                <button type="button" data-act="awards-reverse" className="fs-control" aria-pressed={flipped}
                    onClick={() => reverse(!flipped)}>{flipped ? '把奖杯拿回来' : '反过来给主持人颁奖'}</button>
                {flipped && <><Medal flipped kind={art.index} /><strong className="fs-stamp">{s.reverse}</strong><p><strong>{name}　</strong>{s.speech}</p></>}
            </div>}
            {s.backstage && <Aside id="awards-backstage" title="绕去后台，偷看一眼">{s.backstage}</Aside>}
        </div>
        {company}
        <Take label={'带走' + art.motif + '奖章'} souvenir={(flipped ? '反颁的' + s.reverse : s.title) + ' · ' + art.motif + '奖章'} onDone={onDone} />
    </>;
}

function Line({ cat=false, surprised=false, children }: { cat?:boolean; surprised?:boolean; children:React.ReactNode }) {
    return <div className={cat ? 'ft-line' : 'ft-line fs-player'}>
        <Actor cat={cat} surprised={surprised} />
        <p>{children}</p>
    </div>;
}

export function Theatre({ text: s, name, user, onDone, company }: Performance) {
    const [protested, object] = useState(false);
    const [taken, grab] = useState(false);
    const [line, write] = useState('');
    const [spoken, perform] = useState('');
    const art = useArt('theatre',s.art);
    return <>
        <div className="fs-stage">
            <small>今 夜 加 演　/　互 换 喜 剧</small>
            <h1>{s.title}</h1>
            <Marionettes swapped={taken} protest={protested} kind={art.index} />
            {art.picker}
            <p>{s.scene}</p>
        </div>
        <div className="fs-dialogue">
            {s.backstory && <Aside id="theatre-prop" title={'拆开道具　' + (s.prop || '看看机关')}>{s.backstory}</Aside>}
            <h3>{name} 正在模仿 {user}</h3>
            <Line cat>{s.mimic}</Line><Line>{s.retort}</Line><Line cat>{s.encore}</Line>
            {s.aside && <Aside id="theatre-aside" title="拽一拽暗线，偷听演员心声">{s.aside}</Aside>}
            <button type="button" className="fs-control" data-act="theatre-object" aria-expanded={protested}
                onClick={() => object(!protested)}>{protested ? '再听一遍原版' : '你放屁，我根本不这样'}</button>
            {protested && <div role="status"><Line surprised>{s.protest}</Line><Line cat>{s.revised}</Line></div>}
            <button type="button" data-act="theatre-swap" className="fs-control" aria-expanded={taken}
                onClick={() => grab(!taken)}>{taken ? '把纸偶还给演员' : '抢过纸偶，演回去'}</button>
            {taken && <div className="fs-script">
                <h3>现在轮到你演 {name}</h3>
                <Marionettes swapped protest={false} kind={art.index} playing={!!spoken} />
                <Line surprised>{s.caught}</Line>
                <label>即兴台词，离店即消失
                    <textarea value={line} maxLength={180} rows={3} placeholder={s.swap} autoComplete="off" spellCheck={false}
                        onChange={e => { write(e.target.value); perform(''); }} />
                </label>
                <button type="button" className="fs-control" data-act="theatre-play"
                    onClick={() => perform(line.trim() || s.swap)}>{line.trim() ? '演这一句' : '照提词板演'}</button>
                {spoken && <div role="status"><Line cat>{spoken}</Line><em>{s.curtain}</em></div>}
            </div>}
            {s.heckle && <Aside id="theatre-heckle" title="跟前排观众一起起哄">{s.heckle}</Aside>}
            {s.finale && <Aside id="theatre-finale" title="鼓掌！再来一场">
                <Marionettes swapped={!taken} protest kind={art.index} />{s.finale}
            </Aside>}
        </div>
        {company}
        <Take label="收好纸偶" souvenir={'《' + s.title + '》' + (taken ? '换手' : '') + '纸偶 · ' + art.motif + '版'} onDone={onDone} />
    </>;
}
