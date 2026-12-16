import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, AirplaneTilt, Heart, PawPrint, TShirt, X } from '@phosphor-icons/react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { trackEvent } from '../../utils/analytics';
import hello from '../../assets/pet-release/hello.webp';
import outfit from '../../assets/pet-release/outfit.webp';
import trip from '../../assets/pet-release/trip.webp';
import './DesktopPetUpdatePopup.css';

export const PET_UPDATE_KEY = 'sullyos_update_20261216_desktop_pet_seen';
const version = { 版本: 'changelog-2026-12-16-desktop-pet' };

// These poses come from the built-in Sully project. Opening the notice
// doesn't load a live player, the wardrobe or anyone's saved characters.
const scenes = [
    { id: 'hello', label: '陪伴', icon: Heart, image: hello, line: '带我一起吧！',
      alt: '猫耳 Sully 穿着礼服，在星汐舞台上挥手',
      copy: <>在「阵容」选好最多三位伙伴，再打开「放出桌宠」。换个应用，TA 也会跟着你。</> },
    { id: 'outfit', label: '换装', icon: TShirt, image: outfit, line: '这身好看吗？',
      alt: 'Sully 换上晴港水手服',
      copy: <>去「造型室」捏脸、换发型，给伙伴穿上你画的衣服。再到「表情工坊」做成动图。</> },
    { id: 'trip', label: '旅行', icon: AirplaneTilt, image: trip, line: '寄给你的！',
      alt: 'Sully 在晚霞电车站吃饼干',
      copy: <>在「旅途」送伙伴去群岛旅行。回来时，记得拆开 TA 从远方寄来的明信片。</> },
] as const;

export function DesktopPetUpdatePopup({ onDone, onVisit, preview = false }: {
    onDone: () => void;
    onVisit: () => void;
    preview?: boolean;
}) {
    const [index, setIndex] = useState(0);
    const scene = scenes[index];
    const dialog = useRef<HTMLDialogElement>(null);
    const title = useId();
    const shown = useRef(false);
    const finished = useRef(false);
    useEffect(() => {
        const node = dialog.current;
        node?.showModal();
        if (!preview && !shown.current) trackEvent('弹出版本更新提醒', version);
        shown.current = true;
        return () => node?.close();
    }, [preview]);
    const finish = (visit: boolean) => {
        if (finished.current) return;
        finished.current = true;
        if (!preview) {
            try { localStorage.setItem(PET_UPDATE_KEY, '1'); } catch { /* Allow dismissal without storage. */ }
            if (visit) trackEvent('点立刻体验', version);
            else trackEvent('跳过本次更新说明', version);
        }
        if (visit) onVisit();
        else onDone();
    };
    useLocalBackHandler(() => { finish(false); return true; }, 100);
    return <dialog ref={dialog} aria-labelledby={title} className="pet-release"
        onCancel={e => { e.preventDefault(); finish(false); }}>
        <div className="pet-release-layout" data-scene={scene.id}>
            <div className="pet-release-stage">
                <div className="pet-release-version"><PawPrint weight="fill" size={17} /> v3.20</div>
                <button type="button" className="pet-release-close" aria-label="关闭随行桌宠介绍" onClick={() => finish(false)}><X size={19} weight="bold" /></button>
                <div className="pet-release-portrait" key={scene.id}>
                    <img src={scene.image} alt={scene.alt} width="768" height="810" decoding="async" draggable={false} />
                    <span>{scene.line}</span>
                </div>
                <svg aria-hidden="true" className="pet-release-wave" viewBox="0 0 400 40" preserveAspectRatio="none">
                    <path fill="white" opacity=".4" d="M0 6 Q98 42 199 17 T400 8 V40 H0Z" />
                    <path fill="currentColor" d="M0 12 Q90 2 178 21 T400 6 V40 H0Z" />
                </svg>
            </div>
            <div className="pet-release-body">
                <h2 id={title}>随行桌宠来了</h2>
                <div className="pet-release-scenes" role="group" aria-label="桌宠玩法">
                    {scenes.map(({ id, label, icon: Icon }, i) =>
                        <button type="button" key={id} aria-pressed={index === i} onClick={() => setIndex(i)}>
                            <Icon size={19} weight={index === i ? 'fill' : 'regular'} aria-hidden="true" />{label}
                        </button>)}
                </div>
                <p aria-live="polite">{scene.copy}</p>
                <button type="button" className="pet-release-visit" onClick={() => finish(true)}>
                    去选伙伴<ArrowRight size={18} weight="bold" aria-hidden="true" />
                </button>
            </div>
        </div>
    </dialog>;
}
