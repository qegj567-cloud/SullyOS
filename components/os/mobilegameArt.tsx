import React from 'react';
import { AppID } from '../../types';

// ===== 手游主题专用插画 =====
// 二次元手绘风：平涂粉紫渐变 + 干净描边轮廓 + 二分阴影(cel) + 白色高光小细节。
// 每个 viewBox 64x64，className 控制尺寸。渐变 id 各自唯一，避免冲突。

const A = {
    purple1: '#cdbcf2', purple2: '#9a82d6', purpleLine: '#6f57b0', purpleSh: '#8265c4',
    pink1: '#fbcfe6', pink2: '#f09bcb', pinkLine: '#cf5e9e', pinkSh: '#e87fb8',
    peri1: '#c4d1f6', peri2: '#94aae6', periLine: '#6680cf', periSh: '#7e98de',
    gloss: '#ffffff',
};

const Sparkle: React.FC<{ x: number; y: number; s: number; c: string }> = ({ x, y, s, c }) => (
    <path d={`M${x} ${y - s} L${x + s * 0.3} ${y - s * 0.3} L${x + s} ${y} L${x + s * 0.3} ${y + s * 0.3} L${x} ${y + s} L${x - s * 0.3} ${y + s * 0.3} L${x - s} ${y} L${x - s * 0.3} ${y - s * 0.3} Z`} fill={c} />
);

// 行星 · 神经链接
const Planet: React.FC = () => (
    <svg viewBox="0 0 64 64" className="w-full h-full">
        <defs>
            <linearGradient id="mg-planet" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stopColor={A.purple1} /><stop offset="1" stopColor={A.purple2} /></linearGradient>
            <clipPath id="mg-planet-clip"><circle cx="30" cy="30" r="16" /></clipPath>
        </defs>
        <circle cx="30" cy="30" r="16" fill="url(#mg-planet)" stroke={A.purpleLine} strokeWidth="1.8" />
        <g clipPath="url(#mg-planet-clip)"><path d="M14 34 Q30 30 46 36 L46 50 L14 50 Z" fill={A.purpleSh} opacity="0.45" /></g>
        <ellipse cx="23" cy="22" rx="5.5" ry="3.4" fill={A.gloss} opacity="0.7" transform="rotate(-25 23 22)" />
        <ellipse cx="31" cy="31" rx="26" ry="8.5" fill="none" stroke={A.pinkLine} strokeWidth="4.6" transform="rotate(-22 31 31)" opacity="0.95" />
        <ellipse cx="31" cy="31" rx="26" ry="8.5" fill="none" stroke={A.pink1} strokeWidth="1.8" transform="rotate(-22 31 31)" opacity="0.9" />
        <Sparkle x={52} y={13} s={5} c={A.pink1} />
        <Sparkle x={12} y={46} s={3} c={A.gloss} />
    </svg>
);

// 大脑 · 记忆宫殿
const Brain: React.FC = () => (
    <svg viewBox="0 0 64 64" className="w-full h-full">
        <defs>
            <linearGradient id="mg-brain" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={A.pink1} /><stop offset="1" stopColor={A.pink2} /></linearGradient>
            <clipPath id="mg-brain-clip"><path d="M32 13 C21 13 15 21 18 29 C12 33 15 44 25 43 C27 49 37 49 39 43 C49 44 52 33 46 29 C49 21 43 13 32 13 Z" /></clipPath>
        </defs>
        <path d="M32 13 C21 13 15 21 18 29 C12 33 15 44 25 43 C27 49 37 49 39 43 C49 44 52 33 46 29 C49 21 43 13 32 13 Z" fill="url(#mg-brain)" stroke={A.pinkLine} strokeWidth="1.8" strokeLinejoin="round" />
        <g clipPath="url(#mg-brain-clip)"><rect x="32" y="12" width="20" height="40" fill={A.pinkSh} opacity="0.4" /></g>
        <path d="M32 15 V45" stroke={A.pinkLine} strokeWidth="1.8" opacity="0.55" fill="none" strokeLinecap="round" />
        <path d="M25 23 q5 2 1 7 M39 23 q-5 2 -1 7 M21 33 q5 3 9 1 M43 33 q-5 3 -9 1" stroke={A.gloss} strokeWidth="1.8" opacity="0.6" fill="none" strokeLinecap="round" />
        <Sparkle x={50} y={16} s={4.5} c={A.gloss} />
    </svg>
);

// 电话 · 电话
const Phone: React.FC = () => (
    <svg viewBox="0 0 64 64" className="w-full h-full">
        <defs><linearGradient id="mg-phone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={A.purple1} /><stop offset="1" stopColor={A.purple2} /></linearGradient></defs>
        <path d="M19 15 q-5 0 -5 5 q0 9 8 19 q10 13 21 16 q5 1 6 -3 l2 -6 q1 -3 -3 -4 l-7 -2 q-3 -1 -4 2 l-1 2 q-7 -4 -12 -12 l2 -1 q3 -1 2 -4 l-2 -7 q-1 -3 -4 -2 z" fill="url(#mg-phone)" stroke={A.purpleLine} strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M21 18.5 q-2.5 0 -2.5 3.2" stroke={A.gloss} strokeWidth="2" opacity="0.6" fill="none" strokeLinecap="round" />
        <path d="M42 14 a9 9 0 0 1 8 8 M44 9 a14 14 0 0 1 11 11" stroke={A.pink2} strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <Sparkle x={14} y={47} s={4} c={A.pink1} />
    </svg>
);

// 房子 · 小小窝
const House: React.FC = () => (
    <svg viewBox="0 0 64 64" className="w-full h-full">
        <defs>
            <linearGradient id="mg-house" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={A.peri1} /><stop offset="1" stopColor={A.peri2} /></linearGradient>
            <linearGradient id="mg-roof" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={A.purple1} /><stop offset="1" stopColor={A.purple2} /></linearGradient>
        </defs>
        <rect x="18" y="30" width="28" height="20" rx="3" fill="url(#mg-house)" stroke={A.periLine} strokeWidth="1.8" strokeLinejoin="round" />
        <rect x="38" y="30" width="8" height="20" fill={A.periSh} opacity="0.4" />
        <path d="M32 12 L52 31 Q53 33 50 33 L14 33 Q11 33 12 31 Z" fill="url(#mg-roof)" stroke={A.purpleLine} strokeWidth="1.8" strokeLinejoin="round" />
        <rect x="28" y="38" width="8" height="12" rx="2" fill={A.gloss} opacity="0.92" stroke={A.periLine} strokeWidth="1.2" />
        <circle cx="34" cy="44" r="1" fill={A.periLine} />
        <Sparkle x={50} y={16} s={4} c={A.pink1} />
    </svg>
);

// 六张目录插画共用糖果色描边与半透明投影，不用全局渐变 ID，
// 同一个应用也能出现在用户替换后的其他位置。
const ink='#67558e', lilac='#bca7f6', rose='#ffa6c4', honey='#ffda88', ice='#9fdef1';
function Charm({children,tilt=0}:{children:React.ReactNode;tilt?:number}){
    return <svg viewBox="0 0 72 72" width="100%" height="100%" aria-hidden="true" fill="none" stroke={ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="36" cy="63" rx="21" ry="3.2" fill="#9373ce" opacity=".16" stroke="none"/>
        <g transform={`rotate(${tilt} 36 36)`}>{children}</g>
    </svg>;
}
function Gleam({x,y,size=5}:{x:number;y:number;size?:number}){
    return <g stroke="none"><Sparkle x={x} y={y} s={size} c="#ffba68"/><circle cx={x+5} cy={y-5} r="1.55" fill="#e994bf"/></g>;
}
function Heart({x,y,scale=1}:{x:number;y:number;scale?:number}){
    return <g transform={`translate(${x} ${y}) scale(${scale})`}>
        <path d="M0 8C-16-2-7-12 0-5C7-12 16-2 0 8Z" fill={rose} strokeWidth="1.9"/>
        <path d="M-5-3q1-2 3-1" stroke="white" strokeWidth="1.6"/>
    </g>;
}

// 查手机 · 玻璃放大镜和爱心手机壳
const Smartphone=()=> <Charm tilt={-10}>
    <rect x="14" y="7" width="34" height="54" rx="8" fill={lilac}/>
    <rect x="18" y="11" width="26" height="43" rx="5" fill="#fffaff" strokeWidth="1.6"/>
    <path d="M20 24V16q0-3 3-3h16q3 0 3 3v10L20 44Z" fill="#e4efff" stroke="none"/>
    <path d="M27 13h8M29 57h4"/>
    <Heart x={29} y={28} scale={.87}/>
    <path d="M52 47l10 10q3 4 0 6t-6-1L47 51Z" fill={rose}/>
    <circle cx="44" cy="41" r="13" fill={honey}/>
    <circle cx="44" cy="41" r="9.5" strokeWidth="1.6" fill="#cff4fc"/>
    <path d="M38 40q1-4 5-5m4 12 2-2" stroke="white" strokeWidth="2.6"/>
    <Gleam x={57} y={18}/>
</Charm>;

// 见面 · 约好碰面的两张拍立得，心形夹子
const Rendezvous=()=> <Charm tilt={8}>
    <g transform="rotate(-21 30 36)">
        <rect x="10" y="13" width="36" height="44" rx="4" fill="#ffdbeb"/>
        <rect x="14" y="17" width="28" height="28" rx="2" fill={rose} strokeWidth="1.6"/>
    </g>
    <rect x="23" y="13" width="37" height="46" rx="4" fill="#fffaf1"/>
    <rect x="27" y="17" width="29" height="30" rx="2" fill="#d8d2ff" strokeWidth="1.6"/>
    <circle cx="47" cy="25" r="4" fill="#fff7c6" stroke="none"/>
    <path d="M28 39q6-6 12 0 8-8 15-4v11H28Z" fill="#fff7ff" stroke="none"/>
    <path d="M27 46v-9l3-6 4 4q3-1 6 1l4-3 1 13M40 46v-6l2-5 4 3h4l4-3 2 5v6Z" fill={ice} strokeWidth="1.6"/>
    <path d="M40 46v-6l2-5 4 3h4l4-3 2 5v6Z" fill={rose} strokeWidth="1.6"/>
    <path d="M33 41v.6m4-.6v.6m9 1v.6m4-.6v.6" strokeWidth="1.8"/>
    <path d="M33 53h13m4 0h1" stroke="#b595da"/>
    <Heart x={25} y={15} scale={1.18}/><Gleam x={11} y={49} size={4}/>
</Charm>;

// 彼方 · 月色里漂浮的星门
const StarGate=()=> <Charm>
    <path d="M15 54V29a21 21 0 0 1 42 0v25Z" fill={lilac}/>
    <path d="M21 52V29a15 15 0 0 1 30 0v23Z" fill="#8e83df"/>
    <path d="M24 39q12-7 24 0V30c-3 4-19-1-24 9Z" stroke="none" fill="#ada9fa"/>
    <path d="M36 18a9 9 0 1 0 9 12Q33 32 36 18Z" fill={honey} strokeWidth="1.5"/>
    <path d="M21 24q3-9 12-10" stroke="#fff" opacity=".85"/>
    <path d="M12 53q-8-1-6-7t8-4q5-9 12-3t5 10m30 4q7-4 2-9t-8-1q-2-7-8-5t-6 12" fill="#e0f7ff"/>
    <path d="M20 46h32v6H20zM16 52h40v6H16zM11 58h50l-2 4H13Z" fill="#fff6ff" strokeWidth="1.7"/>
    <path d="M41 49h8m-12 6h16m-22 5h26" stroke="#e6bcf7" strokeWidth="1.7"/>
    <Gleam x={11} y={22}/><Gleam x={59} y={15} size={4}/>
    <Sparkle x={43} y={22} s={3.5} c="white"/>
</Charm>;

// 存钱罐 · 投进一枚星币
const PiggyBank=()=> <Charm tilt={-4}>
    <path d="M55 39c12 0 10-12 5-9s1 8 6 4"/>
    <path d="M16 32q2-7 10-9 22-7 31 7 7 12-2 22l-1 6q-4 4-9 0l-1-3q-7 2-15 0l-1 4q-5 3-9-1l-1-6q-14-7-2-20Z" fill={rose}/>
    <path d="M24 51q25 4 34-13 0 11-9 14-12 5-25-1Z" stroke="none" fill="#e982ad"/>
    <path d="M18 29q-2-12 3-11l10 6" fill="#ffc7db"/>
    <path d="M35 25q6-1 10 1"/>
    <path d="M32 30q6-1 10 0" stroke="#ffe5f1" strokeWidth="3.3"/>
    <ellipse cx="15" cy="43" rx="10" ry="7.5" fill="#ffe2e8"/>
    <path d="M12 42v2m6-2v2m9-9v1" strokeWidth="2.8"/>
    <ellipse cx="32" cy="41" rx="4" ry="2.5" fill="#ed7095" stroke="none"/>
    <circle cx="39" cy="13" r="9" fill={honey}/>
    <Sparkle x={39} y={13} s={5.2} c="#fff9d8"/>
    <Gleam x={57} y={15} size={4}/>
</Charm>;

// 日程 · 活页台历与盖章
const Calendar=()=> <Charm tilt={-7}>
    <rect x="10" y="16" width="48" height="43" rx="7" fill={lilac}/>
    <rect x="10" y="13" width="48" height="42" rx="6" fill="#fffcf5"/>
    <path d="M10 26v-7q0-6 6-6h36q6 0 6 6v7Z" fill={rose}/>
    {[21,46].map(x=><rect key={x} x={x-2.6} y="8" width="5.2" height="11" rx="2.6" fill={honey} strokeWidth="1.8"/>)}
    <path d="M18 34h3m7 0h3m7 0h3m6 0h3M18 43h3m7 0h3" stroke={lilac} strokeWidth="4"/>
    <circle cx="50" cy="50" r="12" fill="#9de0d5"/>
    <path d="m44 50 4 4 8-9" stroke="#fff" strokeWidth="3.5"/>
    <Gleam x={61} y={12} size={4}/>
</Charm>;

// 设置 · 搪瓷齿轮与金色调节钮
const Gear=()=> <Charm tilt={-9}>
    <path d="M30 8h12l2 8 5 2 7-4 8 9-5 7 2 5 7 2v11l-8 2-2 5 4 6-8 8-7-4-5 2-2 8H28l-2-8-5-2-7 4-8-8 4-7-2-5-8-2V35l8-2 2-5-4-7 8-8 7 4 6-2Z" transform="translate(6 0) scale(.86)" fill={lilac} strokeWidth="2.55"/>
    <circle cx="36" cy="35" r="18.5" fill="#eae4ff"/>
    <circle cx="36" cy="35" r="12.7" fill={ice} strokeWidth="1.9"/>
    <path d="M27 33q1-6 8-7" stroke="#fff" strokeWidth="3"/>
    <path d="M30 38q2-9 7-5 5-3 8-2-2 11-15 7" fill="#72bfd7" stroke="none"/>
    <path d="M18 25l3-3m17-10h-5" stroke="white"/>
    <path d="m51 38 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill={honey} strokeWidth="1.8"/>
    <Gleam x={11} y={12} size={4}/>
</Charm>;

// 日记本（带爱心）· 见面
const Diary: React.FC = () => (
    <svg viewBox="0 0 64 64" className="w-full h-full">
        <defs><linearGradient id="mg-diary" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={A.pink1} /><stop offset="1" stopColor={A.pink2} /></linearGradient></defs>
        <rect x="16" y="12" width="32" height="40" rx="5" fill="url(#mg-diary)" stroke={A.pinkLine} strokeWidth="1.8" strokeLinejoin="round" />
        <rect x="16" y="12" width="7" height="40" rx="3" fill={A.pinkSh} opacity="0.6" />
        <path d="M34 24 c-2 -3 -7 -2 -7 2 c0 3 4 6 7 8 c3 -2 7 -5 7 -8 c0 -4 -5 -5 -7 -2 z" fill={A.gloss} stroke={A.pinkLine} strokeWidth="1.2" strokeLinejoin="round" />
        <rect x="43" y="20" width="4" height="16" rx="2" fill={A.periSh} stroke={A.periLine} strokeWidth="1" />
        <Sparkle x={50} y={48} s={4} c={A.pink1} />
    </svg>
);

// 文件夹 · 档案
const Folder: React.FC = () => (
    <svg viewBox="0 0 64 64" className="w-full h-full">
        <defs><linearGradient id="mg-folder" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={A.peri1} /><stop offset="1" stopColor={A.peri2} /></linearGradient></defs>
        <path d="M12 20 q0 -4 4 -4 l10 0 q2 0 3 2 l2 3 l17 0 q4 0 4 4 l0 4 l-44 0 z" fill={A.periSh} stroke={A.periLine} strokeWidth="1.6" strokeLinejoin="round" />
        <rect x="20" y="24" width="24" height="14" rx="2" fill={A.gloss} opacity="0.92" stroke={A.periLine} strokeWidth="1.2" />
        <path d="M10 30 q0 -3 4 -3 l36 0 q4 0 4 3 l-2 15 q-1 4 -5 4 l-30 0 q-4 0 -5 -4 z" fill="url(#mg-folder)" stroke={A.periLine} strokeWidth="1.8" strokeLinejoin="round" />
        <ellipse cx="20" cy="34" rx="5" ry="2" fill={A.gloss} opacity="0.4" />
        <Sparkle x={48} y={20} s={4} c={A.pink1} />
    </svg>
);

const MG_ART: Partial<Record<AppID, React.FC>> = {
    [AppID.Character]: Planet,
    [AppID.VRWorld]: StarGate,
    [AppID.MemoryPalace]: Brain,
    [AppID.Call]: Phone,
    [AppID.Room]: House,
    [AppID.CheckPhone]: Smartphone,
    [AppID.Date]: Rendezvous,
    [AppID.User]: Folder,
    [AppID.LifeRecord]: Diary,
    [AppID.Bank]: PiggyBank,
    [AppID.Schedule]: Calendar,
    [AppID.Settings]: Gear,
};

// 有插画就用插画，否则返回 null（调用方回退到 Phosphor 图标）
export const getMobileGameArt = (id: AppID): React.ReactNode => {
    const Comp = MG_ART[id];
    return Comp ? <Comp /> : null;
};
