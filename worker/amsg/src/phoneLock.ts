/**
 * 替角色锁定、解锁手机（docs/app-lock.md「云端生成的回复」）。
 *
 * 手机上的糯米机这时多半没打开，所以真机那一半在这里当场执行，结果挂在原来的指令上交给手机，
 * 手机据此只补糯米机自己那一半。手机上的锁是不是这个角色的，看 Latch 返回的 reference。
 */
import { lockPhone, unlockPhone, type LatchAccess } from '../../../utils/latch';
import type { AmsgFirePack } from '../../../utils/amsgFirePack';
import type { RoundDecision } from './agentic';
import type { Directive } from './classifier';

/** 一次 fire 里和手机锁有关的状态，挂在 FireStash 上。 */
export interface PhoneLockStash {
  access: LatchAccess;
  reference: string;
  /** 本轮锁上的那把的到期时刻，连同 reference 认得出是它。回复没能交给手机时要解开。 */
  heldUntil?: number;
  /** 正在请求 Latch。总时限到了上游不等 hook，收尾时要先等它有结果。 */
  running?: Promise<unknown>;
  /** 收尾时中止：之后不再发新的请求。 */
  closing: AbortController;
}

/** 没连接 Latch、或角色没开「允许 TA 上锁」（那样的包里没有 reference）时是 null。 */
export const createPhoneLockStash = (key: string | undefined, pack: AmsgFirePack): PhoneLockStash | null =>
  key && pack.phoneLockReference ? { access: { key }, reference: pack.phoneLockReference, closing: new AbortController() } : null;

const runDirectives = async (directives: Directive[], stash: PhoneLockStash, identity: string): Promise<Directive[]> => {
  const now = Date.now();
  const out: Directive[] = [];
  for (const [index, d] of directives.entries()) {
    if (stash.closing.signal.aborted) break;
    if (d.type === 'app_lock' && d.kind === 'phone') {
      const until = now + d.minutes * 60_000;
      // 一条回复里照抄的同一把锁只锁一次，不然会自己覆盖自己、白推送一次
      if (stash.heldUntil === until) continue;
      const phone = await lockPhone(stash.access, {
        preset: d.target, until, note: d.note, reference: stash.reference, identity: `${identity}|${index}`, signal: stash.closing.signal,
      });
      // 结果未知的也算：可能已经锁上了
      if (phone.ok || phone.reason === 'unknown') stash.heldUntil = until;
      out.push({ ...d, phone });
    } else if (d.type === 'app_unlock' && !d.target) {
      const phone = await unlockPhone(stash.access, (lock) => lock.reference === stash.reference);
      if (phone.ok) stash.heldUntil = undefined;
      out.push({ ...d, phone });
    } else {
      out.push(d);
    }
  }
  return out;
};

/** 在确定这条回复（或只有动作的结果）要发出之后调用。不抛错：Latch 出问题时消息照常发。 */
export const applyPhoneLocks = async (decision: RoundDecision, stash: PhoneLockStash | null, identity: string): Promise<RoundDecision> => {
  if (!stash) return decision;
  const run = async (directives: Directive[]): Promise<Directive[]> => {
    const running = runDirectives(directives, stash, identity);
    stash.running = running;
    return running;
  };
  if (decision.decision === 'skip-push' && decision.sideEffects) {
    return { ...decision, sideEffects: { ...decision.sideEffects, directives: await run(decision.sideEffects.directives) } };
  }
  if (decision.decision !== 'finish') return decision;
  const last = decision.pushPayloads.at(-1);
  const metadata = last?.metadata as { directives?: Directive[] } | undefined;
  if (!metadata?.directives) return decision;
  return {
    ...decision,
    pushPayloads: [...decision.pushPayloads.slice(0, -1), { ...last, metadata: { ...metadata, directives: await run(metadata.directives) } }],
  };
};

/**
 * 一次 fire 收尾。reachesPhone：带指令的那一段确定会到手机。到不了的（取消、超时、要整条重来、末段没推出去）
 * 解开本轮锁上的锁。尽力而为，解不开时手机下次同步会认领，用户看得到、能解除。
 */
export const settlePhoneLocks = async (stash: PhoneLockStash | null, reachesPhone: boolean): Promise<void> => {
  if (!stash) return;
  stash.closing.abort();
  await stash.running;
  if (reachesPhone || stash.heldUntil === undefined) return;
  const until = stash.heldUntil;
  stash.heldUntil = undefined;
  await unlockPhone(stash.access, (lock) => lock.reference === stash.reference && Date.parse(lock.until ?? '') === until);
};
