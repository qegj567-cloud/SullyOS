import type {DecorationPreset} from './chatDecoration';
import {cssRuleSelectors,maskCssComments,splitCssSelectors} from './cssRuleSelectors';
import {BUBBLE_CSS_SCOPE} from './bubbleCss';
import {CHAT_PREVIEW_SCENES,type ChatPreviewScene} from './chatPreviewFixtures';

export type DecorationThumbnailPart = 'bubbles'|'background'|'psyche'|'profile'|'avatar'|'schedule'|'journal'|'date'|'story'|'collaboration';
/** Only unambiguous single-part works get an isolated catalog thumbnail. */
export function decorationThumbnailPart(value:unknown):DecorationThumbnailPart|undefined {
 const parts=(value as Partial<DecorationPreset>|null)?.parts;
 if(!parts||parts.layout)return;
 if(parts.css){
  const blocks=[...parts.css.matchAll(/\/\* sully-composer:(avatar|background) \*\/[\s\S]*?\/\* end-sully-composer:\1 \*\//g)];
  const rest=parts.css.replace(/\/\* sully-composer:(avatar|background) \*\/[\s\S]*?\/\* end-sully-composer:\1 \*\//g,'').trim();
  if(rest||!blocks.length)return;
  const kind=blocks[0][1] as 'avatar'|'background';
  if(blocks.every(block=>block[1]===kind)&&Object.keys(parts).every(key=>key==='css'||key===kind))return kind;
  return;
 }
 const present=(['bubbles','background','psyche','profile','sound','schedule','journal','date','story','collaboration'] as const).filter(key=>parts[key]!=null);
 return present.length===1&&present[0]!=='sound'?present[0]:undefined;
}

/** Limit the menu to the preset's parts and explicit CSS targets, not the fixture catalog. */
export function decorationPreviewScenes(value: unknown, scope: 'preset'|'all' = 'preset'): ChatPreviewScene[] {
  if((value as Partial<DecorationPreset>|null)?.parts?.collaboration)return [{id:'collaboration',label:'协同工作',messages:[]}];
  if((value as Partial<DecorationPreset>|null)?.parts?.date)return [{id:'date-reading',label:'见面界面',messages:[]}];
  if((value as Partial<DecorationPreset>|null)?.parts?.story)return [{id:'story-reading',label:'剧情界面',messages:[]}];
  // The composer checks the whole conversation, including content that keeps default styling.
  if((value as Partial<DecorationPreset>|null)?.parts?.journal)return [['journal-app','日记本选择'],['journal-calendar','日记列表'],['journal-write','书写页']].map(([id,label])=>({id,label,messages:[]}));
  const scheduleScene={id:'schedule-card',label:'日程表',messages:[]};
  const hasSchedule=!!(value as Partial<DecorationPreset>|null)?.parts?.schedule;
  const profileScenes=['当前','设定','日程'].map((label,i)=>({id:'profile-'+['current','settings','schedule'][i],label:'名片 · '+label,messages:[]}));
  const withProfile=!!(value as Partial<DecorationPreset>|null)?.parts?.profile;
  if(withProfile&&Object.keys((value as DecorationPreset).parts).length===1)return profileScenes;
  if (scope === 'all') return [...CHAT_PREVIEW_SCENES,...(hasSchedule?[scheduleScene]:[]),...(withProfile?profileScenes:[])];
  const p = (value as Partial<DecorationPreset> | null)?.parts || {};
  const css = [p.css, p.bubbles?.customCss, p.psyche?.customCss].filter(Boolean).join('\n');
  // Ignore comments and declaration values (including URLs and textual examples).
  // Scan once: a regex searching for the next opening brace retries at every
  // byte of a large data URL in a declaration and can freeze mobile browsers.
  const masked = maskCssComments(css);
  const groups = cssRuleSelectors(css).rules.map(rule => masked.slice(rule.start, rule.end));
  const selectors = groups.join('\n');
  const ids = new Set<string>();
  const add = (...scenes: string[]) => scenes.forEach(id => ids.add(id));
  // A chat-root prefix on a bubble does not style the entire page.
  const pageHook = /\.sully-chat-(?:root|header|inputbar|composer|message)(?![\w-])/;
  if (p.layout || p.background || groups.some(group => pageHook.test(group) &&
      splitCssSelectors(group).some(s => pageHook.test(s) && !BUBBLE_CSS_SCOPE.test(s.trim())))) {
    add('conversation','voice','voice-loading','voice-playing','transfer','transfer-accepted','transfer-returned','psyche','psyche-open');
  }
  if (p.bubbles || /\.sully-bubble[\w-]*/.test(selectors)) add('conversation');
  if (/\.sully-chat-reply\b|\.sully-bubble-[^,\n]*(?:\.border-l-2\b|\[class[^\]]*border-l)/.test(selectors)) add('reply');
  if (p.bubbles || /\.sully-voice-bar[\w-]*/.test(selectors)) add('voice','voice-loading','voice-playing');
  if (p.psyche || /\.sully-psyche[\w-]*/.test(selectors)) add('psyche','psyche-open');
  if (/\.sully-chat-transfer-/.test(selectors)) add('transfer','transfer-accepted','transfer-returned');
  if (/\.sully-collaboration-file/.test(selectors)) add('collaboration_file');
  if (/\.sully-schedule-change/.test(selectors)) add('schedule');
  // The call memo is a system message, so its card kind matches no message type below.
  if (/\.sully-chat-call-card(?![\w-])|\[data-card-kind\s*=\s*["']?call_card\b/.test(selectors)) add('call');
  if (/\.sully-chat-contract-card(?![\w-])|\.tc-chat-ticket(?![a-z\d])/.test(selectors)) add('contract_card');
  if (/\.qixi-chat-card(?![a-z\d])/.test(selectors)) add('qixi');
  if (/\.sully-chat-system(?:-notice)?(?![\w-])/.test(selectors)) add('system');
  if (/\.sully-chat-(?:poke|interaction)(?![\w-])/.test(selectors)) add('interaction');
  if (/\.sully-html-/.test(selectors)) add('html_card');
  // Shared by HTML and music cards.
  if (/\.sully-html-wrap(?![\w-])|\.sully-chat-message-module(?![\w-])/.test(selectors)) add('html_card','music_card');
  for (const selector of selectors.split(/[,\n]/)) {
   for (const match of selector.matchAll(/\[data-card-kind\s*=\s*["']?([\w-]+)["']?\s*\]/g)) {
    const kind = match[1];
    const variants = Array.from(selector.matchAll(/\[data-card-variant\s*=\s*["']?([\w-]+)["']?\s*\]/g), item => item[1]);
    for (const scene of CHAT_PREVIEW_SCENES) {
      if (scene.id === 'all') continue;
      if (scene.messages.some(message => message.type === kind && (!variants.length || kind !== 'score_card' || variants.includes(message.metadata?.scoreCard?.type)))) ids.add(scene.id);
    }
   }
  }
  if (!ids.size&&!hasSchedule) add('conversation');
  return [...CHAT_PREVIEW_SCENES.filter(scene => ids.has(scene.id)),...(hasSchedule?[scheduleScene]:[]),...(withProfile?profileScenes:[])];
}
