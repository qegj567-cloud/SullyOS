// Screenshot fixture, 1120px wide. Append ?hats for the whole Christmas catch. Uses the actual in-game SVGs and weather preferences.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { FishArt } from '../../apps/vrWorld/FishArt';
import { fishDrawings } from '../../apps/vrWorld/FishDrawings';
import { FISH_CATALOG, FISHING_RARITY_LABELS as ranks, WEATHER_LABELS, marketRandom } from '../../utils/vrWorld/fishingMarket';

const rand = marketRandom(42);
const hats = new URLSearchParams(location.search).has('hats');
const fish = FISH_CATALOG.filter(f => f.category === 'fish' && (hats || fishDrawings[f.id]));

const Group = ({ winter }: { winter: boolean }) => (
    <div className="guide">
        {fish.filter(f => !!f.season === winter).map(f => <figure key={f.id}>
            <div className="drawing"><FishArt speciesId={f.id} christmasHat={hats} size={hats ? 208 : 270}/></div>
            <figcaption>{f.name}</figcaption>
            <p><i>{ranks[f.rarity]}</i>{f.weathers.map(w => WEATHER_LABELS[w]).join('、')}时活跃</p>
        </figure>)}
    </div>
);

createRoot(document.getElementById('root')!).render(
    <main className={hats ? 'hats' : ''}>
        <svg className="water" viewBox="0 0 1120 1000" preserveAspectRatio="xMidYMax meet" aria-hidden>
            <g fill="#d8ffec" opacity=".037">
                <path d="M240 0 0 490V277L169 0ZM261 0 0 579V535L247 0ZM360 0 109 484 305 0Z"/>
            </g>
            {Array.from({length: 160}, (_, i) => <circle key={i} cx={1120 * rand()} cy={1000 * rand()} r={rand()*2+.4} fill="#efbf80" opacity={rand()*.38}/>)}
            <g stroke="#e4b88f" opacity=".3" fill="none">
                {[0,1,2,3,4,5,6].map(i => <path key={i} transform={`translate(0 ${i*9})`} d="M-25 920Q170 880 308 943T688 960T1145 920"/>)}
            </g>
            <g fill="#f1bc71">
                {[[47,281],[447,333],[1072,441],[161,793],[971,680],[572,830]].map(([x,y]) =>
                    <path key={x} transform={`translate(${x} ${y})`} d="M0-10Q0 0 7 0Q0 0 0 10Q0 0-7 0Q0 0 0-10"/>)}
            </g>
        </svg>
        <header><h1>彼方水域 · {hats ? '圣诞帽特辑' : '新鱼图鉴'}</h1><div className="folio">KANATA<small>SAR · FISH</small></div></header>
        <h2>冬季限定<span>每年 12 月至次年 2 月</span></h2>
        <Group winter/>
        <h2>常驻<span>全年可钓</span></h2>
        <Group winter={false}/>
    </main>
);
