import React from 'react';
import cat from '../../../assets/sully-support/receipts/cat.webp';
import barcode from '../../../assets/sully-support/receipts/barcode.png';
import whiteCode from '../../../assets/sully-support/receipts/barcode-light.png';
import pinkCode from '../../../assets/sully-support/receipts/barcode-pink.png';
import './ReceiptPaper.css';
const barcodes = { dark: barcode, light: whiteCode, pink: pinkCode };
export const paperLabels = { dark: "曜石黑热敏纸", light: "糯米白热敏纸", pink: "樱粉热敏纸" } as const;
export type PaperTone = keyof typeof paperLabels;
const inks = {
    dark: { ink: '#F4F2F8', muted: '#9B94AE', accent: '#FFC8EB' },
    light: { ink: '#1A1821', muted: '#736A85', accent: '#E56DAE' },
    pink: { ink: '#291C2B', muted: '#9A7185', accent: '#E366A3' },
};

export function ReceiptPaper({ name, memo, children, caption, tone = 'dark', edited = false }: {
    name: string; memo: string; children: React.ReactNode; caption: string; tone?: PaperTone; edited?: boolean;
}) {
    const { ink, muted, accent } = inks[tone];
    return (<div data-paper={tone} className="w-full max-w-[356px] drop-shadow-[0_22px_36px_rgba(32,20,52,0.24)]">
          <div className="receipt-sheet receipt-ink px-5 pt-3.5 pb-4 rounded-t-[4px] relative overflow-hidden">
            <div className="flex items-center justify-between font-mono-pixel text-[8.5px] tracking-[0.16em] receipt-muted mb-2.5">
              <span>+ TERM#01</span>
              <span className="w-3 h-3 rounded-full border bg-[#EFEBF5] receipt-border inline-block shadow-inner" aria-hidden="true"></span>
              <span>AUTH:OK +</span>
            </div>
        <div className="receipt-lcd lcd-scanlines border receipt-lcd-border rounded-[6px] px-2.5 py-2 mb-3.5 relative">
          <div className="flex items-center justify-between font-mono-pixel text-[8px] tracking-[0.14em] mb-1.5" style={{ color: muted }}>
            <div className="flex items-center gap-1.5">
              <svg viewBox="0 0 18 10" className="w-3.5 h-2" shapeRendering="crispEdges" aria-hidden="true">
                <rect x="0" y="7" width="3" height="3" fill={ink}/>
                <rect x="5" y="5" width="3" height="5" fill={ink}/>
                <rect x="10" y="3" width="3" height="7" fill={ink}/>
                <rect x="15" y="0" width="3" height="10" fill={accent}/>
              </svg>
              <span className="font-bold" style={{ color: ink }}>SULLY.OS</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span>LOVE_SYNC</span>
              <svg viewBox="0 0 22 10" className="w-4 h-2" shapeRendering="crispEdges" aria-hidden="true">
                <rect x="0" y="1" width="18" height="8" fill="none" stroke={ink} strokeWidth="1.5"/>
                <rect x="18" y="3" width="2.5" height="4" fill={ink}/>
                <rect x="2.5" y="3" width="13" height="4" fill={accent}/>
              </svg>
            </div>
          </div>
          <svg viewBox="0 0 276 34" className="w-full h-8" shapeRendering="crispEdges" aria-hidden="true">
            <line x1="6" y1="17" x2="270" y2="17" stroke={muted} strokeOpacity="0.28" strokeWidth="1" strokeDasharray="2 3"/>
            <g fill={ink}>
              <rect x="12" y="10" width="3" height="3"/>
              <rect x="17" y="8" width="3" height="3"/>
              <rect x="22" y="10" width="3" height="3"/>
              <rect x="14" y="15" width="9" height="6"/>
              <rect x="16" y="14" width="5" height="8"/>
            </g>
            <polyline points="34,17 62,17 70,17 75,9 81,25 87,5 93,23 99,17 118,17"
                      fill="none" stroke={ink} strokeWidth="1.8" strokeLinejoin="miter"/>
            <g fill={accent}>
              <rect x="130" y="9" width="6" height="3"/>
              <rect x="140" y="9" width="6" height="3"/>
              <rect x="127" y="12" width="22" height="4"/>
              <rect x="129" y="16" width="18" height="3"/>
              <rect x="132" y="19" width="12" height="3"/>
              <rect x="135" y="22" width="6" height="3"/>
              <rect x="137" y="25" width="2" height="2"/>
            </g>
            <rect x="131" y="12" width="2" height="2" fill="#FFFFFF" fillOpacity="0.85"/>
            <polyline points="158,17 177,17 183,23 189,5 195,25 201,9 206,17 242,17"
                      fill="none" stroke={ink} strokeWidth="1.8" strokeLinejoin="miter"/>
            <g fill={ink}>
              <rect x="251" y="10" width="3" height="3"/>
              <rect x="256" y="8" width="3" height="3"/>
              <rect x="261" y="10" width="3" height="3"/>
              <rect x="253" y="15" width="9" height="6"/>
              <rect x="255" y="14" width="5" height="8"/>
            </g>
          </svg>
        </div>
            <div className="text-center mb-3.5 relative">
              <div className="font-mono-pixel text-[23px] font-black tracking-[0.22em] leading-none">SULLYOS</div>
              <div className="font-serif-display italic text-[17px] font-bold -mt-2.5 tracking-wide" style={{ color: accent, textShadow: `0 1px 8px ${accent}33` }}>
                Feeding Receipt
              </div>
              <div className="flex items-center justify-center gap-2 font-mono-pixel text-[9.5px] tracking-[0.14em] mt-1 receipt-muted">
                <span>2026年11月打赏</span>
                <span>·</span>
                <span>NO.202611</span>
              </div>
            </div>
            <div className="border-t receipt-border mb-0.5"></div>
            <div className="border-t border-dashed receipt-border mb-3"></div>
            <div className="relative rounded-xl border receipt-border receipt-photo px-3 py-2.5 mb-3">
              <span className="absolute top-1 left-1.5 font-mono-pixel text-[8px] receipt-muted opacity-70">┌</span>
              <span className="absolute top-1 right-1.5 font-mono-pixel text-[8px] receipt-muted opacity-70">┐</span>
              <span className="absolute bottom-0.5 left-1.5 font-mono-pixel text-[8px] receipt-muted opacity-70">└</span>
              <span className="absolute bottom-0.5 right-1.5 font-mono-pixel text-[8px] receipt-muted opacity-70">┘</span>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col min-w-0">
                  <span className="font-mono-pixel text-[8.5px] uppercase tracking-[0.16em] receipt-muted">SPONSOR / 投喂人</span>
                  <span className="text-[15px] font-extrabold mt-0.5 break-all max-w-[140px] tracking-tight">{name}</span>
                  <div className="flex items-center gap-1 mt-1.5">
                    <span className="text-[9.5px] px-2 py-0.5 rounded-full font-mono-pixel font-bold"
                          style={{ background: accent + '28', color: accent, border: `1px solid ${accent}55` }}>
                      ★ 赛博精神股东
                    </span>
                  </div>
                </div>
                <div className="shrink-0 flex flex-col items-center">
                  {children}
                  <span className="font-mono-pixel text-[7.5px] tracking-wide receipt-muted mt-1 break-words text-center max-w-[122px]">
                    {caption}
                  </span>
                </div>
              </div>
            </div>
            <div className="font-mono-pixel text-[11px] space-y-1.5 py-2 border-y border-dashed receipt-border mb-2.5">
              <div className="flex items-baseline gap-1.5">
                <span className="shrink-0"><span className="receipt-muted mr-1">001</span>Sully黑猫冻干粮</span>
                <span className="flex-1 border-b border-dotted receipt-border mb-0.5"></span>
                <span className="shrink-0 receipt-muted">×1</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="shrink-0"><span className="receipt-muted mr-1">002</span>糯米机续命电力</span>
                <span className="flex-1 border-b border-dotted receipt-border mb-0.5"></span>
                <span className="shrink-0 receipt-muted">MAX</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="shrink-0"><span className="receipt-muted mr-1">003</span>精神股东永久席位</span>
                <span className="flex-1 border-b border-dotted receipt-border mb-0.5"></span>
                <span className="shrink-0 font-bold" style={{ color: accent }}>VIP</span>
              </div>
              <div className="flex items-baseline justify-between pt-1.5 mt-1 border-t receipt-border text-[10.5px]">
                <span className="font-bold tracking-wider">TOTAL 情绪价值</span>
                <span className="font-extrabold tracking-widest" style={{ color: accent }}>∞ 100% ♥</span>
              </div>
            </div>
            <div className="mb-3">
              <div className="flex items-center justify-between font-mono-pixel text-[8.5px] uppercase tracking-[0.16em] receipt-muted mb-1">
                <span>MEMO / 打赏备注</span>
                <span>{edited ? 'PERSONAL NOTE' : 'VERIFIED'}</span>
              </div>
              <div className="relative text-xs leading-relaxed px-3 py-2 rounded-lg receipt-memo border receipt-border whitespace-pre-wrap break-words">
                <span className="font-mono-pixel text-[10px] mr-1" style={{ color: accent }}>⌜</span>{memo || "未留附言"}<span className="font-mono-pixel text-[10px] ml-1" style={{ color: accent }}>⌝</span>
              </div>
            </div>
            <div className="relative border-y receipt-rule py-2.5 my-3 flex items-center justify-between gap-2">
              <div className="shrink-0 -my-1 -ml-1 flex items-center justify-center">
                <img src={cat} alt="Sully抱心墨镜黑猫"
                     className="w-[126px] h-[68px] object-contain shrink-0 sticker-cut-dark"
                     style={{ userSelect: 'none' }} />
              </div>
              <div className="flex-1 flex flex-col items-end text-right min-w-0">
                <div className="inline-flex items-center gap-1 font-mono-pixel text-[12px] font-black tracking-wider px-2.5 py-1 border receipt-rule"
                     style={{ background: accent + '1F' }}>
                  <span style={{ color: accent }}>♥</span>
                  <span>感谢您的投喂！</span>
                </div>
                <div className="font-mono-pixel text-[8.5px] tracking-[0.14em] mt-1.5 receipt-muted">
                  SIGNED BY <span className="font-bold" style={{ color: accent }}>SULLYOS</span>
                </div>
                <div className="font-mono-pixel text-[8px] tracking-widest receipt-muted opacity-75">
                  2026年11月打赏
                </div>
              </div>
            </div>
        <div className="pt-1">
          <img src={barcodes[tone]} alt="" className="mx-auto max-w-full w-[270px] h-auto" />
          <div className="flex justify-between items-center font-mono-pixel text-[8px] tracking-[0.16em] mt-0.5 opacity-75" style={{ color: muted }}>
            <span>SULLYOS.APP</span>
            <span>FEEDING CERT</span>
            <span>VALID ∞</span>
          </div>
        </div>
          </div>
          <div className="receipt-tear"></div>
        </div>);
}
