import { LIFE_REMINDER_NAMESPACE, parseLifeReminderTarget } from '../../../utils/lifeReminderCore';
import { INSTANT_INPUT_NAMESPACE, parseInstantInputEnvelope } from './instantInput';
import { diagnosticRunId, DIAGNOSTIC_NAMESPACE } from '../../../utils/amsgReproduction';
import { parseToolPack } from '../../../utils/amsgToolPack';
import { parseCharCredId } from '../../../utils/amsgLlmCredentials';
import { AMSG_STATE_NAMESPACE_PREFIX, unpackStateValue } from '../../../utils/amsgFirePack';
import { isSidechannelKey } from '../../../utils/amsgClientStateDelete';
import { parsePlateJobInput } from '../../../utils/amsgPlateJob';
import { CLOUD_GEN_NAMESPACE, parseCloudGenJobInput, readCloudGenDateReplyCharId } from '../../../utils/amsgCloudGenJob';
import { CHAT_BLOB_NAMESPACE } from '../../../utils/amsgChatBlobs';
import { parseNoticeTarget } from '../../../utils/noticeTarget';

export interface SullyCloudResourceInput {
  type: string;
  namespace?: string;
  key?: string;
  value?: unknown;
  credId?: string;
  payload?: unknown;
  task?: unknown;
}

export interface SullyCloudOwnership {
  owner: { type: string; id: string; label?: string } | null;
  kind: string | null;
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined;

const character = (id: string, kind: string, label?: string): SullyCloudOwnership => ({
  owner: { type: 'character', id, ...(label ? { label } : {}) }, kind,
});

/** 只按云端已有的结构化身份识别；不解析正文里的人名，也不读取浏览器资料。 */
export async function resolveSullyCloudOwnership(input: SullyCloudResourceInput): Promise<SullyCloudOwnership | null> {
  const diagnosticId = input.type === 'state' && input.namespace === DIAGNOSTIC_NAMESPACE
    ? diagnosticRunId({ amsgDiagnosticRunId: input.key?.split(':')[0] })
    : diagnosticRunId(record(record(input.payload).metadata)) ?? diagnosticRunId(record(record(input.task).metadata));
  if (diagnosticId) return { owner: { type: 'diagnostic', id: diagnosticId, label: '主动消息复现' }, kind: 'diagnostic' };
  if (input.type === 'state') {
    // 聊天图片按内容存一份，同一张可能被几个角色的对话引用，不归任何单个角色：删角色不连带清，
    // 按保留期过期。不挂 owner 也是为了不让它出现在「按角色彻底移除」里——给它一个共用 owner 的话，
    // 那个 owner 被停用后补传会被一直拒写。
    if (input.namespace === CHAT_BLOB_NAMESPACE) return { owner: null, kind: 'chat-blob' };
    if (input.namespace === INSTANT_INPUT_NAMESPACE && typeof input.value === 'string') {
      const envelope = parseInstantInputEnvelope(input.value);
      return envelope ? character(envelope.charId, 'instant-input') : null;
    }
    if (input.namespace === 'amsg:attachments' && typeof input.value === 'string') {
      try {
        const envelope = record(JSON.parse(input.value));
        const owner = record(envelope.owner);
        const id = text(owner.id);
        if (envelope.version === 1 && owner.type === 'character' && id) return character(id, 'sidechannel');
      } catch { /* 旧异常附件没有可证明的角色归属。 */ }
      return null;
    }
    if (input.namespace?.startsWith(AMSG_STATE_NAMESPACE_PREFIX)) {
      const id = input.namespace.slice(AMSG_STATE_NAMESPACE_PREFIX.length);
      if (!id) return null;
      const kind = input.key === 'fire_pack' || input.key === 'tool_pack' ? 'context'
        : isSidechannelKey(input.key ?? '') ? 'sidechannel' : 'character-state';
      let label: string | undefined;
      if (input.key === 'tool_pack' && typeof input.value === 'string') {
        try { label = text(parseToolPack(await unpackStateValue(input.value))?.charName); } catch { /* 身份仍由命名空间确定。 */ }
      }
      return character(id, kind, label);
    }
    if (input.namespace === 'amsg:global' || input.namespace === LIFE_REMINDER_NAMESPACE) {
      return { owner: null, kind: 'global-state' };
    }
    if (input.namespace === 'amsg:job' && input.key?.startsWith('plate:') && typeof input.value === 'string') {
      try {
        const job = parsePlateJobInput(await unpackStateValue(input.value));
        return job ? character(job.charId, 'job-input', job.charName) : null;
      } catch { return null; }
    }
    if (input.namespace === CLOUD_GEN_NAMESPACE && typeof input.value === 'string') {
      const replyCharId = readCloudGenDateReplyCharId(input.key);
      if (replyCharId) return character(replyCharId, 'job-result');
      try {
        const job = parseCloudGenJobInput(await unpackStateValue(input.value));
        return job ? character(job.charId, 'job-input', job.charName) : null;
      } catch { return null; }
    }
  }
  if (input.type === 'subscription') return { owner: null, kind: 'global-subscription' };
  if (input.type === 'credential') {
    const parsed = parseCharCredId(input.credId ?? '');
    return parsed ? character(parsed.charId, `credential-${parsed.purpose}`) : null;
  }
  if (input.type === 'task' || input.type === 'outbox') {
    const rawPayload = record(input.payload);
    const payload = text(record(rawPayload.metadata).charId) || text(rawPayload.charId) ? rawPayload : record(input.task);
    const metadata = record(payload.metadata);
    const target = text(metadata.charId) ?? text(payload.charId);
    if (!target) return null;
    // 云端生成的结果在角色编号那一格写的可能是点通知后的去处，角色编号在去处里。
    const id = parseNoticeTarget(target)?.charId ?? target;
    // 应用自己发的提醒借用了角色编号那一格，不属于任何角色。
    if (parseLifeReminderTarget(id)) return { owner: null, kind: 'global-state' };
    const kind = input.type === 'outbox'
      ? text(payload.resultKind) || text(metadata.resultKind) ? 'job-result' : 'message-result'
      : text(metadata.amsgKind) ? 'background-job' : text(payload.messageSubtype) ?? 'scheduled-message';
    return character(id, kind, text(payload.contactName) ?? text(payload.charName));
  }
  return null;
}
