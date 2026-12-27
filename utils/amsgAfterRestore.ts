/**
 * 恢复备份之后跟主动消息云端对账，两种备份格式共用。
 *
 * 恢复会换掉整套角色，云端却还停在恢复前：已经不存在的角色名下的任务到点照样生成、照样推送、照样消耗额度，
 * 留下来的角色用的还是恢复前的快照。恢复当场网络可能不通，页面也马上要刷新，所以恢复时只在本机记账，
 * 重启后再做，做成了才销账：
 * - 清理无主角色：记一个标记，由 AmsgOwnerConflictNotice 启动后调 cleanUpCloudAfterRestore；
 * - 刷新留下来的角色：记进各用户自己的待传底账，由 resumePendingAmsgStateSync 补传。
 *   快照只能在打开着那个用户时打包，恢复了好几个用户时，其余用户的角色等切换过去才刷新。
 */
import { ActiveMsgClient, assertTasksCarryCharId, isLlmCredentialsReady } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import { purgeCloudCharById } from './amsg2CharCleanup';
import { AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY, discardCloudCheck, readCloudCheck } from './amsgCloudCheckMark';
import { isAmsg2GloballyEnabled } from './amsgGlobalGate';
import { parseCharCredId } from './amsgLlmCredentials';
import { markRestoredSpacePending } from './amsgStateSync';
import { IMPORT_IN_PROGRESS_KEY } from './backupImportPolicy';
import { parseLifeReminderTarget } from './lifeReminderCore';
import { prepareLocalDocumentsForSpaces } from './localDocuments';
import { withSharedAssetLock } from './sharedAssetLock';
import { allSpaceCharacters, spaceCharacterIds } from './userSpaceCloudSettings';
import { SESSION_SPACE_ID } from './userSpaces';

/**
 * 恢复写完、页面刷新之前调用。没有连接 Worker 时什么都不记。
 * charactersReplaced：整套角色有没有被换掉。仅媒体的恢复没有换，不清理，只刷新快照（补回的表情要进提示词）。
 * 「迁入为新用户」不调用：原有的角色都还在，新角色的主动消息都是关着的。
 */
export const noteCloudCheckAfterRestore = async (spaceIds: string[], charactersReplaced: boolean): Promise<void> => {
  try {
    const workerUrl = (await ActiveMsgStore.getGlobalConfig()).workerUrl?.trim();
    if (!workerUrl) return;
    if (charactersReplaced) localStorage.setItem(AMSG_OWNER_CHECK_AFTER_IMPORT_LS_KEY, workerUrl);
    for (const id of spaceIds) markRestoredSpacePending(id, await spaceCharacterIds(id));
  } catch (error) {
    // 本机数据已经恢复好了，记不上账不能让恢复算作失败
    console.warn('[amsg2] 恢复后没能登记云端对账，云端可能留有已不存在的角色', error);
  }
};

/**
 * 有待办的对账时，取消无主角色的云端任务，清掉它们的云端上下文和凭据。没做完就抛错，标记留着，下次启动再来。
 * 恢复备份就是放弃恢复前的内容，这些任务属于一起放弃的部分，所以直接清理，不另外询问。
 */
export const cleanUpCloudAfterRestore = async (): Promise<void> => {
  const workerUrl = readCloudCheck();
  if (workerUrl === null) return;
  const config = await ActiveMsgStore.getGlobalConfig();
  if (config.workerUrl?.trim() !== workerUrl) { discardCloudCheck(); return; }
  if (!isAmsg2GloballyEnabled(config)) return;

  // 先读云端、后读本机名单：反过来的话，两次读取之间新建的角色会被当成无主。
  const tasks = await ActiveMsgClient.listAllTasks();
  // Worker 过旧时所有任务都没有角色编号，分不出谁是无主的
  assertTasksCarryCharId(tasks);
  let credentials: Array<{ credId: string }> = [];
  try {
    credentials = await ActiveMsgClient.listLlmCredentials();
  } catch (error) {
    // 旧 Worker 没有凭据表，这一步必然失败，不能因此永远销不了账
    if (await isLlmCredentialsReady()) throw error;
    console.warn('[amsg2] 恢复后读取云端凭据清单失败，仅按任务清单清理', error);
  }
  // 云端由所有用户空间共用，名单必须是全部空间的。任何一个空间读不出来都会抛错，这次就不清理。
  // 恢复全程占着独占锁，拿共享锁就要等它结束（另一个标签页里的也算），不会读到只换了一半的名单。
  const known = await withSharedAssetLock('shared', async () => {
    // 两个标记都在本机文档库里，其他标签页刚写的要重新读一遍才看得到
    await prepareLocalDocumentsForSpaces([SESSION_SPACE_ID]);
    if (localStorage.getItem(IMPORT_IN_PROGRESS_KEY) !== null) throw new Error('有一次恢复没有完成，角色名单不完整');
    const ids = new Set((await allSpaceCharacters()).map(char => char.id));
    // 等锁、读库的这段时间里标记作废了，说明名单已经不可信
    return readCloudCheck() === workerUrl ? ids : null;
  });
  if (!known) return;

  const orphans = new Set<string>();
  const failures: unknown[] = [];
  for (const task of tasks) {
    if (typeof task?.uuid !== 'string') continue;
    const owner = typeof task.charId === 'string' ? task.charId : '';
    // 没有写明角色的不动，可能属于仍在用的角色（换过主密钥后解不开的就是这样）。
    // 应用自己发的提醒不属于任何角色，由生活记录按恢复后的设置重新对齐
    if (!owner || known.has(owner) || parseLifeReminderTarget(owner)) continue;
    orphans.add(owner);
    try { await ActiveMsgClient.cancelTask(task.uuid); } catch (error) { failures.push(error); }
  }
  // 只配过 API、没排过任务的角色只在凭据清单里露面，角色编号编在 credId 里
  for (const { credId } of credentials) {
    const charId = parseCharCredId(credId)?.charId;
    if (charId && !known.has(charId)) orphans.add(charId);
  }
  // 取消任务只让它不再触发。角色卡、最近对话和凭据行还留在云端，本机没有这个角色之后再没有别的路径会清
  for (const charId of orphans) {
    const result = await purgeCloudCharById(charId);
    if (result.status !== 'cleared') failures.push(result.status === 'failed' ? result.error : new Error('主动消息连接不可用'));
  }
  if (failures.length > 0) throw new Error(`恢复后有 ${failures.length} 项云端内容没有清理`, { cause: failures[0] });
  discardCloudCheck();
};
