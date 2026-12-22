// 应用管理详情页里的几块：已经给出的授权（逐项收回）、调模型的询问方式和次数上限、识图和语音合成的次数上限、召回记忆和自动写入的每日上限、联网用的密钥。
// 设计见 docs/custom-apps.md「应用管理」「调模型」「识图与语音合成」「写入」。
// 收回是可逆的，不弹确认；关掉「每次都先问我」是长期授权、会花钱，要先确认；删掉的密钥找不回来，也先确认。
// 密钥的值不回显，这里只知道填没填。
import React, { useState } from 'react';
import { useOS } from '../../context/OSContext';
import type { ConfirmRequestOptions } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { setCustomAppGrants, setCustomAppModelLimits, setCustomAppSecret, type CustomAppSummary } from '../../utils/customApps/installed';
import { grantedCharacterIds, parseWriteNoAsk, revokeCustomAppCharacter, revokeCustomAppMediaNoAsk, revokeCustomAppNetworkHost, revokeCustomAppWriteNoAsk, stepsWithCurrent } from '../../utils/customApps/grantEdits';
import { getCustomAppModelUsage } from '../../utils/customApps/modelUsage';
import {
  MEMORY_RECALL_PER_DAY_DEFAULT, MEMORY_RECALL_PER_DAY_STEPS, MODEL_KIND_LIMITS,
  WRITE_AUTO_PER_DAY_DEFAULT, WRITE_AUTO_PER_DAY_STEPS,
} from '../../utils/customApps/limits';
import { CUSTOM_APP_MODEL_KINDS, modelPurposeKind, type CustomAppGrants as Grants, type CustomAppModelKind, type CustomAppModelLimits } from '../../utils/customApps/types';
import { MODEL_KIND_TEXT } from './CustomAppModelPill';
import Modal, { MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import Switch from '../os/Switch';
import { FIELD_CLASS, FIELD_HELP_CLASS } from '../os/fieldStyles';
import { ApiInput } from '../settings/ApiInput';
import SettingsSelect from '../settings/SettingsSelect';
import { trackCustomAppAutoWriteLimit, trackCustomAppWriteNoAskRevoked } from '../../utils/customAppAnalytics';
import { CharacterAvatar } from './CustomAppPromptLayer';

const READ_PERMISSIONS = ['characters', 'user.profile', 'chat.read', 'memory.recall', 'calendar.read'] as const;

const card = 'rounded-2xl bg-white border border-slate-100 p-4';
const sectionTitle = 'mb-2 text-xs font-bold text-slate-500';
const revokeButton = 'shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600 active:scale-95 transition-transform';

interface Props {
  app: CustomAppSummary;
  /** 详情页的写入包装：失败时弹 toast。 */
  run(action: () => Promise<void>, failure: string): Promise<boolean>;
  requestConfirm(options: ConfirmRequestOptions): Promise<boolean>;
}

const FAILURE = '没改成功，请稍后再试';

const GrantsCard: React.FC<Props> = ({ app, run }) => {
  const { characters } = useOS();
  const { grants } = app;
  const save = (next: Grants) => void run(() => setCustomAppGrants(app.id, next), FAILURE);
  const characterIds = grantedCharacterIds(grants);
  const writeNoAsk = grants.writeNoAsk ?? [];
  const mediaNoAsk = grants.mediaNoAsk ?? [];
  const networkHosts = grants.networkHosts ?? [];
  const characterName = (id: string | undefined) => (id === undefined ? '' : characters.find((item) => item.id === id)?.name ?? '已删除的角色');

  return (
    <section className={card}>
      <h2 className={sectionTitle}>已给出的授权</h2>
      {!grants.userProfile && characterIds.length === 0 && writeNoAsk.length === 0 && mediaNoAsk.length === 0 && networkHosts.length === 0 ? (
        <p className="text-sm text-slate-400">还没有给过任何授权</p>
      ) : (
        <ul className="space-y-3">
          {grants.userProfile && (
            <li className="flex items-center justify-between gap-3">
              <span className="text-sm text-slate-700">你的名字和人设</span>
              <button onClick={() => save({ ...grants, userProfile: false })} className={revokeButton}>收回</button>
            </li>
          )}
          {characterIds.map((id) => {
            // 角色删了，或迁入为独立用户后编号全换了，都找不到；照样列出来让人收回。
            const character = characters.find((item) => item.id === id);
            const name = character?.name ?? '已删除的角色';
            const extras = [grants.chatRead?.includes(id) && '最近聊天', grants.memoryRecall?.includes(id) && '记忆', grants.calendarRead?.includes(id) && '纪念日'].filter(Boolean);
            return (
              <li key={id} className="flex items-center gap-3">
                <CharacterAvatar name={name} avatar={character?.avatar} className={`w-9 h-9 rounded-full text-sm ${character ? '' : 'opacity-50'}`} />
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-sm ${character ? 'text-slate-700' : 'text-slate-400'}`}>{name}</p>
                  {extras.length > 0 && <p className="mt-0.5 truncate text-xs text-slate-400">还能读{extras.join('、')}</p>}
                </div>
                <button onClick={() => save(revokeCustomAppCharacter(grants, id))} className={revokeButton}>收回</button>
              </li>
            );
          })}
          {writeNoAsk.map((key) => {
            const { purposeId, characterId } = parseWriteNoAsk(key);
            // 包更新后入口没了也照样列出来让人收回
            const label = app.writePurposes.find((item) => item.id === purposeId)?.label ?? '已移除的入口';
            const name = characterName(characterId);
            return (
              <li key={key} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-700">{label}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">写入不再询问{name && ` · ${name}`}</p>
                </div>
                <button
                  onClick={() => void run(() => setCustomAppGrants(app.id, revokeCustomAppWriteNoAsk(grants, key)), FAILURE).then((ok) => { if (ok) trackCustomAppWriteNoAskRevoked(); })}
                  className={revokeButton}
                >收回</button>
              </li>
            );
          })}
          {mediaNoAsk.map((key) => {
            const { purposeId, characterId } = parseWriteNoAsk(key);
            // 包更新后用途没了也照样列出来让人收回
            const purpose = app.modelPurposes.find((item) => item.id === purposeId);
            const name = characterName(characterId);
            return (
              <li key={`media:${key}`} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-700">{purpose?.label ?? '已移除的用途'}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">{purpose ? `${MODEL_KIND_TEXT[modelPurposeKind(purpose)]}不再提醒` : '不再提醒'}{name && ` · ${name}`}</p>
                </div>
                <button onClick={() => save(revokeCustomAppMediaNoAsk(grants, key))} className={revokeButton}>收回</button>
              </li>
            );
          })}
          {networkHosts.map((host) => (
            <li key={`host:${host}`} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="break-all text-sm text-slate-700">{host}</p>
                <p className="mt-0.5 text-xs text-slate-400">允许连接</p>
              </div>
              <button onClick={() => save(revokeCustomAppNetworkHost(grants, host))} className={revokeButton}>收回</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/**
 * 一行次数上限：左边名字和今天已用，右边选档位。label 在同一张卡里要唯一，它也是下拉框的无障碍名字。
 * onSaved：写库成功后调，目前只有自动写入的上限拿它报统计。
 */
const LimitRow: React.FC<Pick<Props, 'app' | 'run'> & {
  label: string; todayUsed: number | null; value: number; steps: number[]; limit: keyof CustomAppModelLimits; onSaved?: (value: number) => void;
}> = ({
  app, run, label, todayUsed, value, steps, limit, onSaved,
}) => (
  <div className="flex items-center justify-between gap-3">
    <div className="min-w-0">
      <p className="text-sm text-slate-700">{label}</p>
      {todayUsed !== null && <p className="mt-0.5 text-xs text-slate-400">今天已用 {todayUsed} 次</p>}
    </div>
    <div className="w-28 shrink-0">
      <SettingsSelect
        label={label}
        value={String(value)}
        options={stepsWithCurrent(steps, value).map((n) => ({ value: String(n), label: n === 0 ? '不允许' : `${n} 次` }))}
        onChange={(next) => void run(() => setCustomAppModelLimits(app.id, { ...app.modelLimits, [limit]: Number(next) }), FAILURE).then((ok) => { if (ok) onSaved?.(Number(next)); })}
      />
    </div>
  </div>
);

const RecallCard: React.FC<Props> = ({ app, run }) => (
  <section className={`${card} space-y-4`}>
    <h2 className="text-xs font-bold text-slate-500">召回记忆</h2>
    <LimitRow
      app={app}
      run={run}
      label="每天最多"
      todayUsed={getCustomAppModelUsage(app.id).recall ?? 0}
      value={app.modelLimits.recallPerDay ?? MEMORY_RECALL_PER_DAY_DEFAULT}
      steps={MEMORY_RECALL_PER_DAY_STEPS}
      limit="recallPerDay"
    />
  </section>
);

/** 今天各类型用了几次：对话、识图、语音合成的自动和手动。 */
const USAGE_OF: Record<CustomAppModelKind, (used: ReturnType<typeof getCustomAppModelUsage>) => { auto: number; user: number }> = {
  chat: (used) => ({ auto: used.auto, user: used.user }),
  vision: (used) => ({ auto: used.visionAuto ?? 0, user: used.visionUser ?? 0 }),
  speech: (used) => ({ auto: used.speechAuto ?? 0, user: used.speechUser ?? 0 }),
};
const KIND_TITLE: Record<CustomAppModelKind, string> = { chat: '调模型', vision: MODEL_KIND_TEXT.vision, speech: MODEL_KIND_TEXT.speech };

/** 一种调用类型的一块：三个次数上限；对话那块顶上多一个「每次都先问我」。 */
const ModelCard: React.FC<Props & { kind: CustomAppModelKind }> = ({ app, run, requestConfirm, kind }) => {
  const askEachTime = !app.grants.modelNoAsk;
  const used = USAGE_OF[kind](getCustomAppModelUsage(app.id));
  const limits = MODEL_KIND_LIMITS[kind];
  const valueOf = (item: typeof limits.auto) => app.modelLimits[item.field] ?? item.fallback;

  const setAsk = async (next: boolean) => {
    if (!next && !(await requestConfirm({
      title: '不再逐次询问？',
      message: `之后「${app.name}」调模型不再问你，会直接消耗你的 API 额度。`,
      confirmText: '不再询问',
      variant: 'warning',
    }))) return;
    await run(() => setCustomAppGrants(app.id, { ...app.grants, modelNoAsk: !next }), FAILURE);
  };
  const limitRow = (label: string, todayUsed: number | null, item: typeof limits.auto) => (
    <LimitRow app={app} run={run} label={label} todayUsed={todayUsed} value={valueOf(item)} steps={item.steps} limit={item.field} />
  );

  return (
    <section className={`${card} space-y-4`}>
      <h2 className="text-xs font-bold text-slate-500">{KIND_TITLE[kind]}</h2>
      {kind === 'chat' && (
        <div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-slate-700">每次都先问我</span>
            <Switch aria-label="每次都先问我" checked={askEachTime} onChange={(next) => void setAsk(next)} />
          </div>
          {!askEachTime && <p className="mt-1 text-xs text-amber-600">它调模型不会再问你，会直接消耗你的 API 额度</p>}
        </div>
      )}
      {limitRow('自动每天最多', used.auto, limits.auto)}
      {limitRow('手动每天最多', used.user, limits.userDaily)}
      {limitRow('手动每分钟最多', null, limits.userMinute)}
    </section>
  );
};

const WriteCard: React.FC<Props> = ({ app, run }) => (
  <section className={`${card} space-y-4`}>
    <h2 className="text-xs font-bold text-slate-500">写入</h2>
    <LimitRow
      app={app}
      run={run}
      label="自动每天最多"
      todayUsed={getCustomAppModelUsage(app.id).autoWrite ?? 0}
      value={app.modelLimits.autoWritePerDay ?? WRITE_AUTO_PER_DAY_DEFAULT}
      steps={WRITE_AUTO_PER_DAY_STEPS}
      limit="autoWritePerDay"
      onSaved={trackCustomAppAutoWriteLimit}
    />
  </section>
);

/** 包里登记的每把密钥一行：填、改、删。label 来自包，发往哪里由宿主照登记的主机写。 */
const SecretsCard: React.FC<Props> = ({ app, run, requestConfirm }) => {
  const [editing, setEditing] = useState<{ secret: CustomAppSummary['secrets'][number]; value: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const close = () => setEditing(null);
  useLocalBackHandler(() => { close(); return true; }, 40, !!editing);

  const save = async () => {
    if (!editing?.value.trim() || saving) return;
    setSaving(true);
    if (await run(() => setCustomAppSecret(app.id, editing.secret.id, editing.value), FAILURE)) close();
    setSaving(false);
  };
  const remove = async (secret: CustomAppSummary['secrets'][number]) => {
    if (!(await requestConfirm({ title: '删除此密钥？', message: `「${secret.label}」删除后无法恢复。`, confirmText: '删除' }))) return;
    await run(() => setCustomAppSecret(app.id, secret.id, ''), FAILURE);
  };

  return (
    <section className={card}>
      <h2 className={sectionTitle}>密钥</h2>
      <ul className="space-y-3">
        {app.secrets.map((secret) => (
          <li key={secret.id} className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm text-slate-700">{secret.label}</p>
              <p className="mt-0.5 break-all text-xs text-slate-400">{secret.host} · {secret.filled ? '已填' : '未填'}</p>
            </div>
            <button onClick={() => setEditing({ secret, value: '' })} className={revokeButton}>{secret.filled ? '修改' : '填写'}</button>
            {secret.filled && <button onClick={() => void remove(secret)} className="shrink-0 rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-600 active:scale-95 transition-transform">删除</button>}
          </li>
        ))}
      </ul>
      <Modal
        isOpen={!!editing}
        title={editing?.secret.filled ? '修改密钥' : '填写密钥'}
        onClose={close}
        footer={<button onClick={() => void save()} disabled={saving || !editing?.value.trim()} className={MODAL_PRIMARY_BUTTON_CLASS}>保存</button>}
      >
        {editing && (
          <>
            <p className="mb-2 break-words text-sm text-slate-700">{editing.secret.label}</p>
            <ApiInput
              type="password"
              autoFocus
              aria-label={editing.secret.label}
              value={editing.value}
              onChange={(event) => setEditing({ ...editing, value: event.target.value })}
              onKeyDown={(event) => { if (event.key === 'Enter') void save(); }}
              className={FIELD_CLASS}
            />
            <p className={`${FIELD_HELP_CLASS} break-all`}>仅发送至 {editing.secret.host}</p>
          </>
        )}
      </Modal>
    </section>
  );
};

/** 申请了对应权限才出现；一块都不用显示时什么都不画。 */
const CustomAppGrants: React.FC<Props> = (props) => {
  const { permissions, grants, writePurposes, modelPurposes, secrets } = props.app;
  // 只申请了写入、识图、语音合成或联网的 App 没有读取类授权可列，但过审的可能留下「不再询问」「不再提醒」和允许连接的主机
  const hasGrants = READ_PERMISSIONS.some((permission) => permissions.includes(permission))
    || (grants.writeNoAsk?.length ?? 0) > 0 || (grants.mediaNoAsk?.length ?? 0) > 0 || (grants.networkHosts?.length ?? 0) > 0;
  // 登记了哪种类型的用途才画哪一块（manifest 校验保证用途和权限一一对应）
  const kinds = CUSTOM_APP_MODEL_KINDS.filter((kind) => modelPurposes.some((purpose) => modelPurposeKind(purpose) === kind));
  return (
    <>
      {hasGrants && <GrantsCard {...props} />}
      {permissions.includes('memory.recall') && <RecallCard {...props} />}
      {kinds.map((kind) => <ModelCard key={kind} {...props} kind={kind} />)}
      {permissions.includes('write') && writePurposes.some((purpose) => purpose.trigger === 'auto') && <WriteCard {...props} />}
      {secrets.length > 0 && <SecretsCard {...props} />}
    </>
  );
};

export default CustomAppGrants;
