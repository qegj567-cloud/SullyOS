import {LANDMARKS} from '../../utils/desktopPet/islands';
import {extraStamp,extraCard} from './islandScenes';
import {portraitPrint} from './portraitPrint';
import {at,dust,fade,flecks,inks,line,oval,path,rect,repeat,round,star} from './postcardInk';
import {islandPanorama,landscapeSlots} from './islandPanoramas';
export {landscapeSlots};
export const POSTCARDS = [
  {
    id: 'async_station',
    archiveNo: 'NO.01 · EAST COAST',
    title: 'Async 晚霞电车站',
    subtitle: '东岸 · 本地回环温泉乡',
    codeTag: 'await · 下一班',
    date: '2026.12.11',
    coord: '35.30°N · 139.5°E',
    stampCode: '200ms',
    stampInk: '#C46858',
    tapeColor: '#FAD8C5',
    tapePattern: 'dots',
    souvenir: 'await 站硬纸车票',
    note: '晚班电车晚点了三分钟，海风把发梢吹得软软的。趁橘子色还没褪，给你留了这张海面。',
    note02: '站牌写着 await，海面反光很安静。等下一班的时候，顺手替你收好了一张硬纸车票。',
    poseSingle: { pose: 'wave', t: 0.42 },
    poseDual: [
      { body: '01', pose: 'wave',    t: 0.42, x: 274, y: 224, w: 122, h: 150, shadowX: 335, shadowY: 374 },
      { body: '02', pose: 'stretch', t: 0.48, x: 370, y: 242, w: 116, h: 142, shadowX: 428, shadowY: 374 },
    ],
    slotSingle: { x: 310, y: 220, w: 130, h: 160, shadowX: 375, shadowY: 379 },
  },
  {
    id: 'localhost_onsen',
    archiveNo: 'NO.02 · LOCALHOST',
    title: '127.0.0.1 汤屋',
    subtitle: '东岸 · 本地回环温泉乡',
    codeTag: '200 OK · 暖泉',
    date: '2026.12.11',
    coord: '127.0°E · 0.1°N',
    stampCode: '200 OK',
    stampInk: '#4F847B',
    tapeColor: '#CBEAE1',
    tapePattern: 'stripe',
    souvenir: '印着 200 OK 的桧木浴牌',
    note: '本地回环的泉水暖呼呼的！头上顶的小毛巾差点掉进池子里，还好稳稳接住啦。',
    note02: '早上的山雾很轻，水汽里隐约漂着小括号一样的白烟。泡完浑身轻松，下次一起。',
    poseSingle: { pose: 'hideChat', t: 0.45 },
    poseDual: [
      { body: '01', pose: 'hideChat', t: 0.45, x: 164, y: 236, w: 142, h: 174, towel: { x: 235, y: 237 } },
      { body: '02', pose: 'hideChat', t: 0.15, x: 284, y: 242, w: 136, h: 166, towel: { x: 352, y: 244 } },
    ],
    slotSingle: { x: 204, y: 235, w: 148, h: 181, towel: { x: 278, y: 236 } },
  },
  {
    id: 'sleep_aurora',
    archiveNo: 'NO.03 · COLD-BOOT',
    title: 'Sleep Mode 极光营',
    subtitle: '北境 · 冷启动云海极光',
    codeTag: 'Zzz · 休眠雪原',
    date: '2026.12.11',
    coord: '64.1°N · Zzz Camp',
    stampCode: 'SLEEP',
    stampInk: '#4A6E94',
    tapeColor: '#D6E4F7',
    tapePattern: 'check',
    souvenir: '装满极光碎屑的玻璃瓶',
    note: '系统休眠以后的雪原原来这么亮！极光像会呼吸的薄荷丝带，帐篷里的热可可还没凉。',
    note02: '雪夜有点冷，但篝火和帐篷都暖着。把最亮的那一缕极光折好寄给你。',
    defaultDual: true,
    poseSingle: { pose: 'stretch', t: 0.52 },
    poseDual: [
      { body: '01', pose: 'wave',    t: 0.35, x: 256, y: 224, w: 118, h: 145, shadowX: 315, shadowY: 369 },
      { body: '02', pose: 'stretch', t: 0.46, x: 350, y: 240, w: 116, h: 142, shadowX: 408, shadowY: 369 },
    ],
    slotSingle: { x: 294, y: 222, w: 126, h: 154, shadowX: 357, shadowY: 375 },
  },
  {
    id: 'utf8_alley',
    archiveNo: 'NO.04 · UTF-8 HARBOR',
    title: 'UTF-8 提灯街',
    subtitle: '南港 · 字符灯火夜市',
    codeTag: 'U+2605 · 提灯坂',
    date: '2026.12.11',
    coord: 'U+2605 · Harbor',
    stampCode: 'UTF-8',
    stampInk: '#B8544E',
    tapeColor: '#FAD7DF',
    tapePattern: 'stripe',
    souvenir: '手绘朱漆迷你纸灯笼',
    note: '顺着满街暖橙灯笼一直往下走就是海港！街口烤的团子超级香，先替你尝了一串～',
    note02: '天刚擦黑，整条石阶的灯笼同时亮起来了。没有乱码，每一盏灯都写着温柔的字。',
    poseSingle: { pose: 'snack', t: 0.45 },
    poseDual: [
      { body: '01', pose: 'snack', t: 0.45, x: 178, y: 230, w: 120, h: 148, shadowX: 238, shadowY: 377 },
      { body: '02', pose: 'wave',  t: 0.35, x: 270, y: 248, w: 116, h: 142, shadowX: 328, shadowY: 376 },
    ],
    slotSingle: { x: 204, y: 226, w: 128, h: 157, shadowX: 268, shadowY: 382 },
  },
];

// ============================================================================
// 每处地标专属定制干墨橡皮印章（拱门 / 圆章 / 菱章 / 票根章）
// ============================================================================
POSTCARDS.push(...LANDMARKS.filter(s=>!POSTCARDS.some(c=>c.id===s.id)).map(s=>extraCard(s.id)));

export function renderArchiveStampSVG(card, uid) {
  const c = card.stampInk;
  const shapes = {
    // 拱门车票印章
    async_station: `
      <path d="M16 96 V46 A40 40 0 0 1 96 46 V96 Z" fill="none" stroke="${c}" stroke-width="2.4"/>
      <path d="M22 90 V47 A34 34 0 0 1 90 47 V90 Z" fill="none" stroke="${c}" stroke-width="1" stroke-dasharray="2.5 2"/>
      <circle cx="67" cy="37" r="9.5" fill="${c}" opacity="0.26"/>
      <rect x="29" y="45" width="38" height="17" rx="4" fill="${c}"/>
      <rect x="34" y="49" width="7" height="5.5" rx="1" fill="#FCF9F2"/>
      <rect x="44" y="49" width="8" height="5.5" rx="1" fill="#FCF9F2"/>
      <rect x="55" y="49" width="7" height="5.5" rx="1" fill="#FCF9F2"/>
      <path d="M26 68 Q41 64 56 68 T86 68" fill="none" stroke="${c}" stroke-width="1.6"/>
      <text x="56" y="81" text-anchor="middle" font-size="8.2" font-weight="800" fill="${c}" font-family="ui-monospace,Consolas,monospace" letter-spacing="0.8">AWAIT · 200ms</text>
    `,
    // 传统双环圆印章（温泉水波）
    localhost_onsen: `
      <circle cx="56" cy="56" r="44" fill="none" stroke="${c}" stroke-width="2.4"/>
      <circle cx="56" cy="56" r="38" fill="none" stroke="${c}" stroke-width="1" stroke-dasharray="2 2"/>
      <path d="M28 60 Q28 74 56 74 Q84 74 84 60 Z" fill="${c}" opacity="0.22"/>
      <path d="M32 61 Q44 56 56 61 T80 61" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M43 52 Q39 42 45 34 M56 51 Q52 40 58 31 M69 52 Q65 42 71 34" fill="none" stroke="${c}" stroke-width="2.1" stroke-linecap="round"/>
      <text x="56" y="25" text-anchor="middle" font-size="7.2" font-weight="800" fill="${c}" font-family="ui-monospace,monospace" letter-spacing="0.8">127.0.0.1</text>
      <text x="56" y="86" text-anchor="middle" font-size="7.8" font-weight="800" fill="${c}" font-family="ui-monospace,monospace" letter-spacing="1">200 OK · 暖泉</text>
    `,
    // 菱形/六角雪峰极光章
    sleep_aurora: `
      <polygon points="56,10 98,34 98,78 56,102 14,78 14,34" fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round"/>
      <polygon points="56,16 92,37 92,75 56,96 20,75 20,37" fill="none" stroke="${c}" stroke-width="0.9" stroke-dasharray="2.5 2"/>
      <path d="M28 44 Q46 31 64 41 T86 35" fill="none" stroke="${c}" stroke-width="3" opacity="0.45" stroke-linecap="round"/>
      <polygon points="36,70 56,42 76,70" fill="${c}"/>
      <polygon points="50,70 56,55 62,70" fill="#FCF9F2"/>
      <circle cx="38" cy="34" r="3.5" fill="${c}" opacity="0.65"/>
      <text x="56" y="84" text-anchor="middle" font-size="7.8" font-weight="800" fill="${c}" font-family="ui-monospace,monospace" letter-spacing="1.2">SLEEP · ZZZ</text>
    `,
    // 竖版复古邮戳票框章（灯笼）
    utf8_alley: `
      <rect x="18" y="12" width="76" height="88" rx="9" fill="none" stroke="${c}" stroke-width="2.4"/>
      <rect x="23" y="17" width="66" height="78" rx="6" fill="none" stroke="${c}" stroke-width="0.9" stroke-dasharray="3 2"/>
      <ellipse cx="56" cy="49" rx="17" ry="20" fill="${c}" opacity="0.88"/>
      <path d="M40 43 Q56 48 72 43 M40 55 Q56 60 72 55" fill="none" stroke="#FCF9F2" stroke-width="1.3"/>
      <rect x="49" y="27" width="14" height="3.5" rx="1" fill="${c}"/>
      <line x1="56" y1="69" x2="56" y2="77" stroke="${c}" stroke-width="2" stroke-linecap="round"/>
      <text x="56" y="89" text-anchor="middle" font-size="8.2" font-weight="800" fill="${c}" font-family="ui-monospace,monospace" letter-spacing="1">UTF-8 · 提灯</text>
    `,
  }[card.id] || extraStamp(card);

  return `
  <svg class="archive-stamp" viewBox="0 0 112 112" width="104" height="104" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <filter id="dryink-${uid}" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.88" numOctaves="2" seed="13" result="n"/>
        <feColorMatrix type="matrix" in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1.45 0.12" result="mask"/>
        <feComposite in="SourceGraphic" in2="mask" operator="in"/>
      </filter>
    </defs>
    <g filter="url(#dryink-${uid})" opacity="0.9">
      ${shapes}
    </g>
  </svg>`;
}

// 127.0.0.1 — the river rises as steam and returns to its own spring.
// The waterline is shared by both poses. Only the surface overlaps the puppets.
function sceneLocalhostOnsen(uid,dual) {
  const paint=inks(uid),{ink,motif}=paint;
  const night='#100d27',wood='#251331',plum='#532953',ice='#f2ffff',coral='#ff8876';
  const sky=ink('evening',['#191338','#4e386f','#b96291','#ffb293','#ffdee4']);
  const pool=ink('spring',['#dda1c0','#93659c','#594979','#212746','#151634']);
  const light=ink('lightwell',['#fff8e3','#ffb8ac'],true);
  const fire=ink('lamplight',['#ffdca0','#ff604f'],true);
  const vapor=ink('mistbank',['#ffeafa','#d1dbff'],true);
  const river=ink('return',['#fffcee','#ffdda8','#ff8e9d','#ff94b8'],false,32);
  const pane=ink('paper',['#ff9471','#ffe8af','#ffab80']);
  const lamp=motif(oval(0,0,47,53,fire)+round(-9,-16,18,32,8,pane)+
    rect(-6,-18,12,4,wood)+rect(-6,14,12,4,wood)+line('M0 18V25',coral,2));
  const lodge=motif(
    rect(-52,-55,104,61,wood)+rect(-43,-45,86,34,pane)+
    repeat(7,i=>rect(-36+i*12,-46,i%2?1:4,39,wood))+
    path('M-66-55Q-41-53-25-75H26Q40-55 66-55L53-48H-52Z',night)+
    line('M-65-55Q-35-57-25-75H26Q40-55 66-55',coral,1.2)+
    path('M-58-21H58V-18H-58ZM-62-6H62L55 0H-55Z',night)+
    repeat(9,i=>rect(-49+12*i,-21,2,17,night)));
  const inn=(x,y,s,n)=>at(x,y,s,repeat(n,i=>at(0,-i*53,1-i*.08,lodge)));

  const back=rect(0,0,540,248,sky)+dust(85,26,8,490,151,'#ffdfeb',1.4)+
    oval(291,188,196,122,light)+
    path('M0 184L114 126L133 138L181 116L212 132L240 130L291 163L353 142L388 150L450 118L540 171V252H0Z','#935684')+
    fade(.65,oval(270,168,271,78,light))+
    // One strand dives behind the ridge, the other runs over it.
    fade(.48,path('M167 203C224 197 334 97 380 99C449 102 374 179 279 136C169 86 170 58 228 57C294 55 323 168 403 208L388 210C324 183 282 51 220 63C175 68 207 96 280 129C360 167 432 108 380 105C345 101 219 213 167 211Z',river))+
    line('M174 207C227 197 334 96 380 99C449 102 374 179 279 136C169 86 170 58 228 57C294 55 323 168 403 208',ice,1.45)+
    oval(229,58,47,44,light)+star(229,58,12,ice)+star(360,102,6,ice)+
    fade(.75,dust(34,167,63,240,106,ice,1.35))+
    path('M0 136L140 134L214 183L255 192L294 207L347 162L393 166L470 100L540 108V250H0Z',plum)+
    fade(.6,inn(202,220,.47,2)+inn(348,206,.44,2)+inn(299,224,.31,1))+
    oval(273,216,209,47,vapor)+
    inn(125,223,.87,3)+inn(390,232,.69,3)+inn(451,208,.85,2)+
    path('M136 225Q263 166 404 219L411 244Q263 188 133 249Z',wood)+
    line('M136 213Q263 153 404 207M136 226Q263 166 404 220',wood,3)+
    repeat(16,i=>rect(149+i*16,181+24*((i-7.5)/7.5)**2,2,15,wood))+
    line('M144 225Q264 167 402 221',coral,2)+
    oval(279,225,215,50,vapor)+
    path('M0 0H173Q124 32 52 45V230L0 271ZM540 0H381Q435 33 489 40V217L540 262Z',night)+
    path('M540 69Q452 65 405 40Q422 63 483 83V254H540ZM0 72L85 55L57 76V264H0Z',wood)+
    line('M82 37V99M440 62V94M469 72V120',night,2)+at(82,114,1.49,lamp)+at(440,110,.77,lamp)+at(469,131,.6,lamp)+
    path('M0 207L62 193L101 204L142 235H404L441 206L502 188L540 194V279H0Z',night)+
    path('M0 234Q105 250 207 236Q279 229 352 236T540 234V420H0Z',pool)+oval(265,245,206,33,light)+
    fade(.47,oval(92,266,42,71,fire)+oval(446,262,36,57,fire))+
    fade(.54,flecks(109,246,77,84,'#ffe3bf')+flecks(445,244,53,68,'#ffd2b5'))+
    fade(.49,oval(277,236,290,46,vapor))+oval(142,241,116,16,vapor)+
    fade(.5,oval(414,236,153,21,vapor)+oval(220,231,122,29,vapor))+
    fade(.45,path('M26 246Q115 234 201 245T416 242Q265 264 186 249T26 246Z',ice));

  const ripple=(x,y)=>at(x,y,1,oval(0,1,63,5,'#42355f')+
    line('M-65-1Q-66 9 3 9T64-1M-93 2Q-76 12-26 13M35 13Q92 9 94 2',ice,1.4));
  const front=path('M0 326Q270 337 540 326V420H0Z',ink('nearwater',['#645684','#28294e','#080d26']))+
    fade(.64,dual?ripple(235,332)+ripple(352,332):ripple(278,332))+
    fade(.63,oval(115,319,128,68,vapor)+oval(451,313,126,51,vapor)+oval(292,339,177,13,vapor))+
    fade(.36,path('M100 312C174 284 86 265 159 209C108 266 197 286 100 312ZM421 323C482 280 391 269 452 235C409 276 492 281 421 323Z',vapor))+
    path('M0 280L56 310L72 344L146 358L186 386L375 389L426 358L479 353L501 318L540 307V420H0Z',night)+
    path('M0 294L55 311L72 343L43 321ZM70 345L144 356L186 385L144 371L103 369ZM371 389L424 356L478 351L443 362Z',plum)+
    line('M186 386Q277 398 376 389M398 367H429M118 345H150','#d59eb4',1.5)+
    fade(.87,oval(103,366,87,42,fire))+at(92,339,1.23,lamp)+
    at(459,378,1,round(-36,-16,72,28,4,'#d28b77')+rect(-30,-13,60,1,'#ffeece')+
      '<text font-size="13" font-family="monospace" text-anchor="middle" y="3" fill="#361735">200 OK</text>',-8);
  return {defs:paint.defs,back,front};
}

// Artwork and portrait placement must use the same baseline.
export const portraitFloor=(slot,special)=>slot.y+slot.h-(special?12:0);
export function buildPostcardArtworkSVG(card, uid, { dual = false, paperGrain = true, special = false, sceneryOnly = false } = {}) {
  const s = !special ? islandPanorama(card.id,uid)
    : card.id==='localhost_onsen' ? sceneLocalhostOnsen(uid,dual)
    : portraitPrint(card.id,uid);
  const slots = sceneryOnly ? [] : landscapeSlots(card,dual,special);
  const shadowMarkup = card.id==='localhost_onsen' ? '' : slots.map(sl=>{
    const x=sl.x+sl.w/2, y=portraitFloor(sl,special);
    return `<g transform="translate(${x} ${y})">
      ${special?'<ellipse rx="63" ry="11" fill="url(#'+uid+'-bounce)"/>':''}
      <ellipse rx="${sl.w*.31}" ry="${sl.h*.049}" fill="url(#${uid}-footShadow)"/>
    </g>`;
  }).join('');

  const towelMarkup = slots
    .filter(sl => sl.towel)
    .map(sl => `
      <g transform="translate(${sl.towel.x} ${sl.towel.y}) rotate(-4)">
        <rect x="-17" y="-5" width="34" height="11.5" rx="5.7" fill="#D5C6B8" opacity="0.45"/>
        <rect x="-17" y="-6.5" width="34" height="11.5" rx="5.7" fill="#FFFDF9"/>
        <rect x="-12" y="-1.2" width="24" height="2" rx="1" fill="#EFE4D7"/>
      </g>`)
    .join('');

  return `
  <svg class="pc-art-svg" data-edition="${special?'archive':'panorama'}" viewBox="0 0 540 420" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="${uid}-title">
    <title id="${uid}-title">${card.title} · ${special?'档案特印':'风景版'}</title>
    <defs>
      ${s.defs}
      <radialGradient id="${uid}-bounce">
        <stop stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}-footShadow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#080808" stop-opacity=".56"/>
        <stop offset="68%" stop-color="#080808" stop-opacity="0.1"/>
        <stop offset="100%" stop-color="#080808" stop-opacity="0"/>
      </radialGradient>
      <filter id="${uid}-grain" color-interpolation-filters="sRGB" x="0%" y="0%" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".31 .37" numOctaves="2" seed="19"/>
        <feColorMatrix type="saturate" values="0"/>
        <feComponentTransfer>
          <feFuncR type="linear" slope="3.8" intercept="-1.4"/><feFuncG type="linear" slope="3.8" intercept="-1.4"/><feFuncB type="linear" slope="3.8" intercept="-1.4"/>
          <feFuncA type="linear" slope="0" intercept="1"/>
        </feComponentTransfer>
      </filter>
      <clipPath id="${uid}-clip">
        <rect width="540" height="420" rx="8"/>
      </clipPath>
    </defs>

    <g clip-path="url(#${uid}-clip)">
      <g class="pc-layer-back">${s.back}
        ${paperGrain ? `<rect class="pc-grain-rect" width="540" height="420" opacity=".029" filter="url(#${uid}-grain)" pointer-events="none"/>` : ''}
      </g>
      <g class="pc-layer-shadow">${shadowMarkup}</g>
      <g class="pc-char-slot" data-card-slot="${card.id}"></g>
      <g class="pc-layer-prop">${towelMarkup}</g>
      <g class="pc-layer-front">${s.front}</g>
    </g>
  </svg>`;
}
