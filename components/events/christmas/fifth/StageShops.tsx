import React, { useState } from 'react';
import { type Performance, Aside, Take } from './Shops';
import { illustrationIndex, motifs } from './catalog';
import { Medal, GoldenLetter, Marionettes, Actor } from './StageArt';
import './stageShops.css';

export function Ceremony({ text: s, name, user, onDone, company }: Performance) {
    const [open, reveal] = useState(false);
    const [flipped, reverse] = useState(false);
    const [vote, elect] = useState<number>();
    const kind = illustrationIndex([s.title,s.rule,s.entry].join(' '), [
        /星|闪耀|发光|光芒|出色|冠军/, /雪|冰|冬|霜|寒冷|冷静/,
        /月亮|月光|月牙|深夜|熬夜|睡|凌晨|晚安|夜晚/, /爱|心动|心软|亲吻|拥抱|喜欢|温柔|浪漫|告白/,
    ], motifs.awards.indexOf(s.art));
    const medal = motifs.awards[kind] + '奖章';
    return <>
        <div className="fs-ceremony">
            <header className="ft-award">
                <small>★　CHRISTMAS　AWARDS　★</small>
                <h1>{s.title}</h1>
                <Medal flipped={flipped} kind={kind} />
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
            <h3>评委意见</h3>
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
                {flipped && <><Medal flipped kind={kind} /><strong className="fs-stamp">{s.reverse}</strong><p><strong>{name}　</strong>{s.speech}</p></>}
            </div>}
            {s.backstage && <Aside id="awards-backstage" title="绕去后台，偷看一眼">{s.backstage}</Aside>}
        </div>
        {company}
        <Take label={'带走' + medal} souvenir={(flipped ? '反颁的' + s.reverse : s.title) + ' · ' + medal} onDone={onDone} />
    </>;
}

function Line({ cat=false, swapped=false, surprised=false, children }: { cat?:boolean; swapped?:boolean; surprised?:boolean; children:React.ReactNode }) {
    return <div className={cat !== swapped ? 'ft-line' : 'ft-line ft-right'}>
        <Actor cat={cat} surprised={surprised} />
        <p>{children}</p>
    </div>;
}

export function Theatre({ text: s, name, user, onDone, company }: Performance) {
    const [protested, object] = useState(false);
    const [taken, grab] = useState(false);
    const kind = illustrationIndex([s.title,s.scene,s.mimic,s.retort].join(' '), [
        /剧院|剧场|幕布|红绳|红毯|舞会|王宫|城堡/, /海|水下|船|珊瑚|鲸|潜水|鱼缸/,
        /星|月光|夜晚|晚安|睡|月亮|宇宙|太空/, /森林|树林|树枝|松树|林间|山谷|草地|草丛|蘑菇/,
    ], motifs.theatre.indexOf(s.art));
    return <>
        <div className="fs-stage">
            <small>今 夜 加 演　/　互 换 喜 剧</small>
            <h1>{s.title}</h1>
            <Marionettes swapped={false} protest={protested} kind={kind} />
            <p>{s.scene}</p>
        </div>
        <div className="fs-dialogue">
            {s.backstory && <Aside id="theatre-prop" title={s.prop ? '拆开道具　' + s.prop : '拆开道具'}>{s.backstory}</Aside>}
            <h3>{name} 正在模仿 {user}</h3>
            <Line cat>{s.mimic}</Line><Line>{s.retort}</Line><Line cat>{s.encore}</Line>
            {s.aside && <Aside id="theatre-aside" title="拽一拽暗线，偷听演员心声">{s.aside}</Aside>}
            <button type="button" className="fs-control" data-act="theatre-object" aria-expanded={protested}
                onClick={() => object(!protested)}>{protested ? '再听一遍原版' : '提出抗议，让演员重演'}</button>
            {protested && <div role="status"><Line surprised>{s.protest}</Line><Line cat>{s.revised}</Line></div>}
            <button type="button" data-act="theatre-swap" className="fs-control" aria-expanded={taken}
                onClick={() => grab(!taken)}>{taken ? '把纸偶还给演员' : '抢过纸偶，演回去'}</button>
            {taken && <div className="fs-script" role="status">
                <h3>现在轮到你演 {name}</h3>
                <Marionettes swapped protest={false} kind={kind} playing />
                <Line swapped surprised>{s.caught}</Line>
                <Line swapped cat>{s.swap}</Line>
                <em>{s.curtain}</em>
            </div>}
            {s.heckle && <Aside id="theatre-heckle" title="跟前排观众一起起哄">{s.heckle}</Aside>}
            {s.finale && <Aside id="theatre-finale" title="鼓掌！再来一场">
                <Marionettes swapped={!taken} protest kind={kind} />{s.finale}
            </Aside>}
        </div>
        {company}
        <Take label="收好纸偶" souvenir={'《' + s.title + '》' + (taken ? '换手' : '') + '纸偶'} onDone={onDone} />
    </>;
}
