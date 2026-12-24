import BeautyConfirmDialog from '../share/BeautyConfirmDialog';
import {readCssAttribution,stampBeautyCss} from '../../utils/beautyCssAttribution';
import BeautyPresetPreview from '../share/BeautyPresetPreview';
import {WHITEBOX_AI_PROMPT as AI_PROMPT} from '../../utils/chatWhitebox';
import {portableCssImages} from '../../utils/cssImageAssets';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowsOutSimple, CursorClick, MagnifyingGlass } from '@phosphor-icons/react';
import { DB } from '../../utils/db';
import { applyWhiteboxPresets, migrateLegacyWhiteboxPresets, WHITEBOX_PRESETS } from '../../utils/legacyWhiteboxPresets';
import { useOS } from '../../context/OSContext';
import { shareOrDownloadFile } from '../../utils/shareExport';
import { stripImageMetadataInText } from '../../utils/imageMetadata';
import { readShareText } from '../../utils/pngShare';
import { confirmImportedCss } from '../../utils/importedCssGate';
import { FileOrImageImport } from '../share/FileOrImageImport';
import { CssCodeExpandModal } from './CssCodeEditor';
import { useElementPick } from '../../utils/elementPickSession';

// 聊天「白框」自定义 CSS 编辑器（Appearance 全局默认 与 单角色定制 共用）。
// 选择器钩子覆盖顶栏、输入栏、整屏背景与普通消息布局；完整清单见下方 AI_PROMPT。

// 丢给别的 AI 的提示词（让它按想要的风格生成整段 CSS）。
type Preset = { name: string; code: string; swatch?: string };

// 从一段 CSS 里尽力抠出 .sully-chat-header 的背景值，给「我的预设」生成缩略色块（抠不到则用中性灰）。
const extractSwatch = (code: string): string => {
    const block = code.match(/\.sully-chat-header\s*\{([^}]*)\}/);
    const body = block ? block[1] : code;
    const m = body.match(/background(?:-color)?\s*:\s*([^;!]+)/i);
    const val = m ? m[1].trim() : '';
    return val && !/url\(/i.test(val) ? val : '#e2e8f0';
};

// 内置完整风格（点击=替换文本框、立刻生效）。
const PRESETS: Preset[] = [
    {
        name: '奶油少女',
        swatch: 'linear-gradient(135deg,#ffe3ef,#fff2e2 55%,#f1e7ff)',
        code: `/* 奶油少女 */
.sully-chat-header{
  background:linear-gradient(135deg,#ffe3ef,#fff2e2 55%,#f1e7ff)!important;
  border-bottom:none!important;
  box-shadow:0 6px 18px rgba(214,160,180,.18);
  border-radius:0 0 22px 22px;
}
.sully-chat-name{color:#c2587f!important;}
.sully-chat-avatar{border:2px solid #ffb8d4!important;box-shadow:0 0 0 4px rgba(255,184,212,.25)!important;}
.sully-chat-buffs button{background:#fff0f6!important;color:#d6478b!important;border-color:#ffc6df!important;}
.sully-chat-trigger{color:#e86aa6!important;}
.sully-chat-token{background:#fff0f6!important;color:#c76aa0!important;border-color:#ffd4e6!important;}`,
    },
    {
        name: '霓虹夜',
        swatch: 'radial-gradient(circle at 30% 30%,#3b1d63,#0e0b1e 75%)',
        code: `/* 霓虹夜 */
.sully-chat-header{
  background:#0e0b1e!important;
  border-bottom:1px solid rgba(168,85,247,.45)!important;
  box-shadow:0 0 26px rgba(168,85,247,.3);
}
.sully-chat-name{color:#e9d5ff!important;text-shadow:0 0 10px rgba(192,132,252,.9);}
.sully-chat-status{color:#a78bfa!important;}
.sully-chat-back,.sully-chat-trigger{color:#67e8f9!important;}
.sully-chat-avatar{border:2px solid #67e8f9!important;box-shadow:0 0 12px rgba(103,232,249,.6)!important;}
.sully-chat-buffs button{background:rgba(103,232,249,.12)!important;color:#a5f3fc!important;border-color:rgba(103,232,249,.4)!important;}
.sully-chat-token{background:rgba(168,85,247,.15)!important;color:#d8b4fe!important;border-color:rgba(168,85,247,.4)!important;}`,
    },
    {
        name: '薄荷奶绿',
        swatch: 'linear-gradient(135deg,#e3f9ee,#f0fff4 60%,#e0f5ff)',
        code: `/* 薄荷奶绿 */
.sully-chat-header{
  background:linear-gradient(135deg,#e3f9ee,#f0fff4 60%,#e0f5ff)!important;
  border-bottom:none!important;
  box-shadow:0 6px 16px rgba(120,190,160,.16);
  border-radius:0 0 20px 20px;
}
.sully-chat-name{color:#2f8f6b!important;}
.sully-chat-avatar{border:2px solid #8fe0bf!important;box-shadow:0 0 0 4px rgba(143,224,191,.25)!important;}
.sully-chat-buffs button{background:#e7faf0!important;color:#22936a!important;border-color:#abe6cd!important;}
.sully-chat-trigger{color:#2bb088!important;}
.sully-chat-token{background:#e7faf0!important;color:#3a9b76!important;border-color:#bdebd6!important;}`,
    },
    {
        name: '暮光紫',
        swatch: 'linear-gradient(135deg,#3b2a63,#5a3f86 55%,#7e5aa6)',
        code: `/* 暮光紫 */
.sully-chat-header{
  background:linear-gradient(135deg,#3b2a63,#5a3f86 55%,#7e5aa6)!important;
  border-bottom:none!important;
  box-shadow:0 8px 22px rgba(80,50,130,.3);
  border-radius:0 0 18px 18px;
}
.sully-chat-name{color:#fce7ff!important;}
.sully-chat-status{color:#d6bcfa!important;}
.sully-chat-back,.sully-chat-trigger{color:#f5d0fe!important;}
.sully-chat-avatar{border:2px solid rgba(255,255,255,.7)!important;box-shadow:0 4px 14px rgba(0,0,0,.3)!important;}
.sully-chat-buffs button{background:rgba(255,255,255,.16)!important;color:#fbe8ff!important;border-color:rgba(255,255,255,.3)!important;}
.sully-chat-token{background:rgba(255,255,255,.14)!important;color:#f0e0ff!important;border-color:rgba(255,255,255,.25)!important;}`,
    },
    {
        name: '极简白',
        swatch: 'linear-gradient(135deg,#ffffff,#f3f4f6)',
        code: `/* 极简白 */
.sully-chat-header{background:#ffffff!important;border-bottom:1px solid #eef1f5!important;box-shadow:none!important;}
.sully-chat-name{color:#1f2937!important;}
.sully-chat-avatar{border:1.5px solid #e5e7eb!important;}
.sully-chat-buffs button{background:#f5f6f8!important;color:#6b7280!important;border-color:#e5e7eb!important;}
.sully-chat-trigger{color:#6366f1!important;}
.sully-chat-token{background:#f5f6f8!important;color:#9ca3af!important;border-color:#e5e7eb!important;}`,
    },
    {
        name: '淡紫毛绒',
        swatch: 'radial-gradient(150% 120% at 50% -30%,#ddc9ff,#c9b2f4 45%,#bda0ee)',
        code: `/* ===== 淡紫毛绒 · 温柔风 ===== */
.sully-chat-root{
  background:
    radial-gradient(120% 80% at 18% 0%, #f4ecff 0%, transparent 58%),
    radial-gradient(120% 80% at 92% 8%, #ffe9f7 0%, transparent 52%),
    linear-gradient(180deg, #efe6ff 0%, #f6f1ff 48%, #fcf9ff 100%) !important;
}
.sully-chat-header{
  overflow:visible !important;
  background:radial-gradient(150% 120% at 50% -30%, #ddc9ff 0%, #c9b2f4 45%, #bda0ee 100%) !important;
  border:none !important;
  border-radius:0 0 24px 24px !important;
  box-shadow:inset 0 2px 6px rgba(255,255,255,.6), inset 0 -10px 20px rgba(150,108,222,.35), 0 10px 26px rgba(178,142,236,.4) !important;
}
.sully-chat-header::before{
  content:"" !important;position:absolute !important;
  top:calc(var(--chrome-top, var(--safe-top, 0px)) + 4px) !important;right:14px !important;
  width:60px !important;height:60px !important;border-radius:50% !important;
  background:radial-gradient(circle, rgba(255,255,255,.55) 0%, transparent 70%) !important;
  filter:blur(2px) !important;pointer-events:none !important;
}
.sully-chat-back{
  color:#8a6bc4 !important;background:rgba(255,255,255,.65) !important;border-radius:50% !important;
  box-shadow:inset 0 1px 2px rgba(255,255,255,.9), 0 2px 6px rgba(160,120,220,.35) !important;
}
.sully-chat-avatar{
  width:46px !important;height:46px !important;border-radius:50% !important;border:3px solid #fff !important;
  box-shadow:0 0 0 3px rgba(220,200,255,.75), 0 0 16px 3px rgba(200,160,245,.6), 0 4px 10px rgba(160,120,220,.45) !important;
  animation:sully-float 4.5s ease-in-out infinite !important;
}
@keyframes sully-float{0%,100%{transform:translateY(0);}50%{transform:translateY(-2.5px);}}
.sully-chat-name{color:#fff !important;font-weight:700 !important;letter-spacing:.5px !important;text-shadow:0 1px 4px rgba(135,95,205,.55), 0 0 10px rgba(255,255,255,.4) !important;}
.sully-chat-name::after{content:" ✦" !important;color:#fff3ff !important;font-size:.8em !important;text-shadow:0 0 6px rgba(255,255,255,.8) !important;}
.sully-chat-status{color:#f3ebff !important;font-size:.72rem !important;text-shadow:0 1px 2px rgba(130,90,200,.4) !important;}
.sully-chat-buffs button{
  background:rgba(255,255,255,.62) !important;color:#7a5bb0 !important;border:1.5px solid rgba(255,255,255,.85) !important;
  border-radius:999px !important;font-weight:600 !important;padding:2px 10px !important;
  box-shadow:0 2px 6px rgba(180,140,230,.3), inset 0 1px 2px rgba(255,255,255,.85) !important;backdrop-filter:blur(4px) !important;
}
.sully-chat-token{color:#8a6bc4 !important;background:rgba(255,255,255,.5) !important;border-radius:999px !important;padding:1px 8px !important;font-size:.66rem !important;box-shadow:inset 0 1px 2px rgba(255,255,255,.8) !important;}
.sully-chat-trigger{
  color:#fff !important;background:radial-gradient(circle at 35% 30%, #d9b8ff, #b98cf0) !important;border-radius:50% !important;
  box-shadow:0 0 0 2px rgba(255,255,255,.6), 0 0 14px 2px rgba(200,150,250,.7), 0 3px 8px rgba(150,100,210,.45) !important;
  animation:sully-breathe 3.2s ease-in-out infinite !important;
}
@keyframes sully-breathe{0%,100%{box-shadow:0 0 0 2px rgba(255,255,255,.6), 0 0 12px 2px rgba(200,150,250,.55), 0 3px 8px rgba(150,100,210,.45);}50%{box-shadow:0 0 0 2px rgba(255,255,255,.7), 0 0 20px 5px rgba(210,165,255,.85), 0 3px 8px rgba(150,100,210,.45);}}
.sully-chat-inputbar{
  background:linear-gradient(180deg, rgba(255,255,255,.85), rgba(245,238,255,.92)) !important;border:1.5px solid rgba(255,255,255,.9) !important;
  border-radius:22px 22px 0 0 !important;box-shadow:inset 0 2px 5px rgba(255,255,255,.9), 0 -6px 18px rgba(180,140,230,.28) !important;backdrop-filter:blur(8px) !important;
}`,
    },
    {
        name: '和风温泉',
        swatch: 'linear-gradient(165deg,#ffe3c4,#ffd0b0 38%,#ffb9ad 62%,#f7a9b0 84%,#ef9bb0)',
        code: `/* ===== 和风温泉・晨光汤屋 ===== */
.sully-chat-root{background:linear-gradient(180deg,#fdf3e7 0%, #fbe9da 45%, #f6e4ea 100%) !important;}
.sully-chat-header{
  overflow:visible !important;border-bottom:none !important;box-shadow:0 .3rem .9rem rgba(180,120,110,.28) !important;
  background:
    radial-gradient(circle at 100% 50%, transparent 62%, rgba(122,74,68,.07) 63% 70%, transparent 71%) 0 0 / 1.1rem 1.9rem,
    radial-gradient(circle at 0 50%,   transparent 62%, rgba(122,74,68,.07) 63% 70%, transparent 71%) .55rem -.95rem / 1.1rem 1.9rem,
    linear-gradient(165deg,#ffe3c4 0%, #ffd0b0 38%, #ffb9ad 62%, #f7a9b0 84%, #ef9bb0 100%) !important;
}
.sully-chat-header::before{
  content:"";position:absolute;left:.6rem;right:.6rem;top:calc(var(--chrome-top, var(--safe-top, 0px)) + .1rem);height:2.6rem;pointer-events:none;z-index:0;
  background:
    radial-gradient(42% 60% at 22% 80%, rgba(255,255,255,.55), transparent 70%),
    radial-gradient(36% 55% at 52% 85%, rgba(255,255,255,.48), transparent 70%),
    radial-gradient(34% 50% at 80% 82%, rgba(255,255,255,.42), transparent 70%);
  filter:blur(3px);opacity:0;animation:sully-steam 7s ease-in-out infinite;
}
.sully-chat-header::after{
  content:"";position:absolute;left:0;right:0;bottom:-.55rem;height:1rem;pointer-events:none;z-index:2;
  background-image:
    radial-gradient(circle at .5rem .62rem, rgba(246,178,107,.98) 0 .3rem, rgba(212,96,74,.98) .3rem .34rem, transparent .36rem),
    linear-gradient(rgba(160,100,90,.6), rgba(160,100,90,.6));
  background-size:1.5rem 100%, 100% .07rem;background-position:0 0, 0 .18rem;background-repeat:repeat-x, repeat-x;
  filter:drop-shadow(0 .15rem .25rem rgba(212,96,74,.4));
}
.sully-chat-back{color:#7d4a44 !important;background:rgba(255,255,255,.5) !important;border:.08rem solid rgba(122,74,68,.3) !important;border-radius:50% !important;box-shadow:inset 0 0 .35rem rgba(255,255,255,.6), 0 .1rem .25rem rgba(180,120,110,.25) !important;}
.sully-chat-avatar{width:2.6rem !important;height:2.6rem !important;border-radius:50% !important;border:.12rem solid #fff7ee !important;object-fit:cover !important;box-shadow:0 0 0 .16rem rgba(212,96,74,.55), 0 0 .8rem rgba(246,178,107,.7), inset 0 0 .4rem rgba(0,0,0,.18) !important;}
.sully-chat-name{position:relative;z-index:1;color:#5a3243 !important;font-weight:700 !important;letter-spacing:.06em !important;text-shadow:0 .06rem 0 rgba(255,255,255,.5) !important;}
.sully-chat-status{position:relative;z-index:1;color:#3f8f6a !important;font-size:.66rem !important;letter-spacing:.04em !important;}
.sully-chat-status::before{content:"";display:inline-block;width:.42rem;height:.42rem;margin-right:.3rem;border-radius:50%;vertical-align:middle;background:#5cc486;box-shadow:0 0 .35rem rgba(92,196,134,.85);animation:sully-pulse 2.6s ease-in-out infinite;}
.sully-chat-buffs{gap:.3rem !important;position:relative;z-index:1;}
.sully-chat-buffs button{background:linear-gradient(#ffffff, #fdeede) !important;color:#8a4a44 !important;border:.07rem solid rgba(122,74,68,.4) !important;border-radius:.7rem !important;font-size:.66rem !important;font-weight:600 !important;letter-spacing:.02em !important;padding:.16rem .5rem !important;box-shadow:0 .1rem .25rem rgba(180,120,110,.3), inset 0 .05rem 0 rgba(255,255,255,.8) !important;}
.sully-chat-token{color:#6a3d38 !important;background:linear-gradient(#ffffff, #fbeede) !important;border:.06rem solid rgba(122,74,68,.35) !important;border-radius:.5rem !important;font-size:.62rem !important;letter-spacing:.02em !important;box-shadow:0 .1rem .25rem rgba(180,120,110,.28) !important;}
.sully-chat-trigger{color:#fff5e8 !important;background:radial-gradient(circle at 30% 30%, #f6b26b, #e0664a 72%) !important;border:.1rem solid rgba(255,255,255,.7) !important;border-radius:50% !important;animation:sully-ember 3.2s ease-in-out infinite;}
.sully-chat-inputbar{background:linear-gradient(180deg,#fff6ea,#ffece0) !important;border-top:.12rem solid rgba(212,96,74,.4) !important;border-radius:.9rem .9rem 0 0 !important;box-shadow:0 -.3rem .7rem rgba(180,120,110,.22), inset 0 .08rem 0 rgba(255,255,255,.7) !important;}
@keyframes sully-steam{0%{opacity:0;transform:translateY(.4rem) scaleY(.9);}50%{opacity:.5;}100%{opacity:0;transform:translateY(-.5rem) scaleY(1.12);}}
@keyframes sully-pulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:.5;transform:scale(.82);}}
@keyframes sully-ember{0%,100%{box-shadow:0 0 .5rem rgba(224,102,74,.6), inset 0 .1rem .2rem rgba(255,255,255,.35);}50%{box-shadow:0 0 .9rem rgba(246,178,107,.95), inset 0 .1rem .2rem rgba(255,255,255,.4);}}`,
    },
];

// 导出码：SULLYCSS1: + base64(utf8(JSON))，方便整段复制分享/换机带走。
const encodePresets = async (list: Preset[]): Promise<string> => 'SULLYCSS1:' + btoa(unescape(encodeURIComponent(await stripImageMetadataInText(JSON.stringify(list)))));
const decodePresets = (code: string): Preset[] => {
    const body = code.trim().replace(/^SULLYCSS1:/, '');
    const json = decodeURIComponent(escape(atob(body)));
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr.filter((p: any) => p && typeof p.name === 'string' && typeof p.code === 'string') : [];
};

const copyText = async (text: string): Promise<boolean> => {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
    try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
    } catch { return false; }
};

const ChromeCssEditor: React.FC<{ value: string; onChange: (css: string) => void; onSelectPreset?: (css: string) => Promise<void> }> = ({ value, onChange, onSelectPreset }) => {
    const [exportMode,setExportMode]=useState<'current'|'batch'|null>(null);
    const [exportCredit,setExportCredit]=useState(()=>{try{return JSON.parse(localStorage.getItem('sully-beauty-author-defaults-v1')||'{}').credit||'';}catch{return '';}});
    const [exportNotice,setExportNotice]=useState('');
    const signedCss=(css:string,name:string)=>{const old=readCssAttribution(css);if(old?.allowRedistribute===false)throw Error('作者禁止二次传播');return stampBeautyCss(css,old||{name,credit:exportCredit,category:'whitebox'});};
    const [copied, setCopied] = useState(false);
    const [custom, setCustom] = useState<Preset[]>([]);
    const [pendingDeletePreset, setPendingDeletePreset] = useState<Preset | null>(null);
    const [pendingApply, setPendingApply] = useState<Preset | null>(null);
    const [confirmClearOpen, setConfirmClearOpen] = useState(false);
    const presetImageRef = useRef<HTMLInputElement>(null);
    const { addToast } = useOS();
    // 起名和粘贴导出码用就地展开的一行输入框，不用原生 prompt（iOS 全屏 PWA 里会打断操作、也不跟主题）
    const [inlineInput, setInlineInput] = useState<null | { kind: 'save' | 'import'; text: string }>(null);
    const [previewOpen,setPreviewOpen]=useState(false);
    const [expandState, setExpandState] = useState<{ open: boolean; focusSearch: boolean; afterPick?: boolean }>({ open: false, focusSearch: false });
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const pickElement = useElementPick({
        editor: 'whitebox', field: 'chrome-css', value, onChange, textarea: textareaRef,
        expand: inserted => setExpandState({ open: true, focusSearch: false, afterPick: inserted }),
    });
    const expandTriggerRef = useRef<HTMLButtonElement | null>(null);
    const expandSelectionRef = useRef<[number, number] | null>(null);
    const hasEmbeddedImages = value.includes('data:image/');
    const openExpanded = (focusSearch: boolean, button: HTMLButtonElement | null) => {
        expandTriggerRef.current = button;
        if (hasEmbeddedImages) expandSelectionRef.current = null;
        setExpandState({ open: true, focusSearch });
    };
    const closeExpanded = useCallback((selection?: [number, number]) => {
        setExpandState({ open: false, focusSearch: false });
        if (selection && !hasEmbeddedImages) expandSelectionRef.current = selection;
        expandTriggerRef.current?.focus({ preventScroll: true });
    }, [hasEmbeddedImages]);
    const previewPack=React.useMemo(()=>({format:'sullyos-chat-decoration',version:1,name:'白框预览',parts:{css:value}}),[value]);

    useEffect(() => {
        let alive = true;
        migrateLegacyWhiteboxPresets(DB).then((list) => { if (alive) setCustom(list); })
            .catch(error => {
                console.warn('[ChromeCss] 白框收藏读取失败', error);
                if (alive) addToast('白框收藏读取失败，原数据已保留', 'error');
            });
        return () => { alive = false; };
    }, []);

    const saving = useRef(false);
    const commitCustom = async (next: Preset[]) => {
        if (saving.current) throw Error('正在保存白框收藏，请稍后再试');
        saving.current = true;
        try {
            const latest = await migrateLegacyWhiteboxPresets(DB);
            if (JSON.stringify(latest) !== JSON.stringify(custom)) {
                setCustom(latest);
                throw Error('白框收藏已变化，已刷新列表，请重试');
            }
            await DB.saveAssetRaw(WHITEBOX_PRESETS, next);
            setCustom(next);
        } finally { saving.current = false; }
    };

    const handleCopyPrompt = async () => {
        if (await copyText(AI_PROMPT)) { setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    };
    const handleSavePreset = () => {
        if (!value.trim()) return;
        setInlineInput({ kind: 'save', text: '我的预设' });
    };
    const submitInlineInput = () => {
        if (!inlineInput) return;
        const text = inlineInput.text.trim();
        setInlineInput(null);
        if (!text) return;
        if (inlineInput.kind === 'save') {
            void commitCustom(applyWhiteboxPresets(custom, [{ name: text, code: value }]))
                .catch(error => addToast(error?.message || '白框收藏保存失败', 'error'));
        }
        else importPresetCode(text);
    };
    const handleDeletePreset = (preset: Preset) => setPendingDeletePreset(preset);
    const applyPreset = (presetName: string, targetCss: string) => {
        if (value.trim() && value.trim() !== targetCss.trim()) {
            setPendingApply({ name: presetName, code: targetCss });
            return;
        }
        if (onSelectPreset) void onSelectPreset(targetCss).catch(error => addToast(error?.message || '白框应用失败', 'error'));
        else onChange(targetCss);
    };

    const handleTxtImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            const css = (await readShareText(file, 'chrome-css')).replace(/^\uFEFF/, '');
            if (!css.trim()) {
                addToast('TXT 文件内容为空。', 'error');
                return;
            }
            await confirmImportedCss([{ category: 'whitebox', css }]);
            await (onSelectPreset ?? onChange)(css);
        } catch (error: any) {
            addToast(error?.message || '样式导入失败，请确认文件可以正常读取。', error?.name === 'AbortError' ? 'info' : 'error');
        } finally {
            event.target.value = '';
        }
    };

    const handleTxtExport = () => setExportMode('current');
    const handleExport = () => setExportMode('batch');
    const confirmShare=async()=>{
        if(exportMode==='batch'){
            const list=await Promise.all(custom.map(async item=>({...item,code:signedCss(await portableCssImages(item.code),item.name)})));
            if(!await copyText(await encodePresets(list)))throw Error('复制失败，请重试');
            setExportNotice(`已复制 ${list.length} 套带署名的预设`);
        }else{
            const content=signedCss(await portableCssImages(value),'白框样式');const author=readCssAttribution(content)!.credit;
            await shareOrDownloadFile({card:{kind:'chrome-css',title:'白框样式',author},content,fileName:'sullyos-whitebox.css',mimeType:'text/css;charset=utf-8',shareTitle:'SullyOS·糯米机 白框样式'});
        }
    };
    const handleImport = () => setInlineInput({ kind: 'import', text: '' });
    const importPresetCode = (code: string) => {
        let incoming: Preset[] = [];
        try { incoming = decodePresets(code); } catch { addToast('导出码无法识别，请确认完整粘贴。', 'error'); return; }
        if (!incoming.length) { addToast('未解析到有效预设。', 'error'); return; }
        void confirmImportedCss(incoming.map(item => ({ category: 'whitebox', css: item.code })))
            .then(() => commitCustom(applyWhiteboxPresets(custom, incoming)))
            .then(() => addToast(`已导入 ${incoming.length} 套预设。`, 'success'))
            .catch(error => addToast(error?.message || '白框收藏导入失败', error?.name === 'AbortError' ? 'info' : 'error'));
    };

    const cardCls = 'group relative h-14 w-[78px] shrink-0 overflow-hidden rounded-xl border border-black/5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md active:scale-95';
    const cardLabelCls = 'absolute inset-x-0 bottom-0 truncate px-1.5 py-1 text-[10px] font-bold text-white';

    return (
        <div className="space-y-4">
            {exportNotice&&<p role="status">{exportNotice}</p>}
            {exportMode&&<BeautyConfirmDialog title="带上作者署名" confirm={exportMode==='batch'?'复制预设':'分享 CSS'} onClose={()=>setExportMode(null)} onConfirm={confirmShare}><p>已有署名会原样保留。为没有署名的样式填写作者名称。</p><label>作者署名<input maxLength={60} value={exportCredit} onChange={e=>setExportCredit(e.target.value)}/></label></BeautyConfirmDialog>}
            {pendingDeletePreset && (
                <BeautyConfirmDialog
                    title={`删除预设「${pendingDeletePreset.name}」？`}
                    confirm="删除"
                    danger
                    onClose={() => setPendingDeletePreset(null)}
                    onConfirm={async () => {
                        await commitCustom(custom.filter((p) => p !== pendingDeletePreset));
                    }}
                >
                    <p>删除后无法从「我的预设」恢复。</p>
                </BeautyConfirmDialog>
            )}
            {pendingApply && (
                <BeautyConfirmDialog
                    title={`套用「${pendingApply.name}」覆盖当前 CSS？`}
                    confirm="覆盖套用"
                    onClose={() => setPendingApply(null)}
                    onConfirm={async () => {
                        await (onSelectPreset ?? onChange)(pendingApply.code);
                    }}
                >
                    <p>{onSelectPreset?'将使用此白框的样式。未设置的气泡、头像位置和时间戳会恢复默认。':'当前编辑器中的白框 CSS 将被此预设替换。'}</p>
                </BeautyConfirmDialog>
            )}
            {confirmClearOpen && (
                <BeautyConfirmDialog
                    title="清空当前白框 CSS？"
                    confirm="清空"
                    danger
                    onClose={() => setConfirmClearOpen(false)}
                    onConfirm={async () => {
                        onChange('');
                    }}
                >
                    <p>编辑器里当前的白框 CSS 代码将被清空。</p>
                </BeautyConfirmDialog>
            )}

            <details className="mb-4 text-slate-600" onToggle={event=>setPreviewOpen(event.currentTarget.open)}><summary className="cursor-pointer text-sm text-slate-600 py-2">预览完整聊天 · 虚构示例</summary>{previewOpen&&<BeautyPresetPreview data={previewPack}/>}</details>
            {/* 需要灵感：复制提示词给 AI */}
            <button onClick={handleCopyPrompt}
                className="flex w-full items-center gap-2.5 rounded-2xl border border-primary/20 bg-primary/5 px-3.5 py-3 text-left transition-all hover:bg-primary/10 active:scale-[0.99]">
                <span className="text-lg leading-none">{copied ? '✓' : '🪄'}</span>
                <span className="min-w-0">
                    <span className="block text-[12px] font-bold text-primary">{copied ? '已复制，可发送给任意 AI' : '让 AI 编写样式'}</span>
                    <span className="block text-xs leading-snug text-slate-500">复制提示词 → 发送给任意 AI 并说明想要的风格 → 将生成的 CSS 粘贴到下方</span>
                </span>
            </button>

            {/* 内置风格：缩略色块卡片 */}
            <div>
                <div className="mb-2 text-xs font-bold text-slate-500">内置风格 <span className="font-normal text-slate-500">· 点击套用</span></div>
                <div className="flex flex-wrap gap-2">
                    {PRESETS.map((p) => (
                        <button key={p.name} onClick={() => applyPreset(p.name, p.code)} title={p.name} className={cardCls}>
                            <span className="absolute inset-0" style={{ background: p.swatch }} />
                            <span className={cardLabelCls} style={{ background: 'linear-gradient(to top, rgba(0,0,0,.5), transparent)' }}>{p.name}</span>
                        </button>
                    ))}
                </div>
            </div>

            {/* 我的预设：全角色通用，存 IndexedDB（随备份走），可导入导出 */}
            <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-xs font-bold text-slate-500">我的预设 <span className="font-normal text-slate-500">· 全角色通用</span></span>
                    <div className="flex items-center">
                        <input ref={presetImageRef} type="file" accept=".png,.txt,image/png,text/plain" hidden onChange={async event => {
                            const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
                            try { importPresetCode(await readShareText(file, 'chrome-presets')); }
                            catch (error: any) { addToast(error?.message || '预设导入失败', 'error'); }
                        }} />
                        <button onClick={() => presetImageRef.current?.click()} className="rounded-md px-1.5 py-1 text-xs font-semibold text-primary-text hover:bg-primary/10 disabled:text-slate-300 disabled:hover:bg-transparent">图片导入</button>
                        <button disabled={!custom.length} onClick={async () => {
                            try { await shareOrDownloadFile({ content: await encodePresets(custom), fileName: '白框预设集.txt', mimeType: 'text/plain', card: { kind: 'chrome-presets', title: '白框预设集' } }); }
                            catch (error: any) { addToast(error?.message || '预设导出失败', 'error'); }
                        }} className="rounded-md px-1.5 py-1 text-xs font-semibold text-primary-text hover:bg-primary/10 disabled:text-slate-300 disabled:hover:bg-transparent">图片分享</button>
                        <button onClick={handleImport} className="rounded-md px-1.5 py-1 text-xs font-semibold text-primary-text hover:bg-primary/10 disabled:text-slate-300 disabled:hover:bg-transparent">导入</button>
                        <button onClick={handleExport} disabled={!custom.length} className="rounded-md px-1.5 py-1 text-xs font-semibold text-primary-text hover:bg-primary/10 disabled:text-slate-300 disabled:hover:bg-transparent">导出</button>
                    </div>
                </div>
                <div className="flex flex-wrap gap-2">
                    {custom.map((p, index) => (
                        <div key={index + ':' + p.name} className={cardCls}>
                            <button onClick={() => applyPreset(p.name, p.code)} title={p.name} className="absolute inset-0">
                                <span className="absolute inset-0" style={{ background: extractSwatch(p.code) }} />
                                <span className={cardLabelCls} style={{ background: 'linear-gradient(to top, rgba(0,0,0,.5), transparent)' }}>{p.name}</span>
                            </button>
                            <button onClick={() => handleDeletePreset(p)} title="删除"
                                className="before:absolute before:-right-1 before:-top-1 before:-left-5 before:-bottom-5 before:content-[''] absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/45 text-[10px] leading-none text-white opacity-80 hover:bg-rose-500">×</button>
                        </div>
                    ))}
                    {/* 保存当前为预设 */}
                    <button onClick={handleSavePreset} disabled={!value.trim()} title={value.trim() ? '把当前 CSS 存为预设' : '请先编写 CSS'}
                        className={`flex h-14 w-[78px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed text-xs font-bold transition-all active:scale-95 ${value.trim() ? 'border-primary/40 text-primary-text hover:bg-primary/5' : 'border-slate-200 text-slate-300'}`}>
                        <span className="text-lg leading-none">＋</span>保存当前
                    </button>
                </div>
                {inlineInput && (
                    <div className="mt-2 flex items-center gap-1.5">
                        <input
                            autoFocus
                            value={inlineInput.text}
                            onChange={(e) => setInlineInput({ ...inlineInput, text: e.target.value })}
                            onKeyDown={(e) => { if (e.key === 'Enter') submitInlineInput(); else if (e.key === 'Escape') setInlineInput(null); }}
                            placeholder={inlineInput.kind === 'save' ? '预设名称（所有角色通用）' : '粘贴预设导出码'}
                            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-base text-slate-800 placeholder:text-slate-400 outline-none focus:border-primary/50"
                        />
                        <button onClick={submitInlineInput} className="shrink-0 rounded-xl bg-primary-fill px-3 py-1.5 text-xs font-semibold text-on-primary">{inlineInput.kind === 'save' ? '保存' : '导入'}</button>
                        <button onClick={() => setInlineInput(null)} className="shrink-0 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">取消</button>
                    </div>
                )}
            </div>

            {/* CSS 代码区 */}
            <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-500">CSS 代码 <span className="font-normal text-slate-500">· 可手动修改 / 粘贴</span></span>
                    <div className="flex flex-wrap items-center gap-1">
                        {pickElement && <button
                            type="button"
                            disabled={pickElement.loading}
                            onClick={() => pickElement.start(false)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                        >
                            <CursorClick size={14} aria-hidden="true" />
                            <span>选择元素</span>
                        </button>}
                        <button
                            type="button"
                            onClick={(e) => openExpanded(true, e.currentTarget)}
                            aria-label="搜索白框 CSS"
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                        >
                            <MagnifyingGlass size={12} aria-hidden="true" />
                            <span>搜索</span>
                        </button>
                        <button
                            type="button"
                            onClick={(e) => openExpanded(false, e.currentTarget)}
                            aria-label="放大编辑白框 CSS"
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                        >
                            <ArrowsOutSimple size={12} aria-hidden="true" />
                            <span>放大</span>
                        </button>
                        <FileOrImageImport onChange={handleTxtImport} className="rounded-lg px-2 py-1 text-xs font-semibold text-primary-text hover:bg-primary/10" />
                        <button onClick={handleTxtExport} disabled={!value.trim()} className={`rounded-lg px-2 py-1 text-xs font-semibold ${value.trim() ? 'text-primary-text hover:bg-primary/10' : 'text-slate-300'}`}>导出分享</button>
                        {value && <button onClick={() => setConfirmClearOpen(true)} className="relative before:absolute before:-inset-x-1 before:-top-1 before:-bottom-2 before:content-[''] rounded-lg px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50">清空</button>}
                    </div>
                </div>
                <textarea
                    ref={textareaRef}
                    value={value}
                    onSelect={(e) => {
                        if (!hasEmbeddedImages) expandSelectionRef.current = [e.currentTarget.selectionStart, e.currentTarget.selectionEnd];
                    }}
                    onChange={(e) => {
                        if (!hasEmbeddedImages) expandSelectionRef.current = [e.target.selectionStart, e.target.selectionEnd];
                        onChange(e.target.value);
                    }}
                    placeholder={'/* 点击上方任一样式，或在此编写 / 粘贴 CSS */\n.sully-chat-header{\n  background: linear-gradient(135deg,#ffe3ef,#f1e7ff) !important;\n  border-bottom: none !important;\n}'}
                    spellCheck={false}
                    rows={8}
                    className="w-full resize-y rounded-2xl border border-slate-700 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-200 outline-none focus:border-primary/50 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                />
                <div className="mt-1.5 text-xs leading-relaxed text-slate-500">
                    可用选择器：<code className="rounded bg-slate-100 px-1 text-slate-600">.sully-chat-header / -avatar / -name / -buffs / -token / -trigger / -back / -status / -time-divider / -timestamp / -inputbar / -panel / -root</code>
                </div>
                <div className="mt-1 text-xs leading-relaxed text-slate-500">
                    日程修改动效：<code className="rounded bg-slate-100 px-1 text-slate-600">.sully-schedule-change / -head / -mark / -kicker / -list / -row / -time / -before / -arrow / -after / -shine</code>
                </div>
                <CssCodeExpandModal
                    open={expandState.open}
                    value={value}
                    onChange={onChange}
                    onClose={closeExpanded}
                    title="白框 CSS"
                    placeholder={'/* 点击上方任一样式，或在此编写 / 粘贴 CSS */\n.sully-chat-header{\n  background: linear-gradient(135deg,#ffe3ef,#f1e7ff) !important;\n  border-bottom: none !important;\n}'}
                    tone="dark"
                    focusSearchOnOpen={expandState.focusSearch}
                    initialSelection={expandState.afterPick ? 'last-rule' : hasEmbeddedImages ? null : expandSelectionRef.current}
                    pickElement={pickElement}
                />
            </div>
        </div>
    );
};

export default ChromeCssEditor;
