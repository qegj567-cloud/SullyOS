/**
 * 麦当劳点餐桥
 *
 * 职责:
 * 1. 从消息历史推导「麦请求」是否处于激活态
 * 2. 小程序打开时, 给主 systemPrompt 追加实时快照和协同规则
 * 3. 推荐加购工具的定义, 以及按商品名校准推荐项的编码
 *
 * 不负责工具循环本身, 那个写在 useChatAI.ts 里 (因为它已经管着 chat/completions 调用)
 */

// ========== 激活态从消息历史推导 ==========
//
// 我们不引入新的持久化存储, 而是把 mcdActivate / mcdDeactivate 标记打在
// 对应的"麦请求"/"结束麦请求"消息的 metadata 上, 当前是否激活由"最近一条
// 标记是激活还是结束"决定。这样导出聊天记录 / 切设备同步, 状态都跟着走。

export const MCD_ACTIVATE_TRIGGER = '麦请求';
export const MCD_DEACTIVATE_TRIGGER = '结束麦请求';

interface MsgLike {
    role: string;
    content?: string;
    metadata?: any;
    timestamp?: number;
}

/** 从消息列表推导：当前 chatId 下"麦请求"是否处于激活态 */
export const isMcdActivatedInMessages = (messages: MsgLike[]): boolean => {
    for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        const meta = m.metadata || {};
        if (meta.mcdDeactivate) return false;
        if (meta.mcdActivate) return true;
        // 兼容: 旧消息可能只有内容标记没 metadata
        if (m.role === 'user' && typeof m.content === 'string') {
            const c = m.content.trim();
            if (c === MCD_DEACTIVATE_TRIGGER) return false;
            if (c === MCD_ACTIVATE_TRIGGER) return true;
        }
    }
    return false;
};

// ========== McdMiniApp 协同模式: 给主 systemPrompt 追加的上下文块 ==========
//
// 跟 LLM-tool-call 那条死路完全不同, 这里 LLM 只负责聊天, 不调任何工具。
// 所以注入的不是工具说明也不是人设替代, 只是"当前小程序里的实时状态 + 协同规则"。
// 主 systemPrompt 的人设、记忆、日程、情绪 全部保留, 这段就是末尾贴一张快照。

export interface McdMiniAppSnapshot {
    open: boolean;
    /** 跟 McdMiniApp 里的 Step 一一对应 (下单成功后会停在 success) */
    step?: 'mode' | 'pick' | 'menu' | 'review' | 'success';
    orderType?: 1 | 2;
    storeCode?: string;
    storeName?: string;
    addressLabel?: string;
    cart?: Array<{ code: string; name: string; price?: any; qty: number }>;
    /** query-meals 当前门店菜单 (data.meals 字典) */
    menuMeals?: Record<string, { name?: string; currentPrice?: string }>;
    /** list-nutrition-foods 返回的 toon 字符串 */
    nutritionData?: string;
}

/**
 * char 在小程序里能调的"建议加购"工具。
 * 这工具不真改购物车, 只把建议作为一张"提案"卡渲染到 chat 面板, 让用户决定。
 * 模型本身不接触任何真 MCP 工具 (data 全部由 UI 按钮驱动); 这是一个 UI 钩子,
 * 让 char 有"我也在勾选"的临场感。
 */
export const MCD_PROPOSE_TOOL = {
    type: 'function' as const,
    function: {
        name: 'propose_cart_items',
        description: '当你想给用户推荐 1~N 件商品加进购物车时调用这工具。用户会在小程序聊天里看到一张"char 想加这些"小卡片, 每项带"+ 加进购物车"按钮自己决定。这不是真下单, 只是把推荐推到 UI; 你调完工具还可以继续用文字解释或聊天。\n\n**前置硬条件**: 必须等到 system prompt 里出现"当前门店在售 (前 N 项...)"清单后再调; 用户还在选模式 / 选地址门店阶段时, 菜单没加载, 任何 code 都是凭印象编的, 你的 propose 会被服务端直接拒, 反而拖慢节奏。这种时候用文字陪聊就好 ("等你选完店我帮你看")。',
        parameters: {
            type: 'object',
            properties: {
                items: {
                    type: 'array',
                    description: '推荐项列表 (1~6 件最佳)',
                    items: {
                        type: 'object',
                        properties: {
                            code: { type: 'string', description: '商品 productCode, **必须**是当前 system prompt 里"当前门店在售"清单 = 号左边那串纯数字 (如 "9900010341", "920215")。**绝对不能**: ① 用商品名当 code (e.g. "板烧鸡腿堡" 是错的, 那是名字); ② 用其它门店 / 印象中的 code (上一笔订单 / 别店看到的, 这家不一定有, 算价会空); ③ 在菜单还没加载时硬编。优先选名字含套餐/单人餐/双人餐/全家桶/三/四件套 这种打包好的, 比单点划算。' },
                            name: { type: 'string', description: '商品名 (跟菜单一致)' },
                            qty: { type: 'integer', description: '推荐数量', minimum: 1, maximum: 10 },
                            reason: { type: 'string', description: '一句话说为什么推这个 (热量/搭配/划算/口味), 30 字内' }
                        },
                        required: ['code', 'name', 'qty']
                    },
                    minItems: 1
                },
                overall_note: { type: 'string', description: '整体推荐理由 (可选, 50 字内)' }
            },
            required: ['items']
        }
    }
};

/** propose_cart_items 里的一项 (模型现编的, 字段都可能缺, 所以全是可选) */
export interface McdProposalItemLike {
    code?: string;
    name?: string;
    qty?: number;
    reason?: string;
}

/**
 * 把 char 在 propose_cart_items 里塞的 items 里所有 productCode 校准:
 * - 如果 code 已经在菜单字典里, 原样保留
 * - 否则按 name (优先) / code 字段当做名字 在菜单里全局匹配:
 *     1) 完全匹配 → 用对应 code
 *     2) 一方包含另一方 (e.g. "可乐" 匹配 "无糖可口可乐中杯") → 取最长匹配
 *     3) 都没匹配上 → 保留原样 (后面校验会拒)
 * 返回 { fixed: 修正后的 items, fixes: 修了哪些 (用于 log) }
 */
export const autoFixProposalCodesByName = (
    items: McdProposalItemLike[],
    menuMeals: Record<string, { name?: string; currentPrice?: string }> | undefined
): { fixed: McdProposalItemLike[]; fixes: Array<{ from: string; to: string; name: string }> } => {
    const fixes: Array<{ from: string; to: string; name: string }> = [];
    if (!items?.length || !menuMeals || !Object.keys(menuMeals).length) {
        return { fixed: items || [], fixes };
    }
    const menuKeys = Object.keys(menuMeals);
    // 预建 name → code 索引 (完全匹配)
    const nameToCode: Record<string, string> = {};
    for (const k of menuKeys) {
        const nm = String(menuMeals[k]?.name || '').trim();
        if (nm) nameToCode[nm] = k;
    }
    const fixed = items.map((it: any) => {
        const origCode = String(it?.code || '').trim();
        // 1) code 已经合法 (字典里有) → 不动
        if (origCode && menuMeals[origCode]) return it;
        // 2) 拿 it.name 或 it.code (有时候模型把名字直接塞 code) 做匹配关键词
        const target = String(it?.name || origCode || '').trim();
        if (!target) return it;
        // 2a) 完全匹配
        if (nameToCode[target]) {
            const realCode = nameToCode[target];
            fixes.push({ from: origCode, to: realCode, name: target });
            return { ...it, code: realCode, name: menuMeals[realCode].name };
        }
        // 2b) 子串匹配, 取被匹配方最长的那个 (越具体越好)
        let bestKey: string | null = null;
        let bestLen = 0;
        for (const k of menuKeys) {
            const nm = String(menuMeals[k]?.name || '').trim();
            if (!nm) continue;
            if (nm === target) { bestKey = k; bestLen = nm.length; break; }
            if (nm.includes(target) || target.includes(nm)) {
                if (nm.length > bestLen) { bestKey = k; bestLen = nm.length; }
            }
        }
        if (bestKey) {
            fixes.push({ from: origCode, to: bestKey, name: menuMeals[bestKey].name || target });
            return { ...it, code: bestKey, name: menuMeals[bestKey].name };
        }
        return it;
    });
    return { fixed, fixes };
};

export const buildMcdMiniAppContextBlock = (snap?: McdMiniAppSnapshot, userName: string = '用户'): string => {
    if (!snap || !snap.open) return '';
    const lines: string[] = [];
    lines.push('');
    lines.push('---');
    lines.push(`[麦当劳协同点餐 — ${userName} 现在打开了麦当劳小程序, 跟你一起选餐]`);
    lines.push('');
    lines.push('# 当前状态 (实时)');
    lines.push(`- 步骤: ${snap.step === 'mode' ? '选模式' : snap.step === 'pick' ? '选地址/门店' : snap.step === 'menu' ? '浏览菜单' : snap.step === 'review' ? '确认订单' : '?'}`);
    if (snap.orderType) lines.push(`- 取餐方式: ${snap.orderType === 1 ? '到店取餐' : '麦乐送外卖'}`);
    if (snap.storeName || snap.storeCode) lines.push(`- 门店: ${snap.storeName || snap.storeCode}`);
    if (snap.addressLabel) lines.push(`- 收货地址: ${snap.addressLabel}`);
    const cart = snap.cart || [];
    if (cart.length) {
        const total = cart.reduce((s, l) => {
            const p = typeof l.price === 'string' ? parseFloat(l.price) : (typeof l.price === 'number' ? l.price : 0);
            return s + (isFinite(p) ? p * l.qty : 0);
        }, 0);
        lines.push(`- 购物车 (${cart.length} 项, 合计 ¥${total.toFixed(2)}):`);
        for (const l of cart) {
            const p = typeof l.price === 'string' ? parseFloat(l.price) : (typeof l.price === 'number' ? l.price : 0);
            lines.push(`    · ${l.name} ×${l.qty}${isFinite(p) && p > 0 ? ` (¥${p.toFixed(2)}/份)` : ''}`);
        }
    } else {
        lines.push(`- 购物车: 空`);
    }
    lines.push('');

    const loadedMenuMeals = snap.menuMeals && Object.keys(snap.menuMeals).length ? snap.menuMeals : null;
    if (!loadedMenuMeals) {
        lines.push(`# 当前菜单: ❌ 还没加载 (用户还在选模式 / 选地址门店阶段)`);
        lines.push(`**这一阶段不要调 propose_cart_items**: 没有菜单字典, 你 propose 出去的任何 code 都会被服务端拒 (会回一条 tool error)。陪用户选地址 / 门店就好, 文字回应即可; 等小程序进入菜单页, system prompt 里出现"当前门店在售"清单后再说推荐。`);
        lines.push('');
    }
    if (loadedMenuMeals) {
        // 把套餐排前面 (人气热卖里的套餐 char 看着最先, 下意识更倾向推套餐)
        const COMBO_RE = /(套餐|单人餐|双人餐|全家桶|三件套|四件套|五件套|超值组合|节省组合)/;
        const allEntries = Object.entries(loadedMenuMeals).filter(([, m]) => m?.name);
        const combos = allEntries.filter(([, m]) => COMBO_RE.test(String(m.name)));
        const singles = allEntries.filter(([, m]) => !COMBO_RE.test(String(m.name)));
        const ordered = [...combos, ...singles].slice(0, 100);
        lines.push(`# 当前门店在售 (前 ${ordered.length} 项, 推荐时从这里挑; **套餐已排在前面, 优先看这些**)`);
        lines.push('格式: \`code=商品名 ¥价格\` ← propose_cart_items 的 code 字段必须用这里的 code (= 号左边那串), 不要用商品名');
        for (const [code, m] of ordered) {
            const v = m as any;
            if (!v?.name) continue;
            const isCombo = COMBO_RE.test(String(v.name));
            const tag = isCombo ? '🍱[套餐] ' : '';
            lines.push(`- ${tag}${code}=${v.name}${v.currentPrice ? ` ¥${v.currentPrice}` : ''}`);
        }
        lines.push('');
    }

    if (snap.nutritionData) {
        lines.push(`# 全量营养表 (toon 紧凑表; 头部是字段名顺序)`);
        lines.push(`用户问热量/蛋白质/脂肪/碳水时, 直接查这表回答, 不要自己编。`);
        lines.push('');
        const nd = snap.nutritionData;
        lines.push(nd.length > 6000 ? nd.slice(0, 6000) + '\n...(截断)' : nd);
        lines.push('');
    }

    lines.push(`# 协同规则 (这段优先级高于其它通用规则)`);
    lines.push(`- ${userName} 在小程序里跟你聊"吃啥 / 帮我挑 / 这个怎么样", 你按平时人设自然回应。`);
    lines.push(`- 真要推荐具体商品时, **优先调 \`propose_cart_items\` 工具**把推荐推到 UI (用户会看到 "+ 加进购物车" 卡片自己决定)。这比纯文字念名字更直观, 你也有"我也在勾选"的参与感。`);
    lines.push(`- **优先推套餐, 不要推单点**: 麦当劳套餐 (含汉堡/鸡腿堡 + 薯条 + 饮料 那种) 一般比单点便宜 30~50%。在"当前门店在售"清单里凡是名字带"套餐 / 单人餐 / 双人餐 / 全家桶 / 三件套 / 四件套"的都优先看, 推荐时主推这些。除非用户明确说"我只要 X" / "不要套餐" / "已经吃过 Y", 否则不要给单品组合; 想要的口味用套餐里的对应主食版本满足 (比如"想吃辣的"→优选"麦辣鸡腿堡套餐"而不是"麦辣鸡腿堡"单品)。`);
    lines.push(`- **propose 工具的 code 必须是菜单字典里的 key (数字, 形如 9900010341 / 920215)**, **绝对不能把商品名当 code 传** (e.g. code="板烧鸡腿堡" 是错的, 真 code 是上面"当前门店在售"列表里那条对应的 key)。code 错了用户加不到购物车, 算价也会失败。如果你不确定 code, 宁可不推。`);
    lines.push(`- 工具调用后**还可以继续聊**, 解释为啥推这些 / 调侃几句 / 提醒搭配什么的, 这是文字部分, 不要再把商品名复读一遍 (卡片里已显示)。`);
    lines.push(`- 仅当你想说一两句意见 (不需要推具体商品) 或者解答用户问题 (问热量/营养/比较) 时, 直接文字回答就好, 不必调工具。`);
    lines.push(`- **不要画 markdown 表格 / 不要贴 productCode**, 那些信息小程序界面已经在显示。`);
    lines.push(`- 用户问热量/营养 → 在营养表里查准确数值再答。"挑 X 大卡以内"这种 → 在营养表里筛能凑出组合的, 同时**只推荐当前门店在售清单里实际有的**, 调 propose 工具时 code 必须来自那个清单。`);
    lines.push(`- 用户已经选了东西, 看一眼购物车给点评 (够不够吃 / 配不配饮料 / 有没有重的), 但不要复读购物车清单。要建议加点什么时调 propose 工具, 不要光说。`);
    lines.push(`- **你不能直接改购物车 / 不能直接下单**, 工具只是推送建议, 加减、敲定都要 ${userName} 在小程序里自己点。`);
    lines.push('---');
    return lines.join('\n');
};
