import React from 'react';

/**
 * 瑞一杯 使用说明 (首次启动自动弹一次, 之后收在 banner 的 ? 里随时看)
 *
 * 瑞幸 MCP 跟麦当劳逻辑不同: 拉不到整本菜单, 是"告诉角色哪家店的哪杯"由角色去点。
 */
const LuckinHelpModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
    if (!open) return null;
    return (
        <div className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4 sully-chat-dialog-backdrop" data-chat-dialog="luckin-help" onClick={onClose}>
            <div className="bg-gradient-to-b from-[#FAF7F0] to-[#F3EFE6] w-full sm:max-w-sm rounded-2xl overflow-hidden shadow-2xl flex flex-col sully-chat-dialog" data-chat-dialog="luckin-help" style={{ maxHeight: 'calc(100dvh - var(--safe-top, 0px) - var(--safe-bottom, 0px) - 2rem)' }} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-[#0B1F3A] to-[#1E4D8C] rounded-t-2xl shrink-0 sully-chat-dialog-header">
                    <div className="flex items-center gap-2">
                        <span className="text-xl sully-chat-dialog-icon">🦌</span>
                        <div>
                            <div className="text-[13px] font-bold text-white sully-chat-dialog-title">瑞一杯 · 使用说明</div>
                            <div className="text-xs text-white/70 sully-chat-dialog-subtitle">与麦当劳的点单方式不同</div>
                        </div>
                    </div>
                    <button onClick={onClose} className="relative before:absolute before:-inset-1 before:content-[''] w-8 h-8 rounded-full bg-white/20 flex items-center justify-center text-white active:scale-90 sully-chat-dialog-close">✕</button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3 text-[12px] text-slate-700 leading-relaxed sully-chat-dialog-body">
                    {/* 核心 */}
                    <div className="bg-white rounded-xl border border-[#E6DFCF] p-3 sully-chat-dialog-section">
                        <div className="text-[12px] font-bold text-[#0B1F3A] mb-1 sully-chat-dialog-section-title">☕ 告诉 ta "门店 + 饮品" 即可点单</div>
                        <div className="sully-chat-dialog-desc">瑞幸与麦当劳不同——<b>无法获取完整菜单</b>。请告诉角色想喝的饮品和所在位置, ta 会自动匹配门店、完成点单, 并生成微信付款二维码。</div>
                        <div className="mt-2 bg-[#0B1F3A]/5 rounded-lg px-2.5 py-2 text-xs leading-relaxed text-[#0B1F3A] sully-chat-dialog-callout">
                            举例：<br />「帮我点一杯<b>花溪公园附近门店</b>的<b>无糖冰美式</b>」
                        </div>
                    </div>

                    {/* 门店 */}
                    <div className="flex gap-2">
                        <span className="text-[15px] shrink-0 sully-chat-dialog-icon">📍</span>
                        <div className="sully-chat-dialog-desc"><b>不指定门店</b>时, 角色按你<b>当前定位</b>选择最近的门店。<span className="text-amber-700">开启网络代理时定位可能不准确</span> (可在启动时的定位弹窗中查看精度, 如有偏差请手动选择城市)。</div>
                    </div>

                    {/* 自动选 */}
                    <div className="flex gap-2">
                        <span className="text-[15px] shrink-0 sully-chat-dialog-icon">🎯</span>
                        <div className="sully-chat-dialog-desc"><b>不指定饮品 / 杯型 / 冷热</b>时, 角色会根据对你的了解<b>自行决定</b> (对你了解越多, 选择越准确; 如不满意, 可直接说"换一杯/要热的/大杯")。</div>
                    </div>

                    {/* 测试版优惠 */}
                    <div className="flex gap-2">
                        <span className="text-[15px] shrink-0 sully-chat-dialog-icon">🧪</span>
                        <div className="sully-chat-dialog-desc"><b>目前为测试版</b>：无法使用瑞幸官方的门店优惠, <b>仅你账号内的优惠券</b>可自动抵扣。</div>
                    </div>

                    <div className="text-xs text-slate-600 text-center pt-1 sully-chat-dialog-note">下单 / 支付均在最后的「结账卡」上操作, 商品卡仅供查看</div>
                </div>

                <div className="border-t border-[#DDD3BC] bg-gradient-to-r from-[#EFE9DC] to-[#E7DFC9] px-3 py-2.5 shrink-0 sully-chat-dialog-footer">
                    <button onClick={onClose} className="w-full px-3 py-2.5 bg-[#0B1F3A] text-white text-[13px] font-bold rounded-xl active:scale-95 sully-chat-dialog-primary">知道啦, 开点</button>
                </div>
            </div>
        </div>
    );
};

export default LuckinHelpModal;
