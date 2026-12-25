// 更新后没能自动沿用的授权：逐项写明沿用会恢复什么，按钮由调用方放（应用管理的详情页、启动前问必需权限的弹窗）。
// 设计见 docs/custom-apps.md「更新后的授权」。名单确认现在这个包是另一位作者的，整块不画。
import React from 'react';
import { useOS } from '../../context/OSContext';
import { heldGrantsOffer } from '../../utils/customApps/grantCarry';
import { useInstalledCustomApps, type CustomAppSummary } from '../../utils/customApps/installed';
import { readStoredCustomAppReviewList } from '../../utils/customApps/reviewList';
import type { CustomAppGrants } from '../../utils/customApps/types';
import { CustomAppGrantRowList, useCustomAppGrantRows } from './CustomAppGrantRows';
import { CUSTOM_APP_SCENE_TEXT } from './CustomAppPermissions';

/** 点了沿用、但名单刚确认这个包是另一位作者的。 */
export const HELD_GRANTS_REFUSED_TEXT = '此版本与更新前的版本不是同一作者，无法沿用上次的授权';

/** 比「已授予的权限」多几行：调模型的询问方式和「供角色使用」的开关平时画在别的卡片里。 */
const HeldGrantList: React.FC<{ app: CustomAppSummary; grants: CustomAppGrants }> = ({ app, grants }) => {
  const { characters, groups } = useOS();
  const rows = [
    ...useCustomAppGrantRows(app, grants),
    ...(grants.modelNoAsk ? [{ key: 'model', title: '调用模型', detail: '不再询问，直接消耗你的 API 额度' }] : []),
    ...(grants.shortcutCharacters ?? []).map((id) => ({ key: `private:${id}`, title: characters.find((item) => item.id === id)?.name ?? '已删除的角色', detail: `供角色使用 · ${CUSTOM_APP_SCENE_TEXT['chat.private']}` })),
    ...(grants.shortcutGroups ?? []).map((id) => ({ key: `group:${id}`, title: groups.find((item) => item.id === id)?.name ?? '已删除的群聊', detail: `供角色使用 · ${CUSTOM_APP_SCENE_TEXT['group.groupChat']}` })),
  ];
  return <CustomAppGrantRowList rows={rows} />;
};

const CustomAppHeldGrants: React.FC<{ appId: string; className?: string; listClassName?: string; children: React.ReactNode }> = ({ appId, className, listClassName, children }) => {
  const app = useInstalledCustomApps().apps.find((item) => item.id === appId);
  const offer = app && heldGrantsOffer(app, readStoredCustomAppReviewList());
  if (!offer) return null;
  return (
    <section className={className}>
      <h2 className="mb-2 text-xs font-bold text-slate-500">上次的授权</h2>
      {!offer.authorConfirmed && <p className="mb-3 text-xs text-amber-700">无法确认此版本与更新前的版本出自同一作者</p>}
      <div className={listClassName}><HeldGrantList app={app} grants={offer.grants} /></div>
      <div className="mt-4 flex gap-3">{children}</div>
    </section>
  );
};

export default CustomAppHeldGrants;
