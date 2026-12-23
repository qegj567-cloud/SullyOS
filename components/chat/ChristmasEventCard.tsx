import React from 'react';
import { isFifthCard, type ChristmasEventChatCard, tryParseChristmasEventChatCard } from '../../utils/christmasChatCard';
import { FifthChatPostcard, type ChatReplay } from './FifthChatPostcard';
import './ChristmasEventCard.css';

const ChristmasEventCardView: React.FC<{
    card: ChristmasEventChatCard;
    timestamp?: number;
    interactionProps?: React.HTMLAttributes<HTMLDivElement>;
    replay?: ChatReplay;
}> = ({ card: raw, timestamp, interactionProps, replay }) => {
    const card = tryParseChristmasEventChatCard(raw);
    if (!card) return <div {...interactionProps}>{raw?.dateEdition ? '圣诞约会' : '雪夜有回音'} · 卡片内容不完整</div>;
    const keepsakes = card.keepsakeLabels;
    const firstEcho = card.echoLines[0];
    const dateLabel = new Date(raw.timestamp || timestamp || card.timestamp).toLocaleDateString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });

    if (isFifthCard(card)) {
        return <FifthChatPostcard card={card} replay={replay} interactionProps={interactionProps} />;
    }
    if (card.dateEdition) {
        return (
            <div className="xmas-chat-card" data-edition="christmas-date" {...interactionProps}>
                <svg className="xmas-chat-card__pane" viewBox="0 0 280 92" aria-hidden="true">
                    <g fill="none" stroke="#aac4ec" strokeWidth=".6" opacity=".6">
                        <path d="M15 85Q61 4 145 20T272 67M8 54Q94 92 176 43T266 36"/>
                        <circle cx="140" cy="107" r="95"/>
                    </g>
                    {[[43,37],[229,23],[75,66],[203,69],[136,11]].map(([x,y]) =>
                        <path key={x} transform={`translate(${x} ${y})`} fill="#f7deae" d="M0-5 1-1 5 0 1 1 0 5-1 1-5 0-1-1Z"/>)}
                    <g transform="rotate(-6 140 48)" stroke="#edd5a7" strokeWidth="1.2" strokeLinejoin="round">
                        <rect x="104" y="27" width="72" height="44" rx="3" fill="#344467"/>
                        <path fill="none" d="M104 70 140 42 176 70"/>
                        <path fill="#283858" d="M104 29 140 54 176 29"/>
                        <circle cx="140" cy="52" r="7" fill="#a23d42"/>
                        <path fill="#f7e1bd" stroke="none" d="M140 56Q133 51 138 49L140 50 142 49Q147 51 140 56"/>
                    </g>
                </svg>
                <div className="xmas-chat-card__body" style={{ overflowWrap: 'anywhere' }}>
                    <div className="xmas-chat-card__head">
                        <h4 className="xmas-chat-card__title">{card.title}</h4>
                        <span className="xmas-chat-card__date">{dateLabel}</span>
                    </div>
                    <div className="xmas-chat-card__trace">
                        <span className="xmas-chat-card__who">{card.userName} 与 {card.charName}</span>
                        <p className="xmas-chat-card__echo-word">《{card.endingTitle}》</p>
                        <p className="xmas-chat-card__echo-sub">{card.dateChoices?.join(' → ')}</p>
                    </div>
                    <div className="xmas-chat-card__divider" aria-hidden="true" />
                    <div className="xmas-chat-card__trace">
                        {card.dateLastChoice && <p className="xmas-chat-card__echo-sub">{card.userName} 选了「{card.dateLastChoice}」</p>}
                        {card.echoLines.map((line,i) => <p key={i} className="xmas-chat-card__line">{i === 0 && card.charName}「{line}」</p>)}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="xmas-chat-card" {...interactionProps}>
            <svg className="xmas-chat-card__pane" viewBox="0 0 280 120" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                    <radialGradient id="xmasFlameUser" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="#ffe8b8" stopOpacity="0.46" />
                        <stop offset="100%" stopColor="#e8a45c" stopOpacity="0" />
                    </radialGradient>
                    <radialGradient id="xmasFlameChar" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="#d8e8ff" stopOpacity="0.38" />
                        <stop offset="100%" stopColor="#8bb2e8" stopOpacity="0" />
                    </radialGradient>
                </defs>
                {/* Frosted window mullions */}
                <line x1="140" y1="0" x2="140" y2="96" stroke="#d8e4f5" strokeOpacity="0.12" strokeWidth="1" />
                <line x1="0" y1="96" x2="280" y2="96" stroke="#d8e4f5" strokeOpacity="0.16" strokeWidth="1" />
                {/* Falling snow geometry */}
                <circle cx="38" cy="24" r="1.4" fill="#e6eef9" fillOpacity="0.55" />
                <circle cx="88" cy="44" r="1" fill="#e6eef9" fillOpacity="0.38" />
                <circle cx="192" cy="28" r="1.5" fill="#e6eef9" fillOpacity="0.5" />
                <circle cx="242" cy="52" r="1.1" fill="#e6eef9" fillOpacity="0.4" />
                <circle cx="158" cy="18" r="0.9" fill="#e6eef9" fillOpacity="0.32" />
                {/* Two distinct, side-by-side vigil candles on the sill */}
                <circle cx="118" cy="72" r="26" fill="url(#xmasFlameUser)" />
                <circle cx="162" cy="70" r="26" fill="url(#xmasFlameChar)" />
                <rect x="114" y="79" width="8" height="17" rx="2" fill="#e7d4b5" fillOpacity="0.86" />
                <path d="M118 67 C121 72, 121 76, 118 78 C115 76, 115 72, 118 67 Z" fill="#ffd993" />
                <rect x="158" y="77" width="8" height="19" rx="2" fill="#d5e2f2" fillOpacity="0.86" />
                <path d="M162 65 C165 70, 165 74, 162 76 C159 74, 159 70, 162 65 Z" fill="#ffe7b5" />
            </svg>

            <div className="xmas-chat-card__body">
                <div className="xmas-chat-card__head">
                    <h4 className="xmas-chat-card__title">{card.title || '雪夜有回音'}</h4>
                    <span className="xmas-chat-card__date">{dateLabel}</span>
                </div>

                <div className="xmas-chat-card__frost-exchange">
                    <div className="xmas-chat-card__trace">
                        <span className="xmas-chat-card__who">{card.userName || '我'}</span>
                        <p className="xmas-chat-card__line">
                            {card.userPrayerText
                                ? `${card.userDrewFrost ? '（画了一笔）' : ''}「${card.userPrayerText}」`
                                : card.userDrewFrost ? '（在白霜上留下了指痕）' : '（留白，静静看雪）'}
                        </p>
                    </div>
                    <div className="xmas-chat-card__divider" aria-hidden="true" />
                    <div className="xmas-chat-card__trace is-char">
                        <span className="xmas-chat-card__who">{card.charName || 'TA'} · 霜上回音</span>
                        <p className="xmas-chat-card__echo-word">「{card.charFrostWord || '听见了'}」</p>
                        {firstEcho && <p className="xmas-chat-card__echo-sub">{firstEcho}</p>}
                    </div>
                </div>

                {keepsakes.length > 0 && (
                    <div className="xmas-chat-card__keepsakes">
                        {keepsakes.map((item, idx) => (
                            <span key={`${item}-${idx}`}>{item === card.keptLabel ? `烛光里 · ${item}` : item}</span>
                        ))}
                    </div>
                )}

                <div className="xmas-chat-card__footer">
                    <span>{card.endingTitle ? `卡牌故事 · 《${card.endingTitle}》` : '两盏烛火并排亮着 · 已记入共同记忆'}</span>
                </div>
            </div>
        </div>
    );
};

export default ChristmasEventCardView;
