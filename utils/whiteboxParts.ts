import { parse, type Declaration, type Root, type Rule } from 'postcss';
import { splitCssSelectors } from './cssRuleSelectors';
import { targetAvatarFrameCss } from './avatarFrameTarget';
import { parseCssColor } from './statusBarToneProbe';

export type WhiteboxPart = 'bubbles' | 'avatar:user' | 'avatar:ai' | 'background' | 'psyche' | 'profile' | 'layout' | 'schedule' | 'journal' | 'collaboration' | 'date' | 'story';
type Surface = WhiteboxPart | 'avatar' | 'canvas' | 'reader';
const hooks: [RegExp, Surface][] = [
    [/^sully-(?:bubble|voice-bar)(?:-|$)/, 'bubbles'],
    [/^sully-(?:psyche(?:-|$)|chat-psyche-row$)/, 'psyche'],
    [/^sully-chat-(?:avatar-wrap|avatar-frame|message-avatar-img)$/, 'avatar'],
    [/^sully-chat-(?:root|messages)$/, 'canvas'],
    [/^sully-(?:chat-(?:message(?:-|$)|turn-avatar|timestamp|avatar-timestamp|day-divider|time-divider)|emoji-msg$)/, 'layout'],
    [/^chat-profile-/, 'profile'], [/^sully-schedule-/, 'schedule'], [/^sully-journal(?:-|$)/, 'journal'],
    [/^collab-ui-root$/, 'collaboration'], [/^meeting-reading$/, 'reader'],
];

function surfaceOf(selector: string): Surface | undefined {
    // Ignore hooks that only constrain an ancestor or exclude another surface.
    const positive = selector.replace(/:(?:where|is)\(\s*\.sully-chat-message-(?:user|ai)\s+\*\s*\)/g,'').replace(/:(?:not|has)\((?:[^()]|\([^()]*\))*\)|\[(?:[^\]"']|"[^"]*"|'[^']*')*\]/g, '');
    const classes = [...positive.matchAll(/\.([\w-]+)/g)];
    for (let i = classes.length - 1; i >= 0; i--) {
        const name = classes[i][1];
        const surface = hooks.find(([pattern]) => pattern.test(name))?.[1];
        if (surface === 'canvas' && /[\s>+~]/.test(positive.slice(classes[i].index! + name.length + 1).trimEnd())) return;
        if (surface) return surface;
        if (/^(sully-|chat-profile-|meeting-|collab-)/.test(name)) return;
    }
}
const isBackground = (prop: string) => /^background(?:-|$)/i.test(prop);
const canvasOverlay = (selector: string) => /::?(?:before|after)\b/.test(selector);
const imageSource = /\b(?:url|(?:-webkit-)?image-set|image)\(/i;
const tokens = (value: string) => [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map(match => match[1]);
const translucentOpacity = (value: string) => parseFloat(value) < (value.endsWith('%') ? 100 : 1);
function hasTranslucentPaint(value: string) {
    if (/\btransparent\b/i.test(value)) return true;
    for (const match of value.matchAll(/#[\da-f]{3,8}\b|\brgba?\([^()]*\)/gi)) {
        if ((parseCssColor(match[0])?.a ?? 1) < 1) return true;
    }
    for (const match of value.matchAll(/\b(?:hsla?|hwb|oklch|oklab|lch|lab|color)\(([^()]*)\)/gi)) {
        const args = match[1];
        const alpha = args.includes('/') ? args.split('/')[1] : args.split(',')[3];
        if (alpha && translucentOpacity(alpha.trim())) return true;
    }
    return false;
}

/** Untagged canvas pseudo-elements often darken a user-supplied photo. Only take
 * ownership of the layer if it paints a wallpaper or belongs to the background maker. */
function wallpaperLayers(root: Root, rules: Rule[], hasTaggedBackground: boolean) {
    const selectors = new Set<string>();
    const tagged = new Set<Rule>();
    const canvasLayers = rules.filter(rule => canvasOverlay(rule.selector) && /\.sully-chat-(?:root|messages)\b/.test(rule.selector));
    if (!canvasLayers.length && !hasTaggedBackground) return { selectors, tagged };
    let inBlock = false;
    const imageTokens = new Set<string>();
    const translucentTokens = new Set<string>();
    const declaredTokens = new Set<string>();
    const references = new Map<string, string[]>();
    root.walk(node => {
        if (node.type === 'comment') {
            if (node.text === 'sully-composer:background') inBlock = true;
            if (node.text === 'end-sully-composer:background') inBlock = false;
        } else if (node.type === 'rule' && inBlock) tagged.add(node);
        else if (canvasLayers.length && node.type === 'decl' && node.prop.startsWith('--')) {
            declaredTokens.add(node.prop);
            if (imageSource.test(node.value)) imageTokens.add(node.prop);
            else if (hasTranslucentPaint(node.value)) translucentTokens.add(node.prop);
            for (const token of tokens(node.value)) {
                const dependents = references.get(token) || [];
                dependents.push(node.prop);
                references.set(token, dependents);
            }
        }
    });
    // Set iteration also visits newly reached aliases, including chains with cycles.
    for (const set of [imageTokens, translucentTokens]) {
        for (const token of set) for (const next of references.get(token) || []) set.add(next);
    }
    const painted = new Set<string>(), tinted = new Set<string>();
    for (const rule of canvasLayers) {
        if (tagged.has(rule)) continue;
        const names = splitCssSelectors(rule.selector).map(name => name.trim());
        for (const decl of rule.nodes) {
            if (decl.type !== 'decl') continue;
            if (decl.prop === 'opacity' && (translucentOpacity(decl.value) || decl.value.includes('var('))) {
                names.forEach(name => tinted.add(name));
            }
            if (!/^(?:background(?:-image|-color)?|content)$/i.test(decl.prop)) continue;
            const refs = tokens(decl.value);
            if (imageSource.test(decl.value) || refs.some(token => imageTokens.has(token))) {
                names.forEach(name => selectors.add(name));
            } else if (decl.prop !== 'content' && !/^(?:none|unset|initial|inherit|revert)$/i.test(decl.value)) {
                names.forEach(name => painted.add(name));
                if (hasTranslucentPaint(decl.value) || refs.some(token => translucentTokens.has(token) || !declaredTokens.has(token))) {
                    names.forEach(name => tinted.add(name));
                }
            }
        }
    }
    for (const name of painted) if (!tinted.has(name)) selectors.add(name);
    return { selectors, tagged };
}

function wallpaperPaint(decl: Declaration, messageLayer: boolean) {
    if (!isBackground(decl.prop)) return false;
    // A translucent color on the scrolling message area tints the photo on its parent.
    if (messageLayer && /^(?:background|background-color)$/i.test(decl.prop) && /^(?:#|rgba?\(|transparent$)/i.test(decl.value)) {
        const tint = parseCssColor(decl.value);
        if (tint && tint.a < 1) return false;
    }
    return true;
}

function partsOf(surface: Surface | undefined, selector: string, rule: Rule, layers: ReturnType<typeof wallpaperLayers>, messageLayer: boolean): WhiteboxPart[] {
    if (surface === 'canvas') {
        const wallpaper = canvasOverlay(selector) ? layers.tagged.has(rule) || layers.selectors.has(selector)
            : rule.nodes.some(n=>n.type==='decl' && wallpaperPaint(n,messageLayer));
        return wallpaper ? ['background'] : [];
    }
    if (surface === 'avatar') {
        const user = /\.sully-chat-message-user\b/.test(selector), ai = /\.sully-chat-message-ai\b/.test(selector);
        return user === ai ? ['avatar:user','avatar:ai'] : [user ? 'avatar:user' : 'avatar:ai'];
    }
    if (surface === 'reader') return ['date','story'];
    return surface ? [surface] : [];
}

/** Split selector lists before removing superseded rules. Preserve keyframes, data URLs and unrelated declarations. */
function inspectWhitebox(css: string, withdrawn: ReadonlySet<WhiteboxPart>, found: Set<WhiteboxPart>, retain = false): string {
    if (!css || !css.includes('{')) return css;
    let root;
    try { root = parse(css, {from: undefined}); } catch { return css; } // Preserve unfinished CSS from the free-form editor.
    const rules: Rule[] = [];
    root.walkRules(rule => { rules.push(rule); });
    const layers = wallpaperLayers(root, rules, css.includes('sully-composer:background'));
    let changed = false;
    const tokenRules: Rule[] = [];
    for (const rule of rules) {
        if (rule.parent?.type==='atrule' && /keyframes$/i.test(rule.parent.name)) continue;
        const keep: string[] = [], canvas: string[] = [], messageCanvas: string[] = [];
        let edited = false;
        const expand = (selector:string):string[] => {
            // Split a positive union if its alternatives belong to different components.
            const group= /:(is|where)\(([^()]*,[^()]*)\)/.exec(selector);
            if (!group) return [selector];
            const variants=splitCssSelectors(group[2]).map(option=>selector.slice(0,group.index)+':'+group[1]+'('+option.trim()+')'+selector.slice(group.index+group[0].length));
            return new Set(variants.map(surfaceOf)).size>1 ? variants : [selector];
        };
        for (const raw of splitCssSelectors(rule.selector).flatMap(expand)) {
            const selector = raw.trim();
            const surface = surfaceOf(selector);
            const messageLayer = !layers.tagged.has(rule) && /\.sully-chat-messages\b/.test(selector);
            const canvasGroup = messageLayer ? messageCanvas : canvas;
            const parts = partsOf(surface, selector, rule, layers, messageLayer);
            parts.forEach(part=>found.add(part));
            const matches = parts.some(part=>withdrawn.has(part));
            if (retain && surface === 'canvas' && !canvasOverlay(selector) && matches) {
                edited=true; canvasGroup.push(raw); continue;
            }
            if (retain ? matches && (surface!=='avatar' || parts.every(part=>withdrawn.has(part))) : !matches) { keep.push(raw); continue; }
            edited = true;
            if (!retain && surface === 'canvas' && !canvasOverlay(selector)) canvasGroup.push(raw);
            if (surface === 'avatar' && matches && parts.length === 2 && !parts.every(part=>withdrawn.has(part))) {
                const side = withdrawn.has('avatar:user') === retain ? 'user' : 'ai';
                keep.push(targetAvatarFrameCss(selector+'{}',side).replace(/\{\}$/, '').trim());
            }
        }
        if (!edited) continue;
        changed = true;
        for (const group of [canvas,messageCanvas]) {
            if (!group.length) continue;
            const copy = rule.cloneBefore({selector: group.join(',')});
            copy.walkDecls(decl=>{ if (wallpaperPaint(decl,group===messageCanvas) !== retain) decl.remove(); });
            if (!copy.nodes.length) copy.remove();
        }
        if (retain && !keep.length && rule.nodes.some(n=>n.type==='decl'&&n.prop.startsWith('--'))) {
            const tokens=rule.cloneBefore();
            tokens.each(node=>{if(node.type!=='decl'||!node.prop.startsWith('--'))node.remove();});
            tokenRules.push(tokens);
        }
        if (keep.length) rule.selector=keep.join(',');
        else rule.remove();
    }
    if (!retain) return changed ? root.toString() : css;
    const onlyWallpaper = withdrawn.size === 1 && withdrawn.has('background');
    if (onlyWallpaper) root.walkAtRules(/^(?:font-face|font-feature-values|font-palette-values|counter-style|page)$/i, at=>{at.remove();});
    // Keep root tokens used by a retained part. Unrelated whitebox variables must not override the incoming palette.
    const used=new Set<string>();
    const collect=(value:string)=>{ for(const match of value.matchAll(/var\(\s*(--[\w-]+)/g)) used.add(match[1]); };
    root.walkDecls(decl=>{ if(!tokenRules.includes(decl.parent as Rule))collect(decl.value); });
    let size;
    do {
        size=used.size;
        for(const rule of tokenRules)rule.walkDecls(decl=>{ if(used.has(decl.prop)) collect(decl.value); });
    } while(used.size!==size);
    for(const rule of tokenRules){
        rule.walkDecls(decl=>{ if(!used.has(decl.prop))decl.remove(); });
        if(!rule.nodes.length)rule.remove();
    }
    const animations: string[]=[];
    root.walkDecls(/^(?:-webkit-)?animation(?:-name)?$/,decl=>{animations.push(decl.value);});
    root.walkAtRules(at=>{
        if(/keyframes$/i.test(at.name) && !animations.some(value=>value.includes(at.params)))at.remove();
        else if(onlyWallpaper && at.name==='property' && !used.has(at.params))at.remove();
        else if(at.nodes?.length===0 || at.name==='import' || at.name==='charset')at.remove();
    });
    root.walkComments(c=>{ if(!/^(?:end-)?sully-composer:/.test(c.text))c.remove(); });
    return root.toString().replace(/\/\* sully-composer:(avatar|background) \*\/\s*\/\* end-sully-composer:\1 \*\//g,'');
}

/** A whitebox replaces chrome, but can omit independently selectable parts from the previous outfit. */
export function mergeWhiteboxSelection(before: string, incoming: string, selected: readonly WhiteboxPart[]): string {
    if (!before || before === incoming) return incoming;
    const taken=new Set([...embeddedWhiteboxParts(incoming),...selected]);
    const retained=[...embeddedWhiteboxParts(before)].filter(part=>!taken.has(part));
    if (!retained.length) return incoming;
    const carry=inspectWhitebox(before,new Set(retained),new Set(),true);
    return [carry.trim(),incoming].filter(Boolean).join('\n');
}

export function followedWhiteboxCss(css: string, parts?: readonly WhiteboxPart[]): string | undefined {
    if (!Array.isArray(parts) || !parts.length || !css) return;
    const embedded=embeddedWhiteboxParts(css);
    const active=parts.filter(part=>embedded.has(part));
    return active.length ? inspectWhitebox(css,new Set(active),new Set(),true) : undefined;
}

export function embeddedWhiteboxParts(css: string): Set<WhiteboxPart> {
    const found = new Set<WhiteboxPart>();
    inspectWhitebox(css, new Set(), found);
    return found;
}

export function withdrawWhiteboxParts(css: string, parts: readonly WhiteboxPart[]): string {
    if (!parts.length || !css) return css;
    if (parts.includes('background')) css=css.replace(/\/\* sully-composer:background \*\/[\s\S]*?\/\* end-sully-composer:background \*\//g,'');
    if (parts.includes('avatar:user') && parts.includes('avatar:ai')) css=css.replace(/\/\* sully-composer:avatar \*\/[\s\S]*?\/\* end-sully-composer:avatar \*\//g,'');
    return inspectWhitebox(css,new Set(parts),new Set());
}
