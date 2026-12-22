import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import TokenImg from '../../os/TokenImg';
import { WidgetCard, WidgetPlaceholder } from '../WidgetCard';
import { useWidgetAnniversary } from '../widgetData';
import { appShortcutLaunch } from '../../../utils/appShortcutLaunch';
import './AnniversaryWidget.css';

const KIND = 'anniversary';

const AnniversaryWidget: React.FC<LauncherWidgetProps> = ({ size, config, editing, staticPreview, onSettings }) => {
    const { openApp, characters, userProfile } = useOS();
    const pick = useWidgetAnniversary(staticPreview, true, config.anniversaryId);
    const open = () => {
        appShortcutLaunch.request({ appId: AppID.Schedule, entryId: 'server_events', resourceId: pick?.anniversary.id, characterId: pick?.anniversary.charId });
        openApp(AppID.Schedule);
    };
    const compact = size.h < 2;
    const paper = { bare: true, style: { color: 'var(--anniversary-ink, #302e2b)' } };

    if (!pick) {
        const missingTarget = pick === null && !!config.anniversaryId;
        const prompt = missingTarget ? '纪念日已删除，点击重新选择' : '暂无纪念日，点击添加';
        return (
            <WidgetCard {...(config.style === 'classic' ? {} : paper)} kind={KIND} size={size} label={pick === null ? prompt : '纪念日'} editing={editing} onClick={missingTarget ? onSettings : open}
                className={(config.style === 'classic' ? 'anniversary-classic' : 'anniversary-paper') + ' flex flex-col justify-center gap-1'}>
                <span className="sully-widget-title block text-[11px] font-semibold opacity-65">纪念日</span>
                {pick === null && <WidgetPlaceholder>{prompt}</WidgetPlaceholder>}
            </WidgetCard>
        );
    }

    const { anniversary, days, state, date } = pick;
    const photo = config.image || anniversary.coverImage;
    const classic = !photo && config.style === 'classic';
    const surface = photo ? { bare:true, style:{color:'white'} } : classic ? {} : paper;
    const count = String(Math.abs(days)).padStart(2, '0');
    const unit = state === 'future' ? '天后' : state === 'past' ? '天前' : '天';
    const role = anniversary.charId ? characters.find(c => c.id === anniversary.charId) : undefined;
    const showPair = config.showAvatars === '1' && !!role;
    const userAvatar = role ? (userProfile.perCharAvatars?.[role.id] || userProfile.avatar) : userProfile.avatar;
    return (
        <WidgetCard {...surface} kind={KIND} size={size} editing={editing} onClick={open}
            className={(photo ? 'anniversary-photo' : classic ? 'anniversary-classic' : 'anniversary-paper ' + (compact ? 'anniversary-compact' : 'anniversary-square')) + (showPair ? ' has-pair' : '')}>
            {photo ? <TokenImg value={photo} alt="" className="anniversary-photo-image" /> : !classic && <span className="anniversary-tape" aria-hidden="true" />}
            {showPair && role && (
                <span className="anniversary-pair" aria-hidden="true">
                    <span className="anniversary-avatar">{userAvatar ? <TokenImg value={userAvatar} alt="" /> : (userProfile.name || '我').slice(0, 1)}</span>
                    <span className="anniversary-pair-star">✦</span>
                    <span className="anniversary-avatar">{role.avatar ? <TokenImg value={role.avatar} alt="" /> : role.name.slice(0, 1)}</span>
                </span>
            )}
            <span className="anniversary-figures">
                {days === 0 ? <span className="sully-widget-value anniversary-today">{pick.label}</span> : <>
                    <span className="sr-only">{pick.label}</span>
                    <span aria-hidden="true" className={'sully-widget-value anniversary-counter' + (count.length > 3 ? ' anniversary-many-digits' : '')}>{count}</span>
                    <span aria-hidden="true" className="sully-widget-label anniversary-unit">{unit}</span>
                </>}
            </span>
            <span className="sully-widget-header anniversary-caption">
                <span className="sully-widget-title">{anniversary.title}</span>
                <span className="sully-widget-time">{date.replaceAll('-', '.')}</span>
            </span>
        </WidgetCard>
    );
};

export default AnniversaryWidget;
