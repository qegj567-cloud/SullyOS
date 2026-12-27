import SettingsSelect from '../settings/SettingsSelect';
import { CafePetDesigner } from './CafePetDesigner';
import React, { useState } from 'react';
import type { BankFullState, CharacterProfile, DollhouseState, ShopStaff } from '../../types';
import { getLocalDateKey } from '../../utils/localDate';
import { parseLedgerAmount } from '../../utils/bankLedger';
import { relationKey, relationName } from '../../utils/bank/cafeWeatherAndZine';
import { DEFAULT_POSTER_THEME, RefinedRosetteSeal, StaffPortrait, staffOwnerLabel, posterStyle, themes } from './CafePosterTheme';
import { BankMochiPetSvg, MOCHI_PRESET_TEMPLATES } from './BankMochiPetSvg';
import { candidates, drawCandidate } from '../../utils/bank/cafeRecruitment';
import TokenImg from '../os/TokenImg';

interface Props {
    room: boolean;
    onRoom: (open: boolean) => void;
    state: BankFullState;
    characters: CharacterProfile[];
    dollhouse: DollhouseState;
    onUpdate: (fn: (prev: BankFullState) => BankFullState) => Promise<BankFullState>;
    onDeposit: (id: string, amount: number) => Promise<void>;
    onFeed: (id: string) => Promise<void>;
    onHire: (staff: ShopStaff) => Promise<void>;
    onFire: (id: string) => Promise<void>;
    onRehire: (id: string) => Promise<void>;
    onDeleteStaff: (id: string) => Promise<void>;
    onEdit: (staff: ShopStaff) => void;
    onAddGoal: () => void;
    onDeleteGoal: (id: string) => Promise<void>;
    onLayout: () => void;
    onEvent: (event: string) => void;
    onToast: (message: string) => void;
}
export function hirePrice(state: BankFullState) {
    const count = state.shop.staff.length;
    const capacity = state.shop.patisserieStudio?.staffSlots ?? Math.max(1, count);
    return count < capacity ? 0 : ([0, 180, 260, 340, 420][count] ?? Infinity);
}
export default function BankGameMenu({
    state, room, onRoom,
    characters,
    dollhouse,
    onUpdate,
    onDeposit,
    onFeed,
    onHire,
    onFire,
    onRehire,
    onDeleteStaff,
    onEdit,
    onAddGoal,
    onDeleteGoal,
    onLayout,
    onEvent,
    onToast,
}: Props) {
    const shop = state.shop,
        studio = shop.patisserieStudio!;
    const [shopName, setShopName] = useState(shop.shopName);
    const [budget, setBudget] = useState(String(state.config.dailyBudget));
    const [petName, setPetName] = useState('');
    const [owner, setOwner] = useState('');
    const [pet, setPet] = useState(MOCHI_PRESET_TEMPLATES[0].config);
    const [roomTab, setRoomTab] = useState<'staff' | 'recruit' | 'create'>('staff');
    const [revealing, setRevealing] = useState(false);
    const [applicantOwner, setApplicantOwner] = useState('');
    const [amounts, setAmounts] = useState<Record<string, string>>({});
    const [archive, setArchive] = useState(false);
    const stickers = (dollhouse.rooms || []).flatMap((r) =>
        (r.stickers || [])
            .filter(
                (s) =>
                    /^(https?:|data:|blob)/i.test(s.url) &&
                    !s.url.startsWith('https://cdnjs.cloudflare.com/ajax/libs/twemoji/'),
            )
            .map((s) => ({ ...s, room: r.name })),
    );
    const owned = studio.unlockedThemes || [];
    const application = studio.recruitment?.date === studio.openingDate ? studio.recruitment : undefined;
    const candidate = candidates.find((c) => c.id === application?.candidateId);
    const duty = shop.staff.find(s => s.id === studio.dutyStaffId) || shop.staff[0];
    if (room) return (
        <main className="cafe-scroll cafe-form"><div className="cafe-content">                <section className="cafe-sheet cafe-flow">
                    <button className="cafe-room-back" onClick={() => onRoom(false)}>‹ 返回店务</button>
                    <h2>团子休息室</h2>
                    <div className="cafe-news-tabs">{([['staff','在职团子'],['recruit','每日抽卡招募'],['create','捏新团子入职']] as const).map(([key,label]) =>
                        <button key={key} aria-pressed={roomTab === key} onClick={() => setRoomTab(key)}>{label}</button>)}</div>
                    {roomTab === 'staff' && <>
                    <div className="cafe-picker-field">
                        今日当班
                        <SettingsSelect label="今日当班" value={duty?.id || ''}
                                options={shop.staff.map(s => ({value: s.id, label: s.name, description: staffOwnerLabel(s, characters)}))} onChange={id => void onUpdate(p => ({...p, shop: {...p.shop, patisserieStudio: {...p.shop.patisserieStudio!, dutyStaffId: id}}}))} />
                    </div>
                    <div className="cafe-roster-grid">{shop.staff.map((s) => (
                        <div className="cafe-staff" key={s.id}>
                            <StaffPortrait staff={s} />
                            <div>
                                <div className="cafe-row" style={{ justifyContent: 'center', gap: 5 }}>
                                    <b>{s.name}</b>
                                    {s.recruitRarity && (
                                        <span className="cafe-genre-pill">{s.recruitRarity}</span>
                                    )}
                                    {s.inHouseCat && (
                                        <span className="cafe-genre-pill">镇店喵</span>
                                    )}
                                </div>
                                <p>
                                    {staffOwnerLabel(s, characters)} ·{' '}
                                    精力 {Math.max(0, s.maxFatigue - s.fatigue)}/{s.maxFatigue}
                                </p>
                                <div className="cafe-row">
                                    <button onClick={() => onEdit(s)}>编辑档案</button>
                                    <button
                                        disabled={shop.actionPoints < 20}
                                        onClick={() => void onFeed(s.id)}
                                    >
                                        投喂 · 20 币
                                    </button>
                                    <button onClick={() => void onFire(s.id)}>解雇</button>
                                </div>
                            </div>
                        </div>
                    ))}
                    </div>
                    {shop.staff.flatMap((a, i) =>
                        shop.staff.slice(i + 1).map((b) => (
                            <small key={relationKey(a.id, b.id)}>
                                {a.name} × {b.name} ·{' '}
                                {relationName(studio.petRelations?.[relationKey(a.id, b.id)] || 0)}
                            </small>
                        )),
                    )}
                    </>}
                    {roomTab === 'recruit' && (
                        <section className="cafe-flow">
                            <div className="cafe-row">
                                <h3>甜品屋公开招募</h3>
                                <span className="cafe-genre-pill">共 {candidates.length} 只限定团子</span>
                            </div>
                            <small>
                                每天免费拆封一封应聘履历（SR 70% · SSR 25% · UR 5%）。确定录用才按排班位收取甜点币。
                            </small>
                            {!candidate ? (
                                <button
                                    type="button"
                                    className="cafe-envelope"
                                    onClick={() => {
                                        setRevealing(true);
                                        void onUpdate((p) => {
                                            const s = p.shop.patisserieStudio!;
                                            if (s.recruitment?.date === s.openingDate) return p;
                                            return {
                                                ...p,
                                                shop: {
                                                    ...p.shop,
                                                    patisserieStudio: {
                                                        ...s,
                                                        recruitment: {
                                                            date: s.openingDate!,
                                                            candidateId: drawCandidate().id,
                                                            signed: false,
                                                        },
                                                    },
                                                },
                                            };
                                        });
                                    }}
                                >
                                    <svg
                                        className="cafe-envelope-art"
                                        viewBox="0 0 120 92"
                                        aria-hidden="true"
                                    >
                                        <rect
                                            x="10"
                                            y="16"
                                            width="100"
                                            height="66"
                                            rx="12"
                                            fill="#FFFDFB"
                                            stroke="#EE8DA8"
                                            strokeWidth="2.5"
                                        />
                                        <path
                                            d="M12 22 L60 56 L108 22"
                                            fill="#FFE9F1"
                                            stroke="#EE8DA8"
                                            strokeWidth="2.5"
                                            strokeLinejoin="round"
                                        />
                                        <path
                                            d="M14 78 L46 50 M106 78 L74 50"
                                            stroke="#F5B8CA"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                        />
                                        <circle cx="60" cy="52" r="13" fill="#EE6387" />
                                        <circle
                                            cx="60"
                                            cy="52"
                                            r="10"
                                            fill="none"
                                            stroke="#FFD8E4"
                                            strokeDasharray="2 2"
                                        />
                                        <text
                                            x="60"
                                            y="56"
                                            textAnchor="middle"
                                            fontSize="12"
                                            fontWeight="bold"
                                            fill="#FFFDFB"
                                        >
                                            ✦
                                        </text>
                                    </svg>
                                    <strong>拆开今日应聘信</strong>
                                    <small>点击火漆印章揭晓今日来访的限定团子</small>
                                </button>
                            ) : (
                                <>
                                    <div
                                        className={'cafe-application' + (revealing ? ' is-revealing' : '')}
                                        data-rarity={candidate.rarity}
                                        onAnimationEnd={(e) => {
                                            if (e.animationName === 'cafe-flip') setRevealing(false);
                                        }}
                                    >
                                        <span className="cafe-seal-star" aria-hidden="true">
                                            ✦
                                        </span>
                                        <button
                                            type="button"
                                            className="cafe-gacha-replay"
                                            aria-label="重播抽卡翻牌"
                                            onClick={() => {
                                                setRevealing(false);
                                                requestAnimationFrame(() => setRevealing(true));
                                            }}
                                        >
                                            重看翻牌
                                        </button>
                                        <span className="cafe-gacha-ribbon">
                                            {candidate.rarity} · {candidate.title}
                                        </span>
                                        <div className="cafe-gacha-halo">
                                            <BankMochiPetSvg
                                                config={candidate.config}
                                                className="cafe-portrait"
                                            />
                                        </div>
                                        <div>
                                            <b>{candidate.name}</b>
                                            <p>「{candidate.bio}」</p>
                                            <small style={{ opacity: 0.72 }}>
                                                限定招募造型固定 · 签约后可改名与分配归属
                                            </small>
                                        </div>
                                    </div>
                                    {!application?.signed && (
                                        <div className="cafe-picker-field">
                                            签给谁
                                            <SettingsSelect label="签给谁" value={applicantOwner}
                                options={[{value: '', label: '咖啡店公用班底'}, {value: '@player', label: '我自己'}, ...characters.map(c => ({value: c.id, label: c.name}))]} onChange={setApplicantOwner} />
                                        </div>
                                    )}
                                    {!application?.signed && (
                                        <small>签给角色的团子参演时，会把游戏手记送到该角色私聊。</small>
                                    )}
                                    <button
                                        disabled={application?.signed || shop.actionPoints < hirePrice(state)}
                                        onClick={() =>
                                            void onHire({
                                                id: 'application-' + application!.date,
                                                name: candidate.name,
                                                role: 'waiter',
                                                avatar: '',
                                                fatigue: 0,
                                                maxFatigue: 100,
                                                hireDate: Date.now(),
                                                recruitRarity: candidate.rarity,
                                                personality: candidate.bio,
                                                mochiConfig: candidate.config,
                                                showMochi: true,
                                                belongsToPlayer: applicantOwner === '@player',
                                                ownerCharId:
                                                    applicantOwner && applicantOwner !== '@player'
                                                        ? applicantOwner
                                                        : undefined,
                                                isPet: !!applicantOwner,
                                            })
                                        }
                                    >
                                        {application?.signed
                                            ? '今日已签约入职'
                                            : Number.isFinite(hirePrice(state))
                                              ? hirePrice(state) > 0
                                                  ? `签约入职 · ${hirePrice(state)} 币`
                                                  : '免费签约入职'
                                              : '排班岗位已满'}
                                    </button>
                                </>
                            )}
                        </section>
                    )}
                    {roomTab === 'create' && (!Number.isFinite(hirePrice(state)) ? <p>岗位已满，请先前往「在职团子」页调整排班。</p> : (
                        <div>
                            <strong>签入排班表 · {hirePrice(state)} 币</strong>
                            <div className="cafe-flow">
                                <label>
                                    店员名字
                                    <input
                                        maxLength={24}
                                        value={petName}
                                        onChange={(e) => setPetName(e.target.value)}
                                    />
                                </label>
                                <CafePetDesigner value={pet} onChange={setPet} />
                                <div className="cafe-picker-field">
                                    所属角色
                                    <SettingsSelect label="所属角色" value={owner}
                                options={[{value: '', label: '小店员工'}, {value: '@player', label: '我的店员'}, ...characters.map(c => ({value: c.id, label: c.name}))]} onChange={setOwner} />
                                </div>
                                <button
                                    disabled={!petName.trim() || shop.actionPoints < hirePrice(state)}
                                    onClick={async () => {
                                        await onHire({
                                            id: crypto.randomUUID(),
                                            name: petName.trim(),
                                            avatar: '',
                                            role: 'waiter',
                                            maxFatigue: 100,
                                            fatigue: 0,
                                            hireDate: Date.now(),
                                            ownerCharId: owner && owner !== '@player' ? owner : undefined,
                                            belongsToPlayer: owner === '@player',
                                            isPet: !!owner,
                                            showMochi: true,
                                            mochiConfig: {...pet},
                                        });
                                        setPetName('');
                                    }}
                                >
                                    签入排班表
                                </button>
                            </div>
                        </div>
                    ))}
                    {roomTab === 'staff' && !!state.firedStaff?.length && (
                        <details>
                            <summary>离职员工</summary>
                            {state.firedStaff.map((s) => (
                                <div key={s.id} className="cafe-row">
                                    {s.name}
                                    <button
                                        disabled={shop.actionPoints < hirePrice(state)}
                                        onClick={() => void onRehire(s.id)}
                                    >
                                        复聘
                                        {hirePrice(state)
                                            ? Number.isFinite(hirePrice(state))
                                                ? ' · ' + hirePrice(state) + ' 币扩位'
                                                : ' · 满员'
                                            : ''}
                                    </button>
                                    <button onClick={() => void onDeleteStaff(s.id)}>彻底删除</button>
                                </div>
                            ))}
                        </details>
                    )}
                </section>
            </div>
        </main>
    );
    return (
        <main className="cafe-scroll cafe-form">
            <div className="cafe-content">
                <section className="cafe-sheet cafe-flow">
                    <h2>店铺风格与装帧</h2>
                    <div className="cafe-shop-fields">
                    <label>
                        店名
                        <input
                            value={shopName}
                            maxLength={32}
                            onChange={(e) => setShopName(e.target.value)}
                        />
                    </label>
                    <label>
                        每日预算（{state.config.currencySymbol}）
                        <input
                            type="number"
                            min="0"
                            step=".01"
                            value={budget}
                            onChange={(e) => setBudget(e.target.value)}
                        />
                        <small>账本立即使用新预算。团子的备料额度每天开门时定下，修改从下一天起生效。</small>
                    </label>
                    </div>
                    <button
                        onClick={async () => {
                            const n = Number(budget);
                            if (!shopName.trim() || !budget.trim() || !Number.isFinite(n) || n < 0)
                                return onToast('请填写店名和有效预算');
                            await onUpdate((p) => ({
                                ...p,
                                config: { ...p.config, dailyBudget: n },
                                shop: { ...p.shop, shopName: shopName.trim() },
                            }));
                            onToast('店铺设置已保存');
                        }}
                    >
                        保存店铺设置
                    </button>
                    <div className="cafe-theme-gallery">
                        {themes.map((t) => {
                            const activeTheme = studio.posterTheme || DEFAULT_POSTER_THEME;
                            const isCurrent = activeTheme === t.id;
                            const cost = owned.includes(t.id) ? 0 : t.cost;
                            return (
                                <button
                                    key={t.id}
                                    type="button"
                                    aria-pressed={isCurrent}
                                    disabled={isCurrent || shop.actionPoints < cost}
                                    onClick={async () => {
                                        await onUpdate((p) => {
                                            const s = p.shop.patisserieStudio!;
                                            const price = s.unlockedThemes?.includes(t.id) ? 0 : t.cost;
                                            if (p.shop.actionPoints < price) return p;
                                            return {
                                                ...p,
                                                shop: {
                                                    ...p.shop,
                                                    actionPoints: p.shop.actionPoints - price,
                                                    patisserieStudio: {
                                                        ...s,
                                                        posterTheme: t.id,
                                                        unlockedThemes: [
                                                            ...new Set([...(s.unlockedThemes || []), t.id]),
                                                        ],
                                                    },
                                                },
                                            };
                                        });
                                        onEvent('切换存钱罐海报皮肤');
                                    }}
                                >
                                    <span
                                        className="cafe-theme-banner" data-shopfront={t.id}
                                        style={{
                                            ...posterStyle(t.id),
                                            background: t.colors[0],
                                            color: t.colors[6],
                                            fontFamily:
                                                t.id === 'band' ? 'ui-monospace, monospace' : 'Georgia, serif',
                                        }}
                                    >
                                        <i className="cafe-shop-awning" aria-hidden="true" /><span className="cafe-preview-sign">{shopName || shop.shopName}</span>
                                        <small>{t.subtitle}</small>
                                    </span>
                                    <span className="cafe-theme-inks">
                                        {t.colors.slice(0, 5).map((color, i) => (
                                            <i key={i} style={{ background: color }} />
                                        ))}
                                    </span>
                                    <span>
                                        {t.name}
                                        {isCurrent ? ' · 使用中' : cost ? ` · ${cost} 币` : ' · 免费'}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                    <div className="cafe-layout-picks" aria-label="店铺排版">{(['editorial','collage'] as const).map(mode =>
                        <button key={mode} aria-pressed={(studio.layoutMode || 'editorial') === mode} onClick={() => { if ((studio.layoutMode || 'editorial') !== mode) onLayout(); }}>
                            <i data-mode={mode} aria-hidden="true" />{mode === 'editorial' ? '端正画报' : '手账斜贴'}
                        </button>)}</div>
                </section>
                <button className="cafe-sheet cafe-roster-entry" onClick={() => { setRoomTab('staff'); onRoom(true); }}>
                    {duty && <StaffPortrait staff={duty} />}
                    <span><strong>今日当班 · {duty ? duty.name + ' · ' + staffOwnerLabel(duty, characters) : '暂无店员'}</strong>
                    <span className="cafe-mini-roster">{shop.staff.map(s => <StaffPortrait key={s.id} staff={s} />)}</span>
                    进入团子休息室 · 管理与抽卡 →</span>
                </button>
                <section className="cafe-sheet cafe-flow">
                    <div className="cafe-row">
                        <h2>心愿甜品罐</h2>
                        <button onClick={onAddGoal}>新建心愿</button>
                    </div>
                    {state.goals.map((g) => {
                        const percent = Math.min(
                            100,
                            Math.floor((g.currentAmount / Math.max(0.01, g.targetAmount)) * 100),
                        );
                        return (
                            <div key={g.id} className="cafe-flow">
                                <div className="cafe-row">
                                    <div className="cafe-jar" aria-hidden="true">
                                        <span style={{ height: Math.floor(percent / 25) * 25 + '%' }} />
                                    </div>
                                    <div>
                                        <b>{g.name}</b>
                                        <p>
                                            {state.config.currencySymbol}
                                            {g.currentAmount} / {g.targetAmount} · {percent}%
                                        </p>
                                    </div>
                                </div>
                                {!g.isCompleted && (
                                    <label>
                                        手动存入金额
                                        <input
                                            inputMode="decimal"
                                            value={amounts[g.id] || ''}
                                            onChange={(e) =>
                                                setAmounts({ ...amounts, [g.id]: e.target.value })
                                            }
                                        />
                                    </label>
                                )}
                                <div className="cafe-row">
                                    {!g.isCompleted && (
                                        <button
                                            onClick={async () => {
                                                const a = parseLedgerAmount(amounts[g.id] || '');
                                                if (a === null) return onToast('请输入有效金额');
                                                await onDeposit(g.id, a);
                                                setAmounts({ ...amounts, [g.id]: '' });
                                            }}
                                        >
                                            存入心愿罐
                                        </button>
                                    )}
                                    <button onClick={() => void onDeleteGoal(g.id)}>删除心愿</button>
                                </div>
                            </div>
                        );
                    })}
                    {studio.completedGoalBadges?.map((b) => (
                        <div className="cafe-row" key={b.goalId}>
                            <RefinedRosetteSeal label="达成" />
                            <strong>{b.name}</strong>
                            <small>{getLocalDateKey(new Date(b.completedAt))}</small>
                        </div>
                    ))}
                </section>
                <section className="cafe-sheet">
                    <h2>角色偏爱手账</h2>
                    {Object.entries(studio.charFavorites || {}).map(([id, f]) => (
                        <article key={id}>
                            <b>{characters.find((c) => c.id === id)?.name || '旧日熟客'}</b>
                            <p>
                                {f.count} 次上餐 · {f.lastDishName}
                                {f.chefSpecial ? ' · 主厨特批「' + f.chefSpecial + '」' : ''}
                            </p>
                            <p>「{f.lastQuote}」</p>
                        </article>
                    ))}
                    {!Object.keys(studio.charFavorites || {}).length && (
                        <p>给角色的茶席端上第一份招牌，即可留下偏爱记录。</p>
                    )}
                    {!!studio.legacyOrders?.length && (
                        <details>
                            <summary>旧料理台点单簿</summary>
                            {studio.legacyOrders.map((o) => (
                                <p key={o.id}>
                                    <b>{o.guestName}</b>　{o.requestLine}　
                                    {o.fulfilled ? '已上餐 · ' + (o.servedName || '') : '旧店点单'}
                                </p>
                            ))}
                        </details>
                    )}
                    {!!shop.guestbook?.length && (
                        <details>
                            <summary>门廊留言簿存档 · {shop.guestbook.length}（可在「茶席」续写与管理）</summary>
                            {shop.guestbook.map((g) => (
                                <p key={g.id}>
                                    <b>{g.authorName}</b>　{g.content}
                                </p>
                            ))}
                        </details>
                    )}
                    {stickers.length > 0 && (
                        <details onToggle={(e) => setArchive(e.currentTarget.open)}>
                            <summary>查看旧版贴纸留念</summary>
                            {archive &&
                                stickers.map((s) => (
                                    <figure key={s.room + s.id}>
                                        <TokenImg value={s.url} className="w-24 h-24 object-contain" />
                                        <figcaption>{s.room}</figcaption>
                                    </figure>
                                ))}
                        </details>
                    )}
                </section>
            </div>
        </main>
    );
}
