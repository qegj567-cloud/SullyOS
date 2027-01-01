import { COLLABORATION_MAKER_MAP, CUSTOM_APP_SOURCE_DIVIDER } from './makers';
import { outcomeTypeLabel } from './outcomes';
import { CollaborationStore } from './store';
import type { CollaborationAttachment, CollaborationInstallableArtifact, CollaborationMakerKind, CollaborationMessage, CollaborationOutcome } from './types';

/** 代替内嵌图片数据的短代号。模型原样写回时由 restoreWorkMedia 换回原图。 */
const MEDIA_CODE = /sully-media:(\d+)/g;
// 短的内嵌图（几百字符的小图标）不值得换，换了模型反而看不到内容
const EMBEDDED_MEDIA = /data:[\w.+-]+\/[\w.+-]+(?:;[\w.=-]+)*;base64,[A-Za-z0-9+/=_-]{400,}/g;

export interface CurrentWork {
  /** 接在最后一条用户消息后面的文字。 */
  text: string;
  /** 短代号 → 原来的数据。 */
  media: ReadonlyMap<string, string>;
}

/**
 * 作品内容写成多行原文：含换行或较长的文字字段单独成段，不转义；其余留在 JSON 里。
 * App 照它的作品块写法（manifest、分隔线、源码）。
 */
const readableWork = (artifact: CollaborationInstallableArtifact): string => {
  const { payload } = artifact;
  if (artifact.kind === 'custom-app') {
    return `${JSON.stringify(payload.manifest, null, 2)}\n${CUSTOM_APP_SOURCE_DIVIDER}\n${String(payload.code ?? '')}`;
  }
  const sections: string[] = [];
  const take = (value: unknown, path: string): unknown => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
      const at = path ? `${path}.${key}` : key;
      if (typeof item === 'string' && (item.includes('\n') || item.length > 120)) {
        sections.push(`字段 ${at}：\n${item}`);
        return [];
      }
      return [[key, take(item, at)]];
    }));
  };
  const rest = take(payload, '') as Record<string, unknown>;
  return [...(Object.keys(rest).length ? [JSON.stringify(rest, null, 2)] : []), ...sections].join('\n\n');
};

interface WorkRef {
  attachment?: CollaborationAttachment;
  outcome?: CollaborationOutcome;
}

/**
 * 正在改的是哪一件：选了制作类型时，是本窗口这一类里最近的一件；没选时是最近的一件，不分种类。
 * 没写完、格式有误、没导出来的也算，它们的原文只有结局里有。
 */
export const findCurrentWork = (messages: CollaborationMessage[], makerKind?: CollaborationMakerKind): WorkRef | null => {
  for (const message of [...messages].reverse()) {
    if (message.role !== 'assistant') continue;
    const outcomes = message.outcomes ?? [];
    const works: WorkRef[] = [
      ...(message.attachments ?? []).map(attachment => ({ attachment, outcome: outcomes.find(item => item.attachmentId === attachment.id) })),
      ...outcomes.filter(outcome => !outcome.attachmentId && outcome.source).map(outcome => ({ outcome })),
    ];
    const found = works.reverse().find(({ attachment, outcome }) => !makerKind
      || (attachment?.installableKind ?? outcome?.kind) === makerKind
      || (!attachment && !outcome?.kind && !outcome?.format)); // 坏得连种类都认不出来的，就是这一类没写成的那份
    if (found) return found;
  }
  return null;
};

const STATE_TEXT: Partial<Record<CollaborationOutcome['status'], string>> = {
  unfinished: '它还没有写完，以下是已经写出的部分。用户要求继续时，接着完成它，并输出一份完整的作品块。',
  malformed: '它上次的格式有误，没有生成作品。以下是当时写出的原文。',
  'export-failed': '以下是它的完整正文。',
};

/** 每次发请求时从附件本体读出当前这一版。没有可附的作品、或本体读不到时返回 null，请求照常发送。 */
export const readCurrentWork = async (
  messages: CollaborationMessage[],
  makerKind?: CollaborationMakerKind,
  readAsset: (assetId: string) => Promise<Blob | null> = CollaborationStore.getAsset,
): Promise<CurrentWork | null> => {
  const { attachment, outcome } = findCurrentWork(messages, makerKind) ?? {};
  // 普通文件的文字已经在历史里，不再附一遍；没写完的例外，历史里只有前半份
  if (attachment && attachment.kind !== 'installable' && outcome?.status !== 'unfinished') return null;
  let body = outcome?.source;
  if (!body) {
    if (!attachment) return null;
    try {
      const blob = await readAsset(attachment.assetId);
      if (!blob) throw new Error('附件本体不存在');
      body = readableWork(JSON.parse(await blob.text()) as CollaborationInstallableArtifact);
    } catch (error) {
      console.warn('[协同工作] 当前作品读取失败，本轮不附它的内容', { assetId: attachment.assetId, kind: attachment.installableKind }, error);
      return null;
    }
  }
  const media = new Map<string, string>();
  const codes = new Map<string, string>();
  body = body.replace(EMBEDDED_MEDIA, data => {
    if (!codes.has(data)) {
      const code = `sully-media:${codes.size + 1}`;
      codes.set(data, code);
      media.set(code, data);
    }
    return codes.get(data)!;
  });
  const title = attachment?.name || outcome?.title || '未命名';
  const type = attachment?.installableKind ? COLLABORATION_MAKER_MAP[attachment.installableKind].label : outcomeTypeLabel(outcome ?? {});
  const problems = outcome?.status === 'invalid' ? outcome.problems ?? [] : [];
  return {
    media,
    text: [
      '[以下由应用提供，不是用户说的话，不要在对话里提到它]',
      `${makerKind ? '正在制作的作品' : '本窗口最近的作品'}：《${title}》（${type}）。${attachment && outcome?.status === 'malformed' ? '它已经生成，但内容可能不完整。以下是当时写出的原文。' : (outcome && STATE_TEXT[outcome.status]) || '以下是它当前的完整内容。'}以这份为准，对话里出现过的其他版本可能已经过时。`,
      '用户要求修改时，没有提到的部分保持原样，并按制作规范输出完整的作品块。',
      ...(problems.length ? [`应用检查出的问题：\n${problems.map(problem => `- ${problem}`).join('\n')}`] : []),
      ...(media.size ? ['内容里 sully-media:1 这样的写法代表一张已有的图片，保留这张图时照原样写回。'] : []),
      `----- 内容开始 -----\n${body}\n----- 内容结束 -----`,
    ].join('\n'),
  };
};

/** 把模型写回的短代号换成原来的图片数据。不认识的代号原样留下，由作品检查报出来。 */
export const restoreWorkMedia = (text: string, media: ReadonlyMap<string, string>): string => (
  media.size ? text.replace(MEDIA_CODE, code => media.get(code) ?? code) : text
);

/**
 * 历史里的旧作品只留一行说明，写进下一条用户消息。不写在角色自己的消息里：
 * 角色会照着自己说过的话写，看到那一行就可能以为写一行也算交付。
 */
export const pastWorkRecord = (message: CollaborationMessage): string => {
  const outcomes = message.outcomes ?? [];
  const lines = [
    ...(message.attachments ?? []).filter(attachment => attachment.kind === 'installable').map(attachment => {
      const label = attachment.installableKind ? COLLABORATION_MAKER_MAP[attachment.installableKind].label : '可安装作品';
      const status = outcomes.find(outcome => outcome.attachmentId === attachment.id)?.status;
      return `上一条回复交付了《${attachment.name}》（${label}），由应用保存${status === 'invalid' ? '，没有通过检查' : status === 'malformed' || status === 'unfinished' ? '，内容可能有误' : ''}。`;
    }),
    ...(message.attachments ?? []).filter(attachment => attachment.kind === 'artifact' && ['malformed', 'unfinished'].includes(outcomes.find(outcome => outcome.attachmentId === attachment.id)?.status ?? ''))
      .map(attachment => `上一条回复的文件《${attachment.name}》已经生成，但内容可能不完整。`),
    ...outcomes.filter(outcome => !outcome.attachmentId && (outcome.source || outcome.kind || outcome.format)).map(outcome => {
      const name = `上一条回复里的《${outcome.title || '未命名'}》（${outcomeTypeLabel(outcome)}）`;
      if (outcome.status === 'unfinished') return `${name}没有写完，用户还没有拿到它。`;
      if (outcome.status === 'export-failed') return `${name}正文完整，但没能导出成文件。`;
      return `${name}格式有误，用户还没有拿到它。`;
    }),
  ];
  return lines.length ? `[应用记录，不是用户说的话：${lines.join('')}]` : '';
};
