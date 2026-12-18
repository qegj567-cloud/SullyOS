import React, { useId } from 'react';
import { BankMochiPetConfig } from '../../types';

export const MOCHI_BODY_COLORS: Array<{ id: string; label: string; fill: string; shade: string }> = [
    { id: 'cream', label: '糯米奶白', fill: '#FFF6EA', shade: '#EFE0CC' },
    { id: 'apricot', label: '烘烤杏橘', fill: '#F6C084', shade: '#E4A868' },
    { id: 'custard', label: '奶黄肥啾', fill: '#FDE396', shade: '#EECD72' },
    { id: 'sakura', label: '樱花草莓', fill: '#FAD6DF', shade: '#EBBBC8' },
    { id: 'taro', label: '香芋淡紫', fill: '#E8DCF8', shade: '#D2C0EC' },
    { id: 'mint', label: '薄荷青提', fill: '#DCF2E4', shade: '#BEE0CB' },
    { id: 'sesame', label: '大佬芝麻黑', fill: '#2B272C', shade: '#1B181C' },
];

export const MOCHI_PATTERNS: Array<{ id: BankMochiPetConfig['pattern']; label: string }> = [
    { id: 'solid', label: '纯色团子' },
    { id: 'calico', label: '三花双斑' },
    { id: 'shiba', label: '豆柴白脸' },
    { id: 'penguin', label: '企鹅灰披风' },
    { id: 'panda', label: '熊猫背带爪' },
    { id: 'sheep_wool', label: '绵羊蓬蓬卷' },
    { id: 'hedgehog_puff', label: '泡芙刺猬背' },
];

export const MOCHI_EARS: Array<{ id: BankMochiPetConfig['ears']; label: string }> = [
    { id: 'cat', label: '小尖猫耳' },
    { id: 'bunny', label: '并拢长兔耳' },
    { id: 'bear', label: '圆圆熊耳' },
    { id: 'sheep_horns', label: '螺旋绵羊角' },
    { id: 'chick_tuft', label: '三瓣小呆毛' },
    { id: 'unicorn_horn', label: '独角兽金角' },
    { id: 'dragon_antlers', label: '珊瑚小龙角' },
    { id: 'lop_ears', label: '软垂小狗耳' },
];

export const MOCHI_FACES: Array<{ id: BankMochiPetConfig['face']; label: string }> = [
    { id: 'bean', label: '呆萌豆豆眼' },
    { id: 'whiskers', label: '胡须小猫脸' },
    { id: 'beak', label: '小黄扁嘴' },
    { id: 'panda_eyes', label: '八字熊猫眼' },
    { id: 'pixel_shades', label: '大佬像素墨镜' },
    { id: 'violet_cat', label: '橡素的紫水晶眼' },
];

export const MOCHI_FANTASY_BACKS: Array<{ id: BankMochiPetConfig['fantasyBack']; label: string }> = [
    { id: 'none', label: '清爽无尾' },
    { id: 'shiba_tail', label: '肉桂卷尾' },
    { id: 'angel_wings', label: '小天使白翼' },
    { id: 'devil_wings', label: '小恶魔蝠翼' },
    { id: 'star_wand_tail', label: '流星仙女尾' },
];

export const MOCHI_STAFF_PROPS: Array<{ id: BankMochiPetConfig['staffProp']; label: string }> = [
    { id: 'none', label: '无店员装' },
    { id: 'chef_hat', label: '歪戴主厨帽' },
    { id: 'maid_headband', label: '女仆蕾丝箍' },
    { id: 'bowtie', label: '店长红领结' },
    { id: 'halo', label: '悬浮金光环' },
    { id: 'head_berry', label: '头顶红草莓' },
];

export const MOCHI_PRESET_TEMPLATES: Array<{ name: string; roleLabel: string; config: BankMochiPetConfig }> = [
    {
        name: '三花店长团',
        roleLabel: '看板三花猫',
        config: { bodyColor: 'cream', pattern: 'calico', ears: 'cat', face: 'whiskers', fantasyBack: 'none', staffProp: 'bowtie' },
    },
    {
        name: '糯米白团兔',
        roleLabel: '甜点试吃员',
        config: { bodyColor: 'cream', pattern: 'solid', ears: 'bunny', face: 'bean', fantasyBack: 'angel_wings', staffProp: 'maid_headband' },
    },
    {
        name: '圆滚小熊猫',
        roleLabel: '烘豆学徒',
        config: { bodyColor: 'cream', pattern: 'panda', ears: 'bear', face: 'panda_eyes', fantasyBack: 'none', staffProp: 'head_berry' },
    },
    {
        name: '豆眉小柴犬',
        roleLabel: '外带跑腿员',
        config: { bodyColor: 'apricot', pattern: 'shiba', ears: 'cat', face: 'bean', fantasyBack: 'shiba_tail', staffProp: 'chef_hat' },
    },
    {
        name: '灰羽小企鹅',
        roleLabel: '制冰担当',
        config: { bodyColor: 'cream', pattern: 'penguin', ears: 'chick_tuft', face: 'beak', fantasyBack: 'none', staffProp: 'bowtie' },
    },
    {
        name: '呆毛小肥啾',
        roleLabel: '早班报晓员',
        config: { bodyColor: 'custard', pattern: 'solid', ears: 'chick_tuft', face: 'beak', fantasyBack: 'angel_wings', staffProp: 'halo' },
    },
    {
        name: '卷角云朵羊',
        roleLabel: '打奶泡大师',
        config: { bodyColor: 'cream', pattern: 'sheep_wool', ears: 'sheep_horns', face: 'bean', fantasyBack: 'star_wand_tail', staffProp: 'none' },
    },
    {
        name: '泡芙小刺猬',
        roleLabel: '可可筛粉师',
        config: { bodyColor: 'cream', pattern: 'hedgehog_puff', ears: 'bear', face: 'bean', fantasyBack: 'none', staffProp: 'chef_hat' },
    },
    {
        name: '墨镜夜行喵',
        roleLabel: '镇店隐藏大佬',
        config: { bodyColor: 'sesame', pattern: 'solid', ears: 'cat', face: 'pixel_shades', fantasyBack: 'devil_wings', staffProp: 'halo' },
    },
];

export function rollRandomFantasyMochi(): BankMochiPetConfig {
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    return {
        bodyColor: pick(MOCHI_BODY_COLORS).id,
        pattern: pick(MOCHI_PATTERNS).id,
        ears: pick(MOCHI_EARS).id,
        face: pick(MOCHI_FACES).id,
        fantasyBack: pick(MOCHI_FANTASY_BACKS).id,
        staffProp: pick(MOCHI_STAFF_PROPS).id,
    };
}

interface BankMochiPetSvgProps {
    config: BankMochiPetConfig;
    className?: string;
}

/**
 * 极简无描边扁平 SVG 幻想糯米团子店员渲染器：
 * 统一趴趴团子身体 + 可自由混搭的耳朵/羊角/龙角/翅膀/店员配饰。
 */
export const BankMochiPetSvg: React.FC<BankMochiPetSvgProps> = ({ config, className = 'w-24 h-20' }) => {
    const uid = useId().replace(/:/g, '');
    const colorEntry = MOCHI_BODY_COLORS.find(c => c.id === config.bodyColor) || MOCHI_BODY_COLORS[0];
    const fill = colorEntry.fill;
    const shade = colorEntry.shade;
    const isDarkBody = config.bodyColor === 'sesame';
    const eyeFill = isDarkBody ? '#FFF7EB' : '#6D4F40';

    // Core 3/4 left-facing chubby mochi bun path
    const bodyPath =
        'M 42 134 C 38 84, 72 58, 124 58 C 178 58, 206 86, 204 134 C 202 164, 174 176, 122 176 C 68 176, 44 162, 42 134 Z';

    return (
        <svg viewBox="0 0 240 200" className={className} xmlns="http://www.w3.org/2000/svg">
            <defs>
                <clipPath id={`mochiClip_${uid}`}>
                    <path d={bodyPath} />
                </clipPath>
            </defs>

            {/* Ground Soft Contact Shadow */}
            <ellipse cx="122" cy="178" rx="76" ry="13" fill="#5A4236" opacity="0.12" />

            {/* 1. FANTASY BACK WINGS / TAILS (Behind Body) */}
            {config.fantasyBack === 'shiba_tail' && (
                <g>
                    <circle cx="190" cy="86" r="24" fill="#F2B474" />
                    <circle cx="196" cy="92" r="15" fill="#FFF6EA" />
                </g>
            )}
            {config.fantasyBack === 'angel_wings' && (
                <g fill="#FFFDF9">
                    <path d="M 52 104 C 18 82, 10 112, 34 126 C 18 134, 28 148, 50 138 Z" />
                    <path d="M 192 104 C 226 82, 234 112, 210 126 C 226 134, 216 148, 194 138 Z" />
                </g>
            )}
            {config.fantasyBack === 'devil_wings' && (
                <g fill="#6E5475">
                    <path d="M 50 106 L 14 82 L 24 116 L 16 132 L 48 128 Z" />
                    <path d="M 194 106 L 230 82 L 220 116 L 228 132 L 196 128 Z" />
                </g>
            )}
            {config.fantasyBack === 'star_wand_tail' && (
                <g>
                    <path d="M 196 138 Q 222 124 222 98" fill="none" stroke="#E5B869" strokeWidth="5" strokeLinecap="round" />
                    <polygon points="222,82 226,92 237,93 229,100 231,110 222,104 213,110 215,100 207,93 218,92" fill="#FCE07D" />
                </g>
            )}

            {/* 2. BACK FLUFF SILHOUETTES (Sheep Wool / Hedgehog Choux Quills) */}
            {config.pattern === 'sheep_wool' && (
                <g fill="#FAF2E4">
                    {[
                        [62, 82, 26], [94, 64, 28], [132, 62, 30], [168, 72, 28],
                        [194, 98, 28], [198, 134, 26], [180, 158, 24], [52, 114, 24]
                    ].map(([cx, cy, r], idx) => (
                        <circle key={idx} cx={cx} cy={cy} r={r} />
                    ))}
                </g>
            )}
            {config.pattern === 'hedgehog_puff' && (
                <g fill="#9A7258">
                    {[
                        [68, 76, 26], [102, 60, 30], [140, 58, 32], [176, 70, 30],
                        [200, 98, 28], [202, 132, 26], [186, 156, 22], [50, 104, 22]
                    ].map(([cx, cy, r], idx) => (
                        <circle key={idx} cx={cx} cy={cy} r={r} />
                    ))}
                </g>
            )}

            {/* 3. BACK EARS (Bunny / Bear) */}
            {config.ears === 'bunny' && (
                <g>
                    <ellipse cx="96" cy="48" rx="18" ry="36" transform="rotate(8 96 48)" fill={fill} />
                    <ellipse cx="96" cy="50" rx="9" ry="22" transform="rotate(8 96 50)" fill="#F7C2BA" />
                    <ellipse cx="136" cy="50" rx="18" ry="36" transform="rotate(16 136 50)" fill={fill} />
                    <ellipse cx="136" cy="52" rx="9" ry="22" transform="rotate(16 136 52)" fill="#F7C2BA" />
                </g>
            )}
            {config.ears === 'bear' && (
                <g fill={config.pattern === 'panda' ? '#735A4E' : config.pattern === 'hedgehog_puff' ? '#FDEBD8' : fill}>
                    <circle cx="72" cy="68" r="20" />
                    <circle cx="158" cy="70" r="20" />
                </g>
            )}

            {/* 4. UNIVERSAL CHUBBY MOCHI BODY */}
            <path
                d={bodyPath}
                fill={
                    config.pattern === 'hedgehog_puff' || config.pattern === 'sheep_wool'
                        ? '#FDEEDA'
                        : fill
                }
            />

            {/* Clipped Minimalist Coat Markings */}
            <g clipPath={`url(#mochiClip_${uid})`}>
                {config.pattern === 'calico' && (
                    <>
                        <ellipse cx="64" cy="76" rx="44" ry="34" fill="#F4B678" />
                        <ellipse cx="158" cy="82" rx="38" ry="32" fill="#856858" />
                        <ellipse cx="196" cy="126" rx="34" ry="42" fill="#F4B678" />
                        <ellipse cx="204" cy="154" rx="26" ry="24" fill="#856858" />
                    </>
                )}
                {config.pattern === 'shiba' && (
                    <>
                        {/* Cream Urajiro Lower Cheeks & Belly */}
                        <path d="M 36 126 C 58 106, 86 124, 96 118 C 110 124, 144 108, 162 134 L 164 184 L 36 184 Z" fill="#FFF7EB" />
                        <ellipse cx="80" cy="108" rx="8" ry="5" fill="#FFF7EB" />
                        <ellipse cx="122" cy="112" rx="8" ry="5" fill="#FFF7EB" />
                    </>
                )}
                {config.pattern === 'penguin' && (
                    <path
                        d="M 34 50 L 214 50 L 214 172 C 184 176, 166 158, 160 128 C 154 98, 128 96, 104 114 C 86 96, 56 102, 50 136 L 34 146 Z"
                        fill="#7A6E75"
                    />
                )}
                {config.pattern === 'panda' && (
                    <ellipse cx="192" cy="144" rx="42" ry="44" fill="#735A4E" />
                )}
                {/* Soft Bottom Belly Rim Shade */}
                <path d="M 44 152 Q 122 178 202 146 L 206 182 L 40 182 Z" fill={shade} opacity="0.55" />
            </g>

            {/* 5. FRONT OVERLAPPING EARS / HORNS / TUFTS */}
            {config.ears === 'cat' && (
                <g>
                    <path
                        d="M 56 88 L 68 42 Q 74 34 84 42 L 104 72 Z"
                        fill={config.pattern === 'calico' ? '#F4B678' : fill}
                    />
                    <path d="M 66 78 L 74 52 L 90 70 Z" fill="#F5B8B4" />
                    <path
                        d="M 126 74 L 152 44 Q 162 36 168 46 L 176 92 Z"
                        fill={config.pattern === 'calico' ? '#856858' : fill}
                    />
                    <path d="M 140 74 L 156 54 L 164 80 Z" fill="#F5B8B4" />
                </g>
            )}
            {config.ears === 'chick_tuft' && (
                <path
                    d="M 104 62 C 98 40, 114 38, 116 52 C 122 34, 140 40, 132 62 Z"
                    fill={config.bodyColor === 'sesame' ? '#4A444C' : '#F8CF6A'}
                />
            )}
            {config.ears === 'sheep_horns' && (
                <g>
                    <path
                        d="M 68 88 C 40 74, 34 108, 56 116 C 72 120, 74 98, 60 98"
                        fill="#E8C298"
                        stroke="#C99E70"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                    />
                    <path
                        d="M 148 92 C 178 78, 186 112, 162 122 C 146 126, 144 104, 158 104"
                        fill="#E8C298"
                        stroke="#C99E70"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                    />
                </g>
            )}
            {config.ears === 'unicorn_horn' && (
                <g>
                    <polygon points="96,68 110,22 122,68" fill="#FCE082" />
                    <line x1="101" y1="54" x2="118" y2="50" stroke="#E5B44D" strokeWidth="2.5" />
                    <line x1="105" y1="40" x2="115" y2="37" stroke="#E5B44D" strokeWidth="2.5" />
                </g>
            )}
            {config.ears === 'dragon_antlers' && (
                <g fill="none" stroke="#F08A84" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M 80 66 L 66 34 M 72 48 L 54 44" />
                    <path d="M 146 68 L 162 36 M 154 50 L 172 46" />
                </g>
            )}
            {config.ears === 'lop_ears' && (
                <g fill={shade}>
                    <ellipse cx="48" cy="112" rx="15" ry="34" transform="rotate(18 48 112)" />
                    <ellipse cx="174" cy="118" rx="16" ry="34" transform="rotate(-16 174 118)" />
                </g>
            )}

            {/* 6. ULTRA-MINIMALIST FACES */}
            {config.face === 'panda_eyes' ? (
                <g>
                    <ellipse cx="74" cy="122" rx="16" ry="12" transform="rotate(-24 74 122)" fill="#735A4E" />
                    <ellipse cx="126" cy="126" rx="16" ry="12" transform="rotate(24 126 126)" fill="#735A4E" />
                    <circle cx="76" cy="121" r="4" fill="#FFFDF9" />
                    <circle cx="124" cy="125" r="4" fill="#FFFDF9" />
                    <ellipse cx="100" cy="128" rx="5" ry="3.5" fill="#5C4438" />
                </g>
            ) : config.face === 'violet_cat' ? (
                <g>
                    <g fill="#bd92ed">
                        <circle cx="74" cy="123" r="10" />
                        <circle cx="122" cy="126" r="10" />
                    </g>
                    <path d="M92 134 q5 6 10 0 M92 137 q-4 5 -8 1 M98 137 q4 5 8 1" fill="none" stroke="#dab2c8" strokeWidth="2.6" strokeLinecap="round" />
                    <path d="M57 132 l-15 -3 m15 9 l-13 3 M139 136 l16 -2 m-16 7 l14 4" fill="none" stroke="#afa2b8" strokeWidth="2.3" strokeLinecap="round" />
                </g>
            ) : config.face === 'pixel_shades' ? (
                <g>
                    {/* Iconic Sully Pixel Sunglasses + Pink Nose + Dot Whiskers */}
                    <rect x="58" y="110" width="42" height="10" fill="#CFCFCF" />
                    <rect x="62" y="120" width="34" height="8" fill="#CFCFCF" />
                    <rect x="64" y="114" width="30" height="10" fill="#181619" />
                    <rect x="98" y="113" width="12" height="5" fill="#CFCFCF" />
                    <rect x="108" y="110" width="42" height="10" fill="#CFCFCF" />
                    <rect x="112" y="120" width="34" height="8" fill="#CFCFCF" />
                    <rect x="114" y="114" width="30" height="10" fill="#181619" />
                    <ellipse cx="103" cy="131" rx="5" ry="3.8" fill="#BA9696" />
                </g>
            ) : (
                <g>
                    {/* Classic Bean Eyes & Rosy Cheeks */}
                    <ellipse cx="74" cy="124" rx="5.5" ry="6.5" fill={eyeFill} />
                    <ellipse cx="122" cy="128" rx="5.5" ry="6.5" fill={eyeFill} />
                    <ellipse cx="58" cy="132" rx="8.5" ry="5.5" fill="#F8C2B8" opacity="0.85" />
                    <ellipse cx="138" cy="136" rx="8.5" ry="5.5" fill="#F8C2B8" opacity="0.85" />

                    {config.face === 'beak' ? (
                        <ellipse cx="98" cy="128" rx="9" ry="5.5" fill="#F7BC52" />
                    ) : (
                        <ellipse cx="98" cy="128" rx="4" ry="3" fill={isDarkBody ? '#E5A8A4' : '#8C6858'} />
                    )}

                    {config.face === 'whiskers' && (
                        <g stroke={isDarkBody ? '#D8D0C8' : '#856758'} strokeWidth="2.8" strokeLinecap="round">
                            <line x1="40" y1="124" x2="50" y2="126" />
                            <line x1="41" y1="134" x2="51" y2="133" />
                            <line x1="146" y1="129" x2="156" y2="127" />
                            <line x1="145" y1="138" x2="155" y2="139" />
                        </g>
                    )}
                </g>
            )}

            {/* 7. TUCKED LITTLE MOCHI FRONT PAWS */}
            <g fill={config.pattern === 'panda' ? '#735A4E' : config.pattern === 'hedgehog_puff' || config.pattern === 'sheep_wool' ? '#FDEEDA' : fill}>
                <ellipse cx="72" cy="168" rx="16" ry="10" />
                <ellipse cx="122" cy="170" rx="17" ry="10.5" />
            </g>

            {/* 8. CAFÉ STAFF HEADWEAR / BOWTIE PROPS */}
            {config.staffProp === 'bowtie' && (
                <g transform="translate(98, 156)">
                    <polygon points="-16,-8 0,-2 -16,8" fill="#D94E5A" />
                    <polygon points="16,-8 0,-2 16,8" fill="#D94E5A" />
                    <circle cx="0" cy="-1" r="4.5" fill="#B53844" />
                </g>
            )}
            {config.staffProp === 'chef_hat' && (
                <g transform="translate(114, 54) rotate(8)">
                    <circle cx="-14" cy="-12" r="13" fill="#FFFDF9" />
                    <circle cx="0" cy="-18" r="15" fill="#FFFDF9" />
                    <circle cx="14" cy="-12" r="13" fill="#FFFDF9" />
                    <rect x="-18" y="-6" width="36" height="12" rx="3" fill="#F2E8DC" />
                </g>
            )}
            {config.staffProp === 'maid_headband' && (
                <g transform="translate(114, 58)">
                    <path d="M -34 6 Q 0 -14 34 6 Q 0 -2 -34 6 Z" fill="#FFFDF9" />
                    <polygon points="-10,-4 0,-1 -10,5" fill="#E57B94" />
                    <polygon points="10,-4 0,-1 10,5" fill="#E57B94" />
                </g>
            )}
            {config.staffProp === 'halo' && (
                <ellipse cx="114" cy="30" rx="28" ry="7" fill="none" stroke="#FAD665" strokeWidth="4.5" />
            )}
            {config.staffProp === 'head_berry' && (
                <g transform="translate(114, 48)">
                    <ellipse cx="0" cy="0" rx="12" ry="13" fill="#F25A52" />
                    <ellipse cx="0" cy="-12" rx="9" ry="4" fill="#76B048" />
                </g>
            )}
        </svg>
    );
};

export default BankMochiPetSvg;
