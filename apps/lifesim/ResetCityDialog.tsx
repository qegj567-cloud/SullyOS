import React from 'react';
import { WarningCircle, X } from '@phosphor-icons/react';
import { trackEvent } from '../../utils/analytics';
import type { GenerationView } from '../../hooks/useGeneration';
import GenerationStatus from '../../components/os/GenerationStatus';

const ResetCityDialog: React.FC<{
    participantCount: number;
    mainPlotCount: number;
    generation: GenerationView;
    onCancel: () => void;
    onArchiveAndReset: () => void;
    onDirectReset: () => void;
}> = ({ participantCount, mainPlotCount, generation, onCancel, onArchiveAndReset, onDirectReset }) => {
    const processing = generation.running;
    return (
        <div
            className="absolute inset-0 z-50 flex items-center justify-center px-4"
            style={{ background: 'rgba(0,0,0,0.35)' }}
            onClick={event => { if (event.target === event.currentTarget) onCancel(); }}
        >
            {/* overflow 带 ! 才压得过 LifeSimApp 里 .retro-window 的 overflow:hidden */}
            <div
                className="retro-window w-full short:max-h-full short:!overflow-y-auto"
                style={{
                    maxWidth: 340,
                    boxShadow: '4px 4px 0 rgba(0,0,0,0.2), inset 0 0 0 1px rgba(255,255,255,0.5)',
                }}
            >
                <div className="retro-titlebar">
                    <span className="flex items-center gap-1">
                        <WarningCircle size={11} weight="fill" /> reset-city.exe
                    </span>
                    <button className="relative before:absolute before:-top-[3px] before:-bottom-[21px] before:-right-2 before:-left-4 before:content-['']"
                        onClick={onCancel}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 18,
                            height: 18,
                            borderRadius: 3,
                            background: 'rgba(255,255,255,0.15)',
                            border: '1px solid rgba(255,255,255,0.25)',
                            color: 'white',
                        }}
                    >
                        <X size={10} weight="bold" />
                    </button>
                </div>

                <div style={{ padding: 12 }}>
                    <p style={{ fontSize: 12, fontWeight: 700, color: '#4d475c', lineHeight: 1.5 }}>
                        是否结束这场游戏，并生成小结？
                    </p>
                    <p style={{ fontSize: 12, color: '#666170', lineHeight: 1.6, marginTop: 6 }}>
                        当前参与角色 {participantCount} 个，已记录主线 {mainPlotCount} 条。
                    </p>

                    <div className="retro-inset" style={{ padding: '7px 9px', marginTop: 8 }}>
                        <p style={{ fontSize: 12, color: '#655c56', lineHeight: 1.6 }}>
                            “确定” 会把这局《都市人生》浓缩成一张像素风结算小卡片，并发送到参与角色的聊天记录里。
                        </p>
                    </div>
                </div>

                <div style={{ padding: '0 12px 12px' }} className="space-y-2">
                    <GenerationStatus generation={generation} onRetry={onArchiveAndReset} layout="inline" />
                    <button
                        onClick={onCancel}
                        className="retro-btn w-full"
                        style={{ padding: '7px 12px' }}
                    >
                        {processing ? '关闭' : '取消'}
                    </button>
                    <button
                        onClick={() => { onArchiveAndReset(); trackEvent('重置城市', { mode: 'archive' }); }}
                        disabled={processing}
                        className="retro-btn retro-btn-primary w-full"
                        style={{ padding: '7px 12px', opacity: processing ? 0.6 : 1 }}
                    >
                        确定
                    </button>
                    <button
                        onClick={() => { onDirectReset(); trackEvent('重置城市', { mode: 'direct' }); }}
                        disabled={processing}
                        className="retro-btn w-full"
                        style={{
                            padding: '7px 12px',
                            background: 'linear-gradient(180deg, #e8d8d8, #d3b6b6)',
                            borderColor: '#b78585',
                            color: '#673636',
                            opacity: processing ? 0.6 : 1,
                        }}
                    >
                        直接结束游戏
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ResetCityDialog;
