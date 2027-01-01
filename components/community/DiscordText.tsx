// Discord 正文的排版：加粗、斜体、下划线、删除线、行内代码、代码块、引用、列表、标题、小字、链接、剧透、提及、自定义表情和时间。
// 正文由社区成员发布，只输出 React 节点、不拼 HTML；链接只认 http 和 https。没闭合的标记按原样显示。
import React, { useState } from 'react';

/** Discord 单条消息最多 4000 字，超出的部分不再解析，按纯文本显示。 */
const MAX_PARSED = 4200;
const MAX_DEPTH = 6;

type Mentions = Readonly<Record<string, string>>;
const NO_MENTIONS: Mentions = {};

const Spoiler: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [open, setOpen] = useState(false);
  if (open) return <span className="rounded bg-slate-200/70 px-0.5">{children}</span>;
  // 内容藏着时不画出来：读屏和复制也读不到
  return <button type="button" onClick={(event) => { event.preventDefault(); setOpen(true); }} className="rounded bg-slate-600 px-2 text-xs font-semibold leading-5 text-white">显示剧透内容</button>;
};

const safeUrl = (value: string): URL | null => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null; // 不是网址，按文字显示
  }
};
const bareHost = (host: string): string => host.toLowerCase().replace(/^www\./, '');
/**
 * 换了文字的链接都把域名写出来；文字自己写着另一个网址（包括 https://甲@乙 这种写法）时改成醒目的说明，免得以为去的是文字上那个。
 */
const LinkTo: React.FC<{ url: URL; label: string; renamed?: boolean; children: React.ReactNode }> = ({ url, label, renamed = false, children }) => {
  const claimed = /(?:https?:\/\/|\bwww\.)([^\s/?#:@*_~`|]+)/i.exec(label)?.[1];
  const misleading = !!claimed && !/[^\x00-\x7f]/.test(claimed) && bareHost(claimed) !== bareHost(url.hostname);
  return <>
    <a href={url.href} target="_blank" rel="noopener noreferrer" className="break-all text-primary-text underline underline-offset-2">{children}</a>
    {misleading ? <span className="text-xs font-bold text-orange-700">（实际前往 {url.hostname}）</span> : renamed && <span className="text-xs text-slate-500">（{url.hostname}）</span>}
  </>;
};

const TIME_FORMAT: Record<string, Intl.DateTimeFormatOptions> = {
  t: { timeStyle: 'short' }, T: { timeStyle: 'medium' }, d: { dateStyle: 'short' }, D: { dateStyle: 'long' }, F: { dateStyle: 'full', timeStyle: 'short' },
};
/** 相对时间（R）也写成具体时间。 */
const timeText = (seconds: string, style = ''): string | null => {
  const date = new Date(Number(seconds) * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString('zh-CN', TIME_FORMAT[style] ?? { dateStyle: 'long', timeStyle: 'short' });
};

interface InlineRule {
  pattern: RegExp;
  /** 画出来是链接的。链接的文字里不再认，否则套成两层，标的域名和点到的不是同一个。 */
  link?: true;
  render(match: RegExpExecArray, inner: (text: string, inLink?: boolean) => React.ReactNode[], mentions: Mentions): React.ReactNode;
}

const MENTION_CLASS = 'rounded bg-primary-light px-1 text-primary-text';
const wrap = (pattern: RegExp, Tag: 'strong' | 'em' | 'del' | 'u'): InlineRule => ({ pattern, render: (match, inner) => <Tag>{inner(match[1])}</Tag> });

// 按先后匹配，第一条命中的为准，都从当前位置认。别在重复里再套重复：正文是别人写的，特意构造的长串能让它卡死。
const INLINE: InlineRule[] = [
  { pattern: /\\([\\`*_~|>#\-[\]()<@:])/y, render: (match) => match[1] },
  { pattern: /(`{1,2})([\s\S]*?[^`])\1(?!`)/y, render: (match) => <code className="break-all rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.9em]">{match[2]}</code> },
  { pattern: /\|\|([\s\S]+?)\|\|/y, render: (match, inner) => <Spoiler>{inner(match[1])}</Spoiler> },
  { pattern: /\*\*\*([\s\S]+?)\*\*\*/y, render: (match, inner) => <strong><em>{inner(match[1])}</em></strong> },
  wrap(/\*\*([\s\S]+?)\*\*(?!\*)/y, 'strong'),
  wrap(/__([\s\S]+?)__(?!_)/y, 'u'),
  wrap(/~~([\s\S]+?)~~/y, 'del'),
  wrap(/\*(?![\s*])([^*]+?)\*(?!\*)/y, 'em'),
  wrap(/_(?![\s_])([^_]+?)_(?![A-Za-z0-9_])/y, 'em'),
  {
    link: true,
    pattern: /\[([^\]\n]{1,300})\]\(<?([^\s<>()]+(?:\([^\s<>()]*\)[^\s<>()]*)*)>?(?:\s+"[^"\n]*")?\)/y,
    render: (match, inner) => { const url = safeUrl(match[2]); return url ? <LinkTo url={url} label={match[1]} renamed>{inner(match[1], true)}</LinkTo> : match[0]; },
  },
  { link: true, pattern: /<(https?:\/\/[^\s<>]+)>/y, render: (match) => { const url = safeUrl(match[1]); return url ? <LinkTo url={url} label={match[1]}>{match[1]}</LinkTo> : match[0]; } },
  { link: true, pattern: /https?:\/\/[^\s<>\u3000-\u303f\uff00-\uffef]*[^\s<>\u3000-\u303f\uff00-\uffef.,:;"'\])*_~|]/y, render: (match) => { const url = safeUrl(match[0]); return url ? <LinkTo url={url} label={match[0]}>{match[0]}</LinkTo> : match[0]; } },
  { pattern: /<@!?(\d{1,20})>/y, render: (match, _inner, mentions) => <span className={MENTION_CLASS}>@{Object.prototype.hasOwnProperty.call(mentions, match[1]) ? mentions[match[1]] : '用户'}</span> },
  { pattern: /<@&\d{1,20}>/y, render: () => <span className={MENTION_CLASS}>@身份组</span> },
  { pattern: /<#\d{1,20}>/y, render: () => <span className={MENTION_CLASS}>#频道</span> },
  { pattern: /<\/([^:>\n]{1,100}):\d{1,20}>/y, render: (match) => <span className={MENTION_CLASS}>/{match[1]}</span> },
  { pattern: /<a?(:\w{1,64}:)\d{1,20}>/y, render: (match) => match[1] },
  { pattern: /<t:(-?\d{1,13})(?::([tTdDfFR]))?>/y, render: (match) => timeText(match[1], match[2]) ?? match[0] },
];

function inline(source: string, mentions: Mentions, depth = 0, inLink = false): React.ReactNode[] {
  if (depth >= MAX_DEPTH) return [source];
  const nodes: React.ReactNode[] = [];
  let plain = '';
  const flush = () => { if (plain) nodes.push(plain); plain = ''; };
  const inner = (text: string, link = inLink) => inline(text, mentions, depth + 1, link);
  for (let at = 0; at < source.length;) {
    let hit: { match: RegExpExecArray; rule: InlineRule } | undefined;
    if (/[\\`|*_~[<h]/.test(source[at]) && !(source[at] === '_' && /[A-Za-z0-9]/.test(source[at - 1] ?? ''))) {
      for (const rule of INLINE) {
        if (inLink && rule.link) continue;
        rule.pattern.lastIndex = at;
        const match = rule.pattern.exec(source);
        if (match) { hit = { match, rule }; break; }
      }
    }
    if (!hit) { plain += source[at]; at += 1; continue; }
    flush();
    nodes.push(<React.Fragment key={at}>{hit.rule.render(hit.match, inner, mentions)}</React.Fragment>);
    at += hit.match[0].length;
  }
  flush();
  return nodes;
}

const HEADING = ['text-lg', 'text-base', 'text-[15px]'];

function blocks(source: string, mentions: Mentions, depth = 0): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const lines = source.split('\n');
  let paragraph: string[] = [];
  const flush = () => {
    const text = paragraph.join('\n').trim();
    if (text) nodes.push(<p key={nodes.length} className="whitespace-pre-wrap break-words">{inline(text, mentions)}</p>);
    paragraph = [];
  };
  const put = (node: React.ReactElement) => { flush(); nodes.push(React.cloneElement(node, { key: nodes.length })); };
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at];
    const fence = /^(.*?)```(.*)$/.exec(line);
    if (fence) {
      // 收尾的 ``` 可以在同一行，也可以在后面的行；没有收尾就不是代码块
      const rest = [fence[2], ...lines.slice(at + 1)].join('\n');
      const close = rest.indexOf('```');
      if (close > 0) {
        const code = rest.slice(0, close);
        if (fence[1].trim()) paragraph.push(fence[1]);
        const language = /^[\w+#.-]*\n/.exec(code)?.[0] ?? '';
        put(<pre className="max-w-full overflow-x-auto whitespace-pre rounded-xl bg-slate-100 px-3 py-2 font-mono text-xs leading-5">{code.slice(language.length).replace(/^\n|\n$/g, '')}</pre>);
        const after = rest.slice(close + 3).split('\n');
        lines.splice(at + 1, lines.length, ...(after[0].trim() ? after : after.slice(1)));
        continue;
      }
    }
    const quoteRest = depth < 2 && /^>>> ?(.*)$/.exec(line);
    if (quoteRest || (depth < 2 && /^> /.test(line))) {
      const quoted: string[] = [];
      if (quoteRest) { quoted.push(quoteRest[1], ...lines.slice(at + 1)); at = lines.length; }
      else { for (; at < lines.length && /^> ?/.test(lines[at]); at++) quoted.push(lines[at].replace(/^> ?/, '')); at -= 1; }
      put(<blockquote className="space-y-1.5 border-l-[3px] border-slate-300 pl-3 text-slate-600">{blocks(quoted.join('\n'), mentions, depth + 1)}</blockquote>);
      continue;
    }
    const heading = /^(#{1,3}) +(.+)$/.exec(line);
    if (heading) { put(<p role="heading" aria-level={heading[1].length + 2} className={`${HEADING[heading[1].length - 1]} break-words pt-2 font-bold leading-snug first:pt-0`}>{inline(heading[2], mentions)}</p>); continue; }
    const small = /^-# +(.+)$/.exec(line);
    if (small) { put(<p className="break-words text-xs text-slate-500">{inline(small[1], mentions)}</p>); continue; }
    const item = /^( *)([-*]|\d{1,4}\.) +(.+)$/.exec(line);
    if (item) {
      // 序号照原文写，不交给浏览器重新编号
      put(<div className="flex gap-2 break-words" style={{ paddingLeft: `${Math.min(Math.floor(item[1].length / 2), 4)}rem` }}>
        <span className="shrink-0 tabular-nums text-slate-500">{/\d/.test(item[2]) ? item[2] : '•'}</span><span className="min-w-0 flex-1">{inline(item[3], mentions)}</span>
      </div>);
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    paragraph.push(line);
  }
  flush();
  return nodes;
}

const DiscordText: React.FC<{ text: string; mentions?: Mentions; className?: string }> = ({ text, mentions = NO_MENTIONS, className = '' }) => {
  const nodes = React.useMemo(() => blocks(text.slice(0, MAX_PARSED).replace(/\r\n?/g, '\n'), mentions), [text, mentions]);
  return (
    <div className={`select-text space-y-1.5 text-sm leading-6 text-slate-700 ${className}`}>
      {nodes}
      {text.length > MAX_PARSED && <p className="whitespace-pre-wrap break-words">{text.slice(MAX_PARSED)}</p>}
    </div>
  );
};

export default DiscordText;
