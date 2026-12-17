// 应用管理详情页里的几块：已经给出的授权（逐项收回）、调模型的询问方式和每日上限、召回记忆和自动写入的每日上限。
// 设计见 docs/custom-apps.md「应用管理」「调模型」「写入」。
// 收回是可逆的，不弹确认；关掉「每次都先问我」是长期授权、会花钱，要先确认。
import React from 'react';
import { useOS } from '../../context/OSContext';
import type { ConfirmRequestOptions } from '../../hooks/useConfirmDialog';
import { setCustomAppGrants, setCustomAppModelLimits, type CustomAppSummary } from '../../utils/customApps/installed';
import { grantedCharacterIds, parseWriteNoAsk, revokeCustomAppCharacter, revokeCustomAppWriteNoAsk, stepsWithCurrent } from '../../utils/customApps/grantEdits';
import { getCustomAppModelUsage } from '../../utils/customApps/modelUsage';
import {
  MEMORY_RECALL_PER_DAY_DEFAULT, MEMORY_RECALL_PER_DAY_STEPS,
  MODEL_AUTO_PER_DAY_DEFAULT, MODEL_AUTO_PER_DAY_STEPS, MODEL_USER_PER_DAY_DEFAULT, MODEL_USER_PER_DAY_STEPS, MODEL_USER_PER_MINUTE_DEFAULT, MODEL_USER_PER_MINUTE_STEPS,
  WRITE_AUTO_PER_DAY_DEFAULT, WRITE_AUTO_PER_DAY_STEPS,
} from '../../utils/customApps/limits';
import type { CustomAppGrants as Grants, CustomAppModelLimits } from '../../utils/customApps/types';
import Switch from '../os/Switch';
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

  return (
    <section className={card}>
      <h2 className={sectionTitle}>已给出的授权</h2>
      {!grants.userProfile && characterIds.length === 0 && writeNoAsk.length === 0 ? (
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
            const characterName = characterId === undefined ? '' : characters.find((item) => item.id === characterId)?.name ?? '已删除的角色';
            return (
              <li key={key} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-700">{label}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">写入不再询问{characterName && ` · ${characterName}`}</p>
                </div>
                <button
                  onClick={() => void run(() => setCustomAppGrants(app.id, revokeCustomAppWriteNoAsk(grants, key)), FAILURE).then((ok) => { if (ok) trackCustomAppWriteNoAskRevoked(); })}
                  className={revokeButton}
                >收回</button>
              </li>
            );
          })}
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

const ModelCard: React.FC<Props> = ({ app, run, requestConfirm }) => {
  const askEachTime = !app.grants.modelNoAsk;
  const used = getCustomAppModelUsage(app.id);
  const autoPerDay = app.modelLimits.autoPerDay ?? MODEL_AUTO_PER_DAY_DEFAULT;
  const userPerDay = app.modelLimits.userPerDay ?? MODEL_USER_PER_DAY_DEFAULT;
  const userPerMinute = app.modelLimits.userPerMinute ?? MODEL_USER_PER_MINUTE_DEFAULT;

  const setAsk = async (next: boolean) => {
    if (!next && !(await requestConfirm({
      title: '不再逐次询问？',
      message: `之后「${app.name}」调模型不再问你，会直接消耗你的 API 额度。`,
      confirmText: '不再询问',
      variant: 'warning',
    }))) return;
    await run(() => setCustomAppGrants(app.id, { ...app.grants, modelNoAsk: !next }), FAILURE);
  };
  const limitRow = (label: string, todayUsed: number | null, value: number, steps: number[], key: keyof CustomAppModelLimits) => (
    <LimitRow app={app} run={run} label={label} todayUsed={todayUsed} value={value} steps={steps} limit={key} />
  );

  return (
    <section className={`${card} space-y-4`}>
      <h2 className="text-xs font-bold text-slate-500">调模型</h2>
      <div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-slate-700">每次都先问我</span>
          <Switch aria-label="每次都先问我" checked={askEachTime} onChange={(next) => void setAsk(next)} />
        </div>
        {!askEachTime && <p className="mt-1 text-xs text-amber-600">它调模型不会再问你，会直接消耗你的 API 额度</p>}
      </div>
      {limitRow('自动每天最多', used.auto, autoPerDay, MODEL_AUTO_PER_DAY_STEPS, 'autoPerDay')}
      {limitRow('手动每天最多', used.user, userPerDay, MODEL_USER_PER_DAY_STEPS, 'userPerDay')}
      {limitRow('手动每分钟最多', null, userPerMinute, MODEL_USER_PER_MINUTE_STEPS, 'userPerMinute')}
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

/** 申请了对应权限才出现；一块都不用显示时什么都不画。 */
const CustomAppGrants: React.FC<Props> = (props) => {
  const { permissions, grants, writePurposes } = props.app;
  // 只申请了写入的 App 没有读取类授权可列，但过审的可能留下写入的「不再询问」
  const hasGrants = READ_PERMISSIONS.some((permission) => permissions.includes(permission)) || (grants.writeNoAsk?.length ?? 0) > 0;
  return (
    <>
      {hasGrants && <GrantsCard {...props} />}
      {permissions.includes('memory.recall') && <RecallCard {...props} />}
      {permissions.includes('model') && <ModelCard {...props} />}
      {permissions.includes('write') && writePurposes.some((purpose) => purpose.trigger === 'auto') && <WriteCard {...props} />}
    </>
  );
};

export default CustomAppGrants;
