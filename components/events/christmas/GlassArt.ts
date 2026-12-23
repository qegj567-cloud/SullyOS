export const GLASS_MOTIFS = ['牵手猫','小狗','垂耳兔','小熊','企鹅','狐狸','小鹿','海豹','鲸鱼','小鸟','爱心','蝴蝶结','雪人','圣诞树','围巾','小屋','小汽车','热可可','咖啡杯','礼盒','雪花','月亮','流星','星球','纸飞机','情书','纸船','铃铛','棉手套','姜饼人','棒棒糖','甜甜圈','草莓','郁金香','四叶草','蝴蝶'] as const;
type Motif = typeof GLASS_MOTIFS[number];
export type GlassReply = {motif: string; caption: string; words: string[]};
type Point = {x:number; y:number};
const captions: Record<Motif,string> = {
    牵手猫:'爪子借我', 小狗:'等你回家', 垂耳兔:'悄悄话给我', 小熊:'抱一个', 企鹅:'一起摇摇摆摆',
    狐狸:'藏好尾巴', 小鹿:'慢点等我', 海豹:'贴一贴', 鲸鱼:'一起去看海', 小鸟:'窗边见',
    爱心:'偏心给你', 蝴蝶结:'今天打个结', 雪人:'明天再见', 圣诞树:'灯给你点', 围巾:'分你一半',
    小屋:'给你留灯', 小汽车:'副驾留给你', 热可可:'趁热喝', 咖啡杯:'多加一颗糖', 礼盒:'只准你拆',
    雪花:'接到了', 月亮:'晚安呀', 流星:'快许愿', 星球:'绕着你转', 纸飞机:'飞去你那边',
    情书:'只给你看', 纸船:'一起出发', 铃铛:'听见了吗', 棉手套:'分你左手', 姜饼人:'偷偷咬一口',
    棒棒糖:'甜不甜', 甜甜圈:'一人一半', 草莓:'最大的给你', 郁金香:'送你一朵', 四叶草:'今天好幸运', 蝴蝶:'落在你手心',
};

const clean = (v:unknown,n:number) => typeof v === 'string' ? Array.from(v.trim().replace(/\s+/g,' ')).slice(0,n).join('') : '';
export function chooseGlassReply(seed:string, strokes:Point[][], words:string, idea?:GlassReply):GlassReply {
    let hash = 17;
    const mix = (n:number) => { hash=(Math.imul(hash,31)+n)>>>0; };
    for (const c of seed+words) mix(c.charCodeAt(0));
    for (const s of strokes) { mix(s.length); mix(Math.round((s[0]?.x || 0)*100)); mix(Math.round((s[0]?.y || 0)*100)); }
    const offered = GLASS_MOTIFS.find(m=>m===idea?.motif);
    const named = GLASS_MOTIFS.find(m=>words.includes(m)) ??
        (/猫/.test(words)?'牵手猫':/兔/.test(words)?'垂耳兔':/喜欢|爱你/.test(words)?'爱心':/晚安|好梦/.test(words)?'月亮':/冷|暖/.test(words)?'围巾':undefined);
    const motif = offered || named || GLASS_MOTIFS[hash%GLASS_MOTIFS.length];
    const lines = Array.isArray(idea?.words) ? idea.words.map(s=>clean(s,72)).filter(Boolean).slice(0,3) : [];
    const caption = clean(idea?.caption,12) || captions[motif];
    const opening = !strokes.length && !words ? '那我先偷偷占一块，给你留个位置。' : [
        '你手先别拿开，借我比一下大小。', '等一下，旁边这小块留给我。', '好啦，换我。画歪了你可不许笑。',
    ][hash%3];
    return {motif,caption,words:lines.length ? lines : [opening,
        ['认出来了吗？我画的是'+motif+'。咱俩的名字也得写在一起。','画好了。'+caption+'。旁边那个小心形……是我故意多画的。','就这样，谁都不许擦掉。尤其是我们名字中间那一笔。'][hash%3]]};
}

// Hand-lettered on a 100 x 100 square. Each M starts a new finger stroke.
// A vertical bar switches ink, first moonlight, then rose and honey.
const oval = (x:number,y:number,r:number,h=r) => `M${x-r} ${y}a${r} ${h} 0 1 0 ${2*r} 0a${r} ${h} 0 1 0 -${2*r} 0`;
const heart = (x:number,y:number,s:number) => `M${x} ${y+s}c${-2*s} ${-1.3*s} ${-s} ${-2.8*s} 0 ${-1.8*s}c${s} ${-s} ${2*s} ${.5*s} 0 ${1.8*s}`;
const eyes = (x=50,y=52,d=12) => `M${x-d} ${y}v2M${x+d} ${y}v2M${x-4} ${y+6}q4 5 8 0`;
const sparkle = 'M50 7L54 21 67 25 53 29 50 42 47 29 33 25 47 21Z';
const steam = 'M36 27Q28 23 36 14M48 24C38 16 56 15 49 6M61 28Q69 23 63 16';
const star = 'M50 4L55 14 66 16 57 24 60 35 50 29 40 35 43 24 34 16 45 14Z';
const petals = (n:number, build:(p:(x:number,y:number)=>string)=>string) => Array.from({length:n},(_,i)=>{
    const a=i*2*Math.PI/n;
    return build((x,y)=>Math.round(50+x*Math.cos(a)-y*Math.sin(a))+' '+Math.round(50+x*Math.sin(a)+y*Math.cos(a)));
}).join('');
const motifs:Record<Motif,string> = {
    牵手猫:'M17 34L12 15 28 24 44 16 43 35Q55 61 29 60Q4 61 17 34M57 35L56 16 72 24 88 15 83 34Q96 60 71 60Q45 60 57 35'+eyes(29,40,7)+eyes(71,40,7)+'M23 60Q4 98 35 88L39 77Q50 86 50 74Q40 68 38 60M77 60Q96 98 65 88L61 77Q50 86 50 74Q60 68 62 60M18 82Q2 80 8 68M82 82Q98 80 92 68|'+heart(50,10,6),
    小狗:'M27 27Q49 12 73 27C91 24 102 68 82 65Q74 63 73 40M27 27C9 24-2 68 18 65Q26 63 27 40M22 59C15 91 85 91 78 59'+eyes(50,49,13)+oval(50,60,4,3)+'M50 63Q46 71 40 65M50 63Q54 71 60 65|M46 68Q50 82 54 68',
    垂耳兔:'M28 34Q50 18 72 34C99 17 104 78 83 74Q73 73 75 43M28 34C1 17-4 78 17 74Q27 73 25 43M23 67Q50 94 77 67'+eyes(50,52,14)+'|M9 57Q12 35 20 39M91 57Q88 35 80 39'+heart(66,28,7),
    小熊:oval(50,54,34,31)+'M18 42C-6 22 25 1 34 26M82 42C106 22 75 1 66 26'+oval(50,63,14,11)+eyes(50,48,15)+'M46 60L54 60 50 63Z|M22 33Q17 21 27 25M78 33Q83 21 73 25',
    企鹅:oval(50,48,31,39)+'M50 42C23 19 14 85 50 87C86 85 77 19 50 42M19 43Q1 73 22 66M81 43Q99 73 78 66M38 46v2M62 46v2|M22 59Q50 66 78 59M64 62L73 78 81 75 73 62||M44 52L56 52 50 56Z M24 88Q34 82 44 91H24M76 88Q66 82 56 91H76',
    狐狸:'M50 85Q32 70 9 62L21 38 16 10 42 27Q50 24 58 27L84 10 79 38 91 62Q68 70 50 85M10 62Q33 48 50 75Q67 48 90 62M32 50l7 3M68 50l-7 3M47 73H53L50 76Z|M23 21L28 35 35 29M77 21L72 35 65 29',
    小鹿:oval(50,60,27,29)+'M27 46Q8 48 6 28Q19 25 31 38M73 46Q92 48 94 28Q81 25 69 38M39 34L27 18 27 6M30 22L13 12M61 34L73 18 73 6M70 22L87 12'+eyes(50,55,12)+'|'+oval(50,68,6,4),
    海豹:'M9 64Q19 18 46 26Q63 28 72 61Q92 30 94 53Q96 62 78 68Q43 87 9 64M37 64Q43 77 53 63M20 50L8 47M21 53L8 55M53 50L65 47M53 53L64 55'+eyes(37,43,10)+'|'+heart(73,22,8),
    鲸鱼:'M8 55C8 20 52 16 68 57Q75 54 77 36Q85 35 85 45Q91 39 96 43Q92 60 79 62Q42 103 8 55M11 60Q25 70 34 60M40 59Q50 72 59 56M25 48v2M35 25Q37 9 25 10M40 24Q43 10 54 15|'+heart(21,15,5),
    小鸟:'M12 32L28 36Q49 12 67 35Q80 50 92 37L80 63Q39 97 28 42Z M45 49Q50 71 73 50Q53 54 45 49M40 35v2M46 74L43 83M59 74L58 83||M15 85Q53 81 87 88M68 84Q79 66 87 72L68 84',
    爱心:heart(50,47,38)+'|'+heart(52,47,27)+'||M9 73L29 64M76 38L94 26 87 39M94 26L80 27M8 66L12 72 10 79',
    蝴蝶结:oval(50,44,9,10)+'M41 39Q1-7 9 48Q6 82 43 50M59 39Q99-7 91 48Q94 82 57 50M42 51Q34 68 15 76L30 79 30 90Q53 76 49 54M58 51Q66 68 85 76L70 79 70 90Q47 76 51 54|M22 38L41 44 25 50M78 38L59 44 75 50',
    雪人:oval(50,34,18,16)+oval(50,70,26,21)+'M42 31v1M57 31v1M37 21L38 7H59L64 21M26 21H72M26 62L9 44M11 37V47L4 46M74 62L91 44M89 37V47L96 46M50 65v2M50 77v2|M30 46Q50 53 70 46V54Q50 62 30 54Z M62 57L71 73 78 67 67 54||M48 36L63 37 48 41Z',
    圣诞树:'M45 28L24 45H34L16 63H29L9 82Q50 93 91 82L71 63H84L66 45H76L55 28M43 86V95H57V86|M33 45Q51 60 68 45M25 64Q56 83 74 65||'+star+oval(40,59,3)+oval(63,77,3),
    围巾:'M20 19Q54 6 79 20L85 36Q71 58 18 45L15 29ZM25 46L14 81 38 87 51 51M50 51L72 86 92 71 68 46M18 82L15 91M27 85L25 94M36 88L36 96M75 86L80 94M86 78L92 85|M19 68L42 74M20 62L43 68M67 76L86 63M17 31Q57 46 81 23',
    小屋:'M6 47L50 10 94 47H83V87H17V47Z M20 47H82M64 22V13H76V33M28 86V62Q38 50 48 62V86||M58 56H74V72H58ZM66 56V72M58 64H74'+heart(50,34,6),
    小汽车:'M19 68H7V47L25 44 37 26H65L79 44 94 49V68H84M36 68H64M32 44L41 31H61L72 44ZM52 32V44M50 52H58'+oval(27,68,9)+oval(74,68,9)+'|M7 54H14M87 54H93||M38 21H68M44 21V10H62V21M52 10V21',
    热可可:steam+'M15 37Q16 87 44 87Q75 87 75 37M75 41C103 38 93 71 70 68M15 89H78'+oval(45,37,30,5)+'|'+heart(45,62,11),
    咖啡杯:steam+'M17 34H73V84H17ZM73 42C103 29 102 76 73 71M8 89H84M18 43H73M17 76H73||'+oval(46,59,8,12)+'M46 47C35 58 57 63 46 71',
    礼盒:'M12 32H88V48H12ZM18 49V87H82V49|M42 32V86H58V32M50 32C8 27 35-9 50 32C65-9 92 27 50 32ZM50 32L27 63M50 32L71 63',
    雪花:petals(6,p=>'M50 50L'+p(0,44)+'M'+p(-8,31)+'L'+p(0,22)+' '+p(8,31)+'M'+p(-4,39)+'L'+p(0,34)+' '+p(4,39))+'||'+oval(50,50,12),
    月亮:'M65 9C-1 3-13 97 57 91Q76 88 90 65C38 83 24 35 65 9ZM24 43Q29 50 33 43M24 56Q32 63 38 56||M72 21L75 33 85 35 75 38 72 48 69 38 59 35 69 33ZM48 74l5 4',
    流星:'M66 8L72 20 88 23 77 34 81 48 66 41 52 48 55 34 44 23 60 20ZM48 32Q18 39 7 87Q35 57 55 55M47 47L12 81||M76 56L79 66 86 69 79 71 76 81 72 72 64 69 72 66Z',
    星球:oval(50,50,31)+'M34 38Q38 29 50 27M56 71L66 65||M20 52C-32 96 136 22 78 33M21 54C-32 108 136 26 81 37M83 8V22M76 15H90',
    纸飞机:'M7 40L92 14 69 83 49 64 34 81 33 53Z M34 81L41 58 92 14 33 53M41 58L49 64|M6 73Q12 73 16 67M19 63L23 59M11 88L24 77',
    情书:'M8 25H92V80H8ZM8 25L42 52M92 25L58 52M8 80L38 52M92 80L62 52|'+heart(50,54,10)+'||M26 19l-7-8M50 17V5M75 19l7-8',
    纸船:'M5 53L50 66 95 53 76 80H23ZM18 56L48 17 82 56M48 17L50 66M24 57L49 45 74 57|M48 17V6L67 12 48 17||M9 88Q21 94 32 88T55 88T80 88T93 88',
    铃铛:oval(50,15,7,9)+'M10 73Q23 66 25 40C27 9 73 9 75 40Q77 66 90 73V80H10ZM12 73H89M40 80Q50 99 60 80M34 42Q33 33 43 29|M22 59Q50 68 78 59||M81 32l8-9M85 44l10-1M19 32l-8-9M15 44L5 43',
    棉手套:'M23 72Q5 4 40 8Q61 6 61 43C83 21 99 42 66 72ZM18 73H71V88H18ZM25 79V85M32 79V85M40 79V85M48 79V85M56 79V85M64 79V85|'+heart(40,42,13),
    姜饼人:'M38 35C12-5 88-5 62 35C103 18 103 61 67 52C73 64 93 83 74 90Q65 94 50 72Q34 96 24 89C9 80 30 58 33 52C-3 61-3 18 38 35ZM42 21v2M58 21v2M45 29Q50 34 55 29M19 36L26 41 19 47M81 36L74 41 81 47M26 70L35 69 38 80M74 70L65 69 62 80|'+oval(50,46,3)+oval(50,59,3),
    棒棒糖:oval(50,35,28)+'M46 64V91H54V64|M50 35C37 26 41 52 56 44C80 30 46 1 31 30C22 58 67 72 75 32M45 70L29 64V78L45 70M55 70L70 64V78L55 70',
    甜甜圈:oval(50,49,41,39)+oval(50,49,15,13)+'M10 43Q25 35 24 48T39 62Q45 54 50 64Q60 80 68 61T83 48Q94 55 90 43|M25 28l5 4M44 19l5 4M76 32l-7 3M29 68l-5-6M58 78l6-3||M57 27l3-5M40 73l5 5M80 59l-4 5',
    草莓:'M36 30C-10 29 27 89 50 92C73 89 110 29 64 30M50 24Q19 3 36 30L13 36Q30 44 41 36L50 51 59 36Q70 44 87 36L64 30Q81 3 50 24M50 21Q48 8 60 6||M32 48l3 4M64 49l-2 5M38 65l3 4M58 68l2-4M49 56v5M50 77v4',
    郁金香:'M49 55Q42 67 51 93M46 78Q34 58 12 56Q29 82 46 78M50 86Q67 57 88 63Q79 82 50 86|M49 55Q21 53 21 15Q39 19 50 36Q61 19 79 15Q78 54 49 55M35 20L50 5 65 20M50 37L43 50',
    四叶草:petals(4,p=>'M50 50C'+p(-39,28)+' '+p(-13,58)+' '+p(0,34)+'C'+p(13,58)+' '+p(39,28)+' 50 50M50 50L'+p(0,23))+'||M52 52Q90 70 81 92',
    蝴蝶:'M46 45C25-11-12 16 24 52C-3 77 35 105 46 59M54 45C75-11 112 16 76 52C103 77 65 105 54 59M49 36Q41 12 32 12M51 36Q59 12 68 12'+oval(50,53,5,19)+'|M26 52L44 51M74 52L55 51M40 45Q12 34 22 21M60 45Q88 34 78 21||'+oval(28,69,6,9)+oval(72,69,6,9),
};

type Stroke = {shape:Path2D; guide:SVGPathElement; len:number; ink:string};
const cache = new Map<string, {strokes:Stroke[]; length:number}>();
const colors = ['#effaff','#ffb9bd','#ffe0a3'];
const signature = heart(50,50,33);
// Only trusted, hardcoded pen paths reach the SVG/Canvas APIs. Each stroke has its own clock.
function getPen(source:string) {
    const cached = cache.get(source);
    if (cached) return cached;
    const strokes:Stroke[]=[];
    let length=0;
    source.split('|').forEach((layer,i)=>{
        for (const d of layer.split(/(?=M)/).filter(Boolean)) {
            const guide=document.createElementNS('http://www.w3.org/2000/svg','path');
            guide.setAttribute('d',d);
            const len=guide.getTotalLength();
            if (len<=0) continue;
            strokes.push({shape:new Path2D(d), guide, len, ink:colors[Math.min(i, 2)]});
            length+=len+8;
        }
    });
    const pen={strokes,length};
    cache.set(source,pen);
    return pen;
}
const clamp=(n:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n));
function trace(ctx:CanvasRenderingContext2D, d:string, x:number, y:number, size:number, phase:number, bold=false) {
    if (phase<=0) return;
    const {strokes,length}=getPen(d);
    ctx.save();
    ctx.translate(x-size/2,y-size/2);
    ctx.scale(size/100,size/100);
    ctx.lineCap='round';
    ctx.lineJoin='round';
    let elapsed=length*phase;
    for (const s of strokes) {
        if (elapsed<=0) break;
        const drawing=elapsed<s.len;
        if (drawing) ctx.setLineDash([elapsed,s.len+1]);
        ctx.strokeStyle='rgba(19,35,69,.62)';
        ctx.lineWidth=bold?11:3.5;
        ctx.stroke(s.shape);
        ctx.strokeStyle=s.ink;
        ctx.lineWidth=bold?8:2.15;
        ctx.stroke(s.shape);
        if (drawing) {
            const p=s.guide.getPointAtLength(elapsed);
            ctx.fillStyle='#fff8cb';
            ctx.shadowColor='#ffce86';
            ctx.shadowBlur=12;
            ctx.beginPath();
            ctx.arc(p.x,p.y,bold?5:3,0,Math.PI*2);
            ctx.fill();
        }
        elapsed-=s.len+8;
    }
    ctx.restore();
}

/** Keep the original geometry unless the whole sheet is full. In that case gently
 * frame the user's complete drawing on one side instead of crossing its lines. */
export function glassLayout(strokes:Point[][], w:number, h:number) {
    let x0=w, x1=0, y0=h, y1=0;
    for (const line of strokes) for (const p of line) {
        x0=Math.min(x0,p.x*w); x1=Math.max(x1,p.x*w);
        y0=Math.min(y0,p.y*h); y1=Math.max(y1,p.y*h);
    }
    const font=clamp(Math.min(w/23,h/47),11,18);
    const top=Math.max(h*.152,Math.min(92,h*.21)), bottom=h*.55;
    const band=bottom-top, margin=w*.055;
    const limit=Math.min(w*.36,band*.73,170);
    const gap=font*.85;
    const label=font*1.7;
    const nameY=top-font*1.65;
    const empty=x0>x1;
    if(empty) {
        x0=x1=.5*w;
        y0=y1=(top+bottom)/2;
    }
    const width=Math.max(1,x1-x0),height=Math.max(1,y1-y0);
    const midX=(x0+x1)/2, midY=(y0+y1)/2;
    let scale=Math.min(1,(w-2*margin)/width,band/height);
    const atX=clamp(midX,margin+width*scale*.5,w-margin-width*scale*.5);
    const atY=clamp(midY,top+height*scale*.5,bottom-height*scale*.5);
    const a=atX-width*scale*.5-gap,b=atX+width*scale*.5+gap;
    const c=atY-height*scale*.5-gap,d=atY+height*scale*.5+gap;
    const box=(l:number,r:number,t:number,u:number) => {
        const size=Math.min(r-l,u-t-label,limit);
        return {x:clamp(midX,l+size*.5,r-size*.5),y:clamp(midY,t+size*.5,u-size*.5-label),size,space:r-l};
    };
    const spots=[box(b,w-margin,top,bottom),box(margin,a,top,bottom),
        box(margin,w-margin,d,bottom),box(margin,w-margin,top,c)];
    let slot = empty ? box(margin,w-margin,top,bottom) : spots.sort((p,q)=>q.size-p.size)[0];
    let px=atX;
    if (!empty && slot.size<limit*.64) {
        const onRight=midX<=w/2;
        const reserve=limit+gap;
        scale=Math.min(scale,(w-2*margin-reserve)/width);
        px=onRight ? Math.min(px,w-margin-reserve-.5*width*scale) : Math.max(px,margin+reserve+.5*width*scale);
        slot=onRight ? box(w-margin-limit,w-margin,top,bottom) : box(margin,margin+limit,top,bottom);
    }
    return {...slot,scale,dx:px-midX*scale,dy:atY-midY*scale,font,nameY,bandBottom:bottom};
}
export type GlassLayout = ReturnType<typeof glassLayout>;
const inkText = (ctx:CanvasRenderingContext2D,text:string,x:number,y:number,size:number,
    max:number,color:string,amount=1,align:CanvasTextAlign='center') => {
    if (!text || amount<=0) return;
    ctx.font=`600 ${size}px "Kaiti SC","KaiTi","STKaiti","Songti SC",serif`;
    ctx.textBaseline='middle';
    ctx.textAlign=align;
    ctx.fillStyle=color;
    ctx.shadowColor='#0b183d';
    ctx.shadowBlur=4;
    const letters=Array.from(text);
    const count=Math.ceil(letters.length*clamp(amount));
    const visible=letters.slice(0,count).join('');
    // Reveal with a stable origin; long names do not push the other signature away.
    const total=ctx.measureText(text).width, ratio=Math.min(1,max/Math.max(1,total));
    const start=align==='right'?x-total*ratio:align==='center'?x-total*ratio/2:x;
    ctx.textAlign='left';
    ctx.fillText(visible,start,y,Math.max(.01,ctx.measureText(visible).width*ratio));
};

export function paintGlassPair(ctx:CanvasRenderingContext2D,w:number,h:number,layout:GlassLayout,
    strokes:Point[][],reply:GlassReply,user:string,partner:string,text:string,t:number) {
    const {dx,dy,scale,x,y,size,font,nameY,space,bandBottom}=layout;
    const move=clamp(t*9);
    ctx.save();
    ctx.translate(dx*move,dy*move);
    const zoom=1-(1-scale)*move;
    ctx.scale(zoom,zoom);
    ctx.lineCap=ctx.lineJoin='round';
    ctx.lineWidth=2.8/zoom;
    ctx.strokeStyle='#ffe3a8';
    ctx.shadowColor='#33496f';
    ctx.shadowBlur=5;
    for(const line of strokes) {
        ctx.beginPath();
        for (let i=0;i<line.length;i++) {
            const p=line[i];
            if (!i) ctx.moveTo(p.x*w,p.y*h);
            else ctx.lineTo(p.x*w,p.y*h);
        }
        ctx.stroke();
    }
    ctx.restore();
    const main=GLASS_MOTIFS.find(m=>m===reply.motif) || '爱心';
    trace(ctx,motifs[main],x,y,size,clamp((t-.09)/.57));
    trace(ctx,'||'+sparkle,x-size*.43,y-size*.31,size*.19,clamp((t-.61)*14),true);
    trace(ctx,'||'+sparkle,x+size*.435,y+size*.42,size*.14,clamp((t-.67)*15),true);
    ctx.save();
    inkText(ctx,reply.caption,x,y+size*.5+font*.78,font,Math.min(space,size*1.45),'#fff0ca',(t-.68)*8);
    const letters=Array.from(text.trim());
    if(letters.length) {
        const per=Math.max(10,Math.floor(w*.82/font));
        for(let i=0;i<2 && i*per<letters.length;i++) {
            const row=letters.slice(i*per,(i+1)*per).join('')+(i===1 && letters.length>2*per?'…':'');
            inkText(ctx,row,w/2,bandBottom+font*(1.3+i*1.25),font,w*.84,'#fff1cd');
        }
    }
    inkText(ctx,user,w/2-font,nameY,font*1.08,w*.36,'#ffe1a9',(t-.78)*13,'right');
    inkText(ctx,partner,w/2+font,nameY,font*1.08,w*.36,'#e1f5ff',(t-.85)*13,'left');
    ctx.restore();
    trace(ctx,'|'+signature,w/2,nameY,font*1.32,clamp((t-.92)*12.5),true);
}

export const GLASS_PATHS: Readonly<Record<string,string>> = motifs;
