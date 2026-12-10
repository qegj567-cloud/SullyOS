import { pixelCat } from '../../utils/bank/bankMigration';
import React from 'react';
import type { BankPosterThemeId, BankMochiPetConfig, ShopStaff } from '../../types';
import BankMochiPetSvg, { MOCHI_PRESET_TEMPLATES } from './BankMochiPetSvg';
import { isBlobRef, useBlobRefUrl } from '../../utils/blobRef';
import './cafePoster.css';

export const DEFAULT_POSTER_THEME: BankPosterThemeId = 'cloud';

export const themes: {
    id: BankPosterThemeId;
    name: string;
    title: string;
    subtitle: string;
    cost: number;
    colors: string[];
}[] = [
    {
        id: 'cloud',
        name: '云朵甜盒',
        title: 'Petit Patisse',
        subtitle: '奶油粉雾 · 默认店装',
        cost: 0,
        colors: ['#FCE7EF', '#FFFDFB', '#FFF3F7', '#593F46', '#EE6387', '#BFE8DF', '#7A4254'],
    },
    {
        id: 'zakka',
        name: '少女吊牌',
        title: 'Quiet Sip Time',
        subtitle: '樱桃波点 · 甜系手账',
        cost: 260,
        colors: ['#FAD4E0', '#FFF9FB', '#FCE8EF', '#61404B', '#D14D72', '#FAD8E4', '#964C62'],
    },
    {
        id: 'craft',
        name: '宣纸可可',
        title: 'PATISSERIE',
        subtitle: '烘焙牛皮 · 暖棕拿铁',
        cost: 0,
        colors: ['#E6DACD', '#FBF7F2', '#F0E6DA', '#3B2418', '#B83B2E', '#EBD3B0', '#6E3B1E'],
    },
    {
        id: 'felt',
        name: '深蓝毛毡',
        title: 'tea time',
        subtitle: '午后静谧 · 复古画报',
        cost: 0,
        colors: ['#263F5C', '#FAF3E6', '#EFE5D4', '#362C28', '#C94A5E', '#A8DDD5', '#EAD7B7'],
    },
    {
        id: 'band',
        name: '夜场票根',
        title: 'NIGHT SETLIST',
        subtitle: '霓虹树莓 · 深夜特调',
        cost: 360,
        colors: ['#1A1721', '#272231', '#332C40', '#F3ECF7', '#FF4D8D', '#4A3963', '#FF75A8'],
    },
];
export function posterStyle(id?: BankPosterThemeId) {
    const colors = (themes.find((t) => t.id === (id || DEFAULT_POSTER_THEME)) || themes[0]).colors;
    return Object.fromEntries(
        ['--board', '--paper', '--inset', '--ink', '--accent', '--seal', '--title'].map((k, i) => [
            k,
            colors[i],
        ]),
    ) as React.CSSProperties;
}
export function staffOwnerLabel(staff: ShopStaff, characters: readonly { id: string; name: string }[] = []) {
    if (staff.inHouseCat) return '莎莉的团子';
    if (staff.ownerCharId) return (characters.find(c => c.id === staff.ownerCharId)?.name || '角色') + '的团子';
    return staff.belongsToPlayer ? '我的团子' : '店铺团子';
}

function StaffPhoto({ avatar, config }: { avatar: string; config: BankMochiPetConfig }) {
    const src = useBlobRefUrl(avatar);
    const [failed, setFailed] = React.useState(false);
    if (!src || failed) return <BankMochiPetSvg config={config} className="cafe-portrait" />;
    return <img src={src} alt="" className="cafe-portrait" onError={() => setFailed(true)} />;
}

export function StaffPortrait({ staff, fallback }: { staff?: ShopStaff; fallback?: BankMochiPetConfig }) {
    const config = staff?.inHouseCat ? pixelCat : staff?.mochiConfig || fallback || MOCHI_PRESET_TEMPLATES[0].config;
    if (staff && !staff.inHouseCat && !staff.recruitRarity && !staff.showMochi &&
        (/^(https?:|data:|blob:)/i.test(staff.avatar) || isBlobRef(staff.avatar))) {
        return <StaffPhoto key={staff.avatar} avatar={staff.avatar} config={config} />;
    }
    return <BankMochiPetSvg config={config} className="cafe-portrait" />;
}

export function RefinedRosetteSeal({ label = '特批' }: { label?: string }) {
    return (
        <svg className="cafe-rosette" viewBox="-31 -31 62 78" role="img" aria-label={label + '花章'}>
            <path d="M-12 16l-10 27 10-6 7 8 3-27 M12 16l10 27-10-6-7 8-3-27" fill="var(--accent)" />
            <path d="M-9 20l-6 16M9 20l6 16" stroke="#FCE2A6" />
            {Array.from({ length: 20 }, (_, i) => {
                const a = (i * Math.PI) / 10;
                return (
                    <g key={i}>
                        <circle cx={24 * Math.cos(a)} cy={24 * Math.sin(a)} r="5.2" fill="#fffdf8" />
                        <circle
                            cx={25.2 * Math.cos(a)}
                            cy={25.2 * Math.sin(a)}
                            r="1.1"
                            fill="var(--accent)"
                            opacity=".35"
                        />
                    </g>
                );
            })}
            {Array.from({ length: 16 }, (_, i) => (
                <circle
                    key={i}
                    cx={20.5 * Math.cos((i * Math.PI) / 8)}
                    cy={20.5 * Math.sin((i * Math.PI) / 8)}
                    r="4.8"
                    fill="var(--seal)"
                />
            ))}
            <circle r="20" fill="var(--seal)" />
            <circle r="17.5" fill="#fffdf9" />
            <circle r="15.2" fill="none" stroke="#e2b66d" />
            <circle r="13.2" fill="none" stroke="#a45b55" strokeDasharray="2 1.6" />
            <g textAnchor="middle" fontSize="7.4" fontFamily="serif" fontWeight="bold" fill="#81483a">
                <text y="-1">主厨</text>
                <text y="8">{label}</text>
            </g>
        </svg>
    );
}
export function ThermalReceiptToast({
    message,
    note,
    bonus,
    onClose,
}: {
    message: string;
    note: string;
    bonus: number;
    onClose: () => void;
}) {
    return (
        <aside className="cafe-receipt" role="status">
            <div className="cafe-row">
                <strong>小店收银回执</strong>
                <button onClick={onClose} aria-label="收起小票">
                    ×
                </button>
            </div>
            <p>{note}</p>
            <p>{message}</p>
            <small>{bonus ? '勤勉奖 +' + bonus + ' 甜点币' : '今日小票已收好'}</small>
        </aside>
    );
}
