import React, { useEffect, useMemo, useState } from 'react';
import { callLuckinTool } from '../../utils/luckinMcpClient';
import { findLuckinStoreLocation, hasLuckinSessionLocation } from '../../utils/luckinLocation';
import { DB } from '../../utils/db';
import { luckinItemEmoji } from '../../utils/luckinEmoji';
import PayQr from '../luckin/PayQr';
import { tapArea } from './tapArea';

/**
 * 瑞幸结账卡 (聊天点单模式的终点)
 *
 * 角色调完 previewOrder 后, 这张卡渲染在聊天里:
 *  - 列出角色配好的商品 (含规格 additionDesc), 用户可二次改数量
 *  - 改量后自动重新 previewOrder 刷新价格/优惠
 *  - "下单并支付" → 前端调 createOrder → 直接出微信支付二维码 (扫码即付)
 *
 * 下单/付款只在用户点这张卡时发生, 角色不会自己 createOrder。
 */

interface Line {
    productId: number | string;
    skuCode: string;
    name: string;
    spec?: string;        // additionDesc, 如 "热 / 大杯"
    image?: string;
    unitPrice?: number;   // estimatePrice
    qty: number;
}

const fmtMoney = (v: any): string => {
    if (v == null) return '';
    const n = typeof v === 'string' ? parseFloat(v) : v;
    if (!isFinite(n)) return String(v);
    return `¥${n.toFixed(2)}`;
};

const buildLines = (args: any, preview: any): Line[] => {
    // 优先用 previewOrder 回显的 productInfoList (含名字/规格/到手价)
    const info = Array.isArray(preview?.productInfoList) ? preview.productInfoList : null;
    if (info && info.length) {
        return info.map((p: any) => ({
            productId: p.productId,
            skuCode: p.skuCode,
            name: p.name || '瑞幸商品',
            spec: p.additionDesc || undefined,
            image: p.breviaryPicUrl || p.bigPicUrl || undefined,
            unitPrice: typeof p.estimatePrice === 'number' ? p.estimatePrice : (typeof p.estimatePrice === 'string' ? parseFloat(p.estimatePrice) : undefined),
            qty: typeof p.amount === 'number' ? p.amount : 1,
        }));
    }
    // 兜底: 用 previewOrder 入参 productList
    const pl = Array.isArray(args?.productList) ? args.productList : [];
    return pl.map((p: any) => ({
        productId: p.productId,
        skuCode: p.skuCode,
        name: p.skuCode || '瑞幸商品',
        qty: typeof p.amount === 'number' ? p.amount : 1,
    }));
};

const LuckinCheckoutCard: React.FC<{
    charId: string;
    deptId: number | string;
    args: any;            // previewOrder 入参 {deptId, productList}
    preview: any;         // previewOrder 返回
}> = ({ charId, deptId, args, preview: initialPreview }) => {
    const [lines, setLines] = useState<Line[]>(() => buildLines(args, initialPreview));
    const [preview, setPreview] = useState<any>(initialPreview);
    const [calcing, setCalcing] = useState(false);
    const [paying, setPaying] = useState(false);
    const [payErr, setPayErr] = useState<string | null>(null);
    const [order, setOrder] = useState<any>(null);

    const productList = () => lines.filter(l => l.qty > 0).map(l => ({ amount: l.qty, productId: l.productId, skuCode: l.skuCode }));
    const hash = useMemo(() => lines.map(l => `${l.skuCode}x${l.qty}`).sort().join('|'), [lines]);
    const firstHash = useMemo(() => buildLines(args, initialPreview).map(l => `${l.skuCode}x${l.qty}`).sort().join('|'), []);

    // 改了数量 → 重新算价 (初始那次不重复算)
    useEffect(() => {
        if (order) return;                 // 已下单, 锁定
        if (hash === firstHash) return;    // 没改, 用初始 preview
        if (!productList().length) { setPreview(null); return; }
        let cancelled = false;
        setCalcing(true);
        callLuckinTool('previewOrder', { deptId, productList: productList() }).then((r: any) => {
            if (cancelled) return;
            if (r.success) setPreview(r.data);
            setCalcing(false);
        }).catch(() => { if (!cancelled) setCalcing(false); });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hash]);

    const changeQty = (sku: string, d: number) => {
        if (order) return;
        setLines(prev => prev.map(l => l.skuCode === sku ? { ...l, qty: Math.max(0, Math.min(20, l.qty + d)) } : l).filter(l => l.qty > 0 || d > 0));
    };

    const pay = async () => {
        if (paying || order) return;
        if (!productList().length) { setPayErr('购物车为空'); return; }
        setPaying(true); setPayErr(null);
        try {
            const a: any = { deptId, productList: productList() };
            // 本次点单的定位由 callLuckinTool 填。刷新后定位已丢，改用所选门店自己的坐标
            if (!hasLuckinSessionLocation()) Object.assign(a, findLuckinStoreLocation(deptId, await DB.getLuckinCards(charId)));
            const coupons = preview?.couponCodeList;
            if (Array.isArray(coupons) && coupons.length) a.couponCodeList = coupons;
            const r = await callLuckinTool('createOrder', a);
            if (!r.success) throw new Error(r.error || '下单失败');
            setOrder(r.data);
        } catch (e: any) {
            setPayErr(e?.message || String(e));
        } finally {
            setPaying(false);
        }
    };

    const finalPrice = preview?.discountPrice;
    const original = preview?.totalInitialPrice;
    const privilege = preview?.privilegeMoney;
    const localTotal = lines.reduce((s, l) => s + (l.unitPrice || 0) * l.qty, 0);
    const payUrl = order?.payOrderUrl;
    const qrUrl = order?.payOrderQrCodeUrl;
    const orderId = order?.orderIdStr || order?.orderId;

    return (
        <div className="sully-chat-card-face w-72 rounded-2xl overflow-hidden border border-[#E6DFCF] shadow-sm bg-gradient-to-br from-[#FAF7F0] to-[#F3EFE6]">
            <div className="flex items-center gap-2 px-3 py-2 bg-gradient-to-r from-[#0B1F3A] to-[#1E4D8C] sully-chat-card-header">
                <span className="text-lg sully-chat-card-icon">🦌</span>
                <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-bold text-white sully-chat-card-title">瑞幸 · 结账</div>
                    <div className="text-[9px] text-white/70 sully-chat-card-subtitle">{order ? '已下单, 扫码支付' : '确认下单内容, 可改数量'}</div>
                </div>
            </div>

            <div className="p-3 space-y-2 sully-chat-card-body">
                {/* 取餐门店 (来自 previewOrder.shopInfo) */}
                {(() => {
                    const shop = preview?.shopInfo;
                    const shopName = shop?.deptName || (deptId != null ? `门店 ${deptId}` : undefined);
                    if (!shopName) return null;
                    return (
                        <div className="bg-white/80 rounded-lg border border-[#EFE9DC] p-2 flex items-start gap-1.5 sully-chat-card-item">
                            <span className="text-[13px] shrink-0 sully-chat-card-icon">🏪</span>
                            <div className="min-w-0">
                                <div className="text-[12px] font-bold text-[#0B1F3A] truncate sully-chat-card-title">{shopName} <span className="text-[9px] font-normal text-slate-400 sully-chat-card-note">到店自提</span></div>
                                {shop?.address && <div className="text-[10px] text-slate-500 line-clamp-2 leading-snug sully-chat-card-desc">{shop.address}</div>}
                            </div>
                        </div>
                    );
                })()}

                {/* 商品行 */}
                <div className="bg-white/80 rounded-lg overflow-hidden border border-[#EFE9DC]">
                    {lines.map((l) => (
                        <div key={l.skuCode} className="flex items-center gap-2 p-2 border-b border-[#F4EFE4] last:border-b-0 sully-chat-card-item">
                            <div className="w-10 h-10 rounded-md bg-[#FAF7F0] overflow-hidden shrink-0 flex items-center justify-center">
                                {l.image ? <img src={l.image} alt="" className="w-full h-full object-cover sully-chat-card-cover" referrerPolicy="no-referrer" onError={(e: any) => { e.target.style.display = 'none'; }} /> : <span className="text-lg sully-chat-card-cover">{luckinItemEmoji(l.name)}</span>}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="font-bold text-[12px] text-slate-800 truncate sully-chat-card-title">{l.name}</div>
                                {l.spec && <div className="text-[9px] text-slate-400 truncate sully-chat-card-subtitle">{l.spec}</div>}
                                {l.unitPrice != null && <div className="text-[10px] text-[#16386F] sully-chat-card-price">{fmtMoney(l.unitPrice)}</div>}
                            </div>
                            {order ? (
                                <div className="text-[12px] font-bold text-[#16386F] shrink-0 sully-chat-card-value">×{l.qty}</div>
                            ) : (
                                <div className="flex items-center bg-white border border-[#DDD3BC] rounded-md shrink-0">
                                    {/* z-[1]：减号的点按范围盖住右侧数字的一角，否则会被数字挡住 */}
                                    <button onClick={() => changeQty(l.skuCode, -1)} className="z-[1] w-6 h-6 rounded-l-[5px] flex items-center justify-center text-[14px] font-bold text-[#16386F] active:bg-[#F2ECDD] sully-chat-card-action">−{tapArea('-ml-[21px] -mr-[17px] w-[38px] min-w-[38px]')}</button>
                                    <span className="min-w-[20px] text-center text-[11px] font-bold text-slate-700 sully-chat-card-value">{l.qty}</span>
                                    <button onClick={() => changeQty(l.skuCode, 1)} className="w-6 h-6 rounded-r-[5px] flex items-center justify-center text-[14px] font-bold text-[#16386F] active:bg-[#F2ECDD] sully-chat-card-action">+{tapArea('-ml-[26px] -mr-[18px] w-11 min-w-11')}</button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>

                {/* 费用 */}
                <div className="space-y-1 text-[12px] text-slate-700">
                    {original != null && <div className="flex justify-between text-[10px] text-slate-400"><span className="sully-chat-card-label">商品总价（面价）</span><span className="sully-chat-card-price">{fmtMoney(original)}</span></div>}
                    {privilege != null && Number(privilege) > 0 && <div className="flex justify-between text-emerald-600"><span className="sully-chat-card-label">已优惠</span><span className="sully-chat-card-price">-{fmtMoney(privilege)}</span></div>}
                    {Array.isArray(preview?.couponCodeList) && preview.couponCodeList.length > 0 && <div className="flex justify-between text-[11px] text-[#16386F]"><span className="sully-chat-card-label">已自动用券</span><span className="sully-chat-card-value">{preview.couponCodeList.length} 张</span></div>}
                    <div className="flex justify-between border-t border-[#EFE9DC] pt-1 sully-chat-card-footer">
                        <span className="text-slate-500 sully-chat-card-label">{calcing ? '算价中…' : '实付'}</span>
                        <span className="font-bold text-[15px] text-[#0B1F3A] sully-chat-card-price">{calcing ? '…' : fmtMoney(finalPrice != null ? finalPrice : localTotal)}</span>
                    </div>
                </div>

                {payErr && <div className="text-[11px] text-red-600 bg-red-50 rounded-lg p-2 leading-relaxed whitespace-pre-wrap break-all sully-chat-card-note">{payErr}</div>}

                {/* 支付 / 二维码 */}
                {order ? (
                    <div className="flex flex-col items-center gap-1.5 pt-1">
                        {(payUrl || qrUrl) ? <PayQr payUrl={payUrl} qrImageUrl={qrUrl} size={150} /> : <div className="text-[12px] text-emerald-600 font-bold sully-chat-card-note">下单成功 🎉</div>}
                        {orderId && <div className="text-[9px] text-slate-400 font-mono sully-chat-card-note">#{orderId}</div>}
                    </div>
                ) : (
                    <button
                        onClick={pay}
                        disabled={paying || calcing || !productList().length}
                        className="w-full px-3 py-2.5 bg-[#0B1F3A] text-white text-[13px] font-bold rounded-xl active:scale-95 disabled:opacity-50 sully-chat-card-action">
                        {paying ? '下单中…' : '下单并支付 →'}
                    </button>
                )}
            </div>
        </div>
    );
};

export default LuckinCheckoutCard;
