// 把一份授权记录列成一行一行：「已授予的权限」和「上次的授权」共用，写法保持一致。设计见 docs/custom-apps.md「应用管理」。
// 入口、用途和主机的文字来自包，只当纯文字显示。
import React from 'react';
import { useOS } from '../../context/OSContext';
import type { CustomAppSummary } from '../../utils/customApps/installed';
import { grantedCharacterIds, parseWriteNoAsk, revokeCustomAppCharacter, revokeCustomAppMediaNoAsk, revokeCustomAppNetworkHost, revokeCustomAppWriteNoAsk } from '../../utils/customApps/grantEdits';
import { modelPurposeKind, type CustomAppGrants } from '../../utils/customApps/types';
import TokenImg from '../os/TokenImg';
import { customAppInitial } from './CustomAppIcon';
import { MODEL_KIND_TEXT } from './CustomAppModelPill';

/** 角色头像；没有头像时用名字首字。 */
export const CharacterAvatar: React.FC<{ name: string; avatar?: string; className: string }> = ({ name, avatar, className }) => avatar
  ? <TokenImg value={avatar} alt="" className={`${className} object-cover shrink-0`} />
  : <div className={`${className} bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0`}>{customAppInitial(name)}</div>;

export interface CustomAppGrantRow {
  key: string;
  title: string;
  detail?: string;
  /** 按角色的一行才有。missing：角色删了，或迁入为独立用户后编号全换了。 */
  character?: { avatar?: string; missing: boolean };
  /** 收回这一行之后的授权记录。 */
  revoked: CustomAppGrants;
}

/** 挑过的角色、用户资料、各种「不再询问」和允许连接的主机。包更新后入口或用途没了、角色找不到了，也照样列出来让人收回。 */
export function useCustomAppGrantRows(app: Pick<CustomAppSummary, 'writePurposes' | 'modelPurposes'>, grants: CustomAppGrants): CustomAppGrantRow[] {
  const { characters } = useOS();
  const nameOf = (id: string) => characters.find((item) => item.id === id)?.name ?? '已删除的角色';
  const withName = (text: string, id: string | undefined) => (id === undefined ? text : `${text} · ${nameOf(id)}`);
  return [
    ...(grants.userProfile ? [{ key: 'profile', title: '你的名字和人设', revoked: { ...grants, userProfile: false } }] : []),
    ...grantedCharacterIds(grants).map((id) => {
      const character = characters.find((item) => item.id === id);
      const extras = [grants.chatRead?.includes(id) && '最近聊天', grants.memoryRecall?.includes(id) && '记忆', grants.calendarRead?.includes(id) && '纪念日'].filter(Boolean);
      return {
        key: `character:${id}`, title: nameOf(id), ...(extras.length ? { detail: `另可读取${extras.join('、')}` } : {}),
        character: { avatar: character?.avatar, missing: !character }, revoked: revokeCustomAppCharacter(grants, id),
      };
    }),
    ...(grants.writeNoAsk ?? []).map((key) => {
      const { purposeId, characterId } = parseWriteNoAsk(key);
      return { key: `write:${key}`, title: app.writePurposes.find((item) => item.id === purposeId)?.label ?? '已移除的入口', detail: withName('写入不再询问', characterId), revoked: revokeCustomAppWriteNoAsk(grants, key) };
    }),
    ...(grants.mediaNoAsk ?? []).map((key) => {
      const { purposeId, characterId } = parseWriteNoAsk(key);
      const purpose = app.modelPurposes.find((item) => item.id === purposeId);
      return { key: `media:${key}`, title: purpose?.label ?? '已移除的用途', detail: withName(purpose ? `${MODEL_KIND_TEXT[modelPurposeKind(purpose)]}不再提醒` : '不再提醒', characterId), revoked: revokeCustomAppMediaNoAsk(grants, key) };
    }),
    ...(grants.networkHosts ?? []).map((host) => ({ key: `host:${host}`, title: host, detail: '允许连接', revoked: revokeCustomAppNetworkHost(grants, host) })),
  ];
}

export const CustomAppGrantRowList: React.FC<{ rows: readonly Omit<CustomAppGrantRow, 'revoked'>[]; action?(index: number): React.ReactNode }> = ({ rows, action }) => (
  <ul className="space-y-3">
    {rows.map(({ key, title, detail, character }, index) => (
      <li key={key} className="flex items-center gap-3">
        {character && <CharacterAvatar name={title} avatar={character.avatar} className={`w-9 h-9 rounded-full text-sm ${character.missing ? 'opacity-50' : ''}`} />}
        <div className="min-w-0 flex-1">
          <p className={`${key.startsWith('host:') ? 'break-all' : 'truncate'} text-sm ${character?.missing ? 'text-slate-500' : 'text-slate-700'}`}>{title}</p>
          {detail && <p className="mt-0.5 truncate text-xs text-slate-500">{detail}</p>}
        </div>
        {action?.(index)}
      </li>
    ))}
  </ul>
);
