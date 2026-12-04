import React, { useEffect, useRef, useState } from 'react';
import { DB } from '../../utils/db';
import { trackDiaryEvent } from '../../utils/analytics';
import type { Anniversary } from '../../types';
import { describeAnniversary } from '../../utils/timeContract';
import { splitInlineThinking } from '../../utils/assistantThinking';
import { savePhotoWidgetImage } from '../launcher/widgets/PhotoWidget';
import TokenImg from '../os/TokenImg';
import { Camera } from '@phosphor-icons/react';
import ContractNote from './ContractNote';

const PHOTO_KEY = 'time_contract_cover';

type Pair = { userAvatar?: string; roleAvatar?: string };

export function DualAvatars({ pair, user, person }: { pair: Pair; user: string; person?: string }) {
    return <div className="tc-dual-avatars" aria-label={user + ' 与 ' + person}>
        <div className="tc-dual-seal">
            <span className="tc-dual-ring">{pair.userAvatar ? <TokenImg value={pair.userAvatar} alt={user} /> : user.slice(0,1)}</span>
            <span className="tc-dual-star" aria-hidden="true">✦</span>
            <span className="tc-dual-ring">{pair.roleAvatar ? <TokenImg value={pair.roleAvatar} alt={person} /> : person?.slice(0,1)}</span>
        </div>
        {person && <small className="tc-dual-names">{user} · {person}</small>}
    </div>;
}

export default function ContractCover({ record, today, person, user, pair, onChangeCoverImage, onOpen, onError }: {
    pair?: Pair;
    onChangeCoverImage: (record: Anniversary, token: string) => Promise<void>;
    record: Anniversary; today: string; person?: string; user: string; onOpen: () => void; onError: (message: string) => void;
}) {
    const [legacy, setLegacy] = useState('');
    const photo = record.coverImage || legacy;
    const [busy, setBusy] = useState(false);
    const picker = useRef<HTMLInputElement>(null);
    const version = useRef(0);
    useEffect(() => {
        const initial = version.current;
        void DB.getAsset(PHOTO_KEY).then(value => { if (initial === version.current) setLegacy(value || ''); }).catch(() => {});
        return () => { version.current++; };
    }, []);
    async function changePhoto(file: File) {
        const current = ++version.current;
        setBusy(true);
        try {
            const token = await savePhotoWidgetImage(file);
            if (current !== version.current) return;
            await onChangeCoverImage(record, token);
            trackDiaryEvent('保存纪念日封面', { outcome:'success' });
        } catch { trackDiaryEvent('保存纪念日封面', { outcome:'failed' }); onError('照片未能保存，请再试一次'); }
        finally { if (current === version.current) setBusy(false); }
    }
    const info = describeAnniversary(record, today);
    const thought = splitInlineThinking(record.aiThought || '').content.trim();
    const dateStamp = `${info.state === 'elapsed' ? '从 ' : ''}${info.date.replaceAll('-', '.')}${info.state === 'elapsed' ? ' 开始' : ''}`;
    const mmdd = info.date ? `${info.date.slice(5, 7)}.${info.date.slice(8, 10)}` : '';
    return <section className="tc-cover" data-photo={!!photo} aria-label="纪念日封面">
        <div className="tc-cover-frame">
            <div className="tc-cover-stage" data-photo={!!photo}>
                {photo && <div className="tc-window"><TokenImg value={photo} alt="自己选择的纪念日封面" /></div>}
                <div className="tc-cover-top">
                    <time className="tc-cover-date" dateTime={info.date}>{dateStamp}</time>
                    <div className="tc-cover-stamp-group">
                        {!photo && mmdd && <div className="tc-postmark" aria-hidden="true">
                            <svg className="tc-postmark-waves" viewBox="0 0 38 18" fill="none">
                                <path d="M1 4 Q6 1 11 4 T21 4 T31 4 T37 4" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
                                <path d="M1 9 Q6 6 11 9 T21 9 T31 9 T37 9" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
                                <path d="M1 14 Q6 11 11 14 T21 14 T31 14 T37 14" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
                            </svg>
                            <span className="tc-stamp-badge">
                                <span className="tc-stamp-star">✦</span>
                                <b>{mmdd}</b>
                            </span>
                        </div>}
                        <button className="tc-photo-pick" disabled={busy} aria-label={photo ? '更换照片' : '选一张照片'} title={photo ? '更换照片' : '选一张照片'} onClick={() => picker.current?.click()}>
                            <Camera size={14} weight="regular" />
                            {!photo && <span>{busy ? '保存中…' : '放一张照片'}</span>}
                        </button>
                    </div>
                </div>
                <div className="tc-cover-copy"><button onClick={onOpen} aria-label={'查看纪念日 ' + record.title}>
                    {pair && <DualAvatars pair={pair} user={user} person={person} />}
                    <strong aria-label={info.label}>{info.days ? <><i>{Math.abs(info.days)}</i><small>{info.state === 'future' ? '天后' : info.state === 'past' ? '天前' : '天'}</small></> : <span className="tc-cover-today">{info.label}</span>}</strong>
                    <span className="tc-cover-rule" aria-hidden="true"><span>✦</span></span>
                    <span className="tc-cover-title">{record.title}</span>
                </button></div>
                <input type="file" ref={picker} hidden accept="image/*" aria-label="纪念日封面照片" onChange={event => {
                    const file = event.target.files?.[0]; event.target.value = ''; if (file) void changePhoto(file);
                }} />
            </div>
            {thought && <figure className="tc-letter"><ContractNote text={thought} />
                {person && <figcaption>—— {person}{user && '，写给' + user}</figcaption>}
            </figure>}
        </div>
    </section>;
}
