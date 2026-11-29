import React, { useState } from 'react';
import type { CharacterProfile } from '../../types';
import { hasDatePortraits } from '../../utils/companionAvatar';
import { roleCameraView, roleChibi, type RoleCameraChoice } from '../../utils/roleCamera';
import { trackEvent } from '../../utils/analytics';
import { CallChoice } from './CallChoice';

const sourceNames = { configured: '跟随角色', date: '见面立绘', chibi: 'Chibi', model: '动态模型' } as const;

export function useRoleCamera(char?: CharacterProfile | null, saveVideoChoice?: (value: RoleCameraChoice) => void) {
  const [setting, setSetting] = useState<{ id?: string; choice: RoleCameraChoice; enabled: boolean }>();
  const local = setting?.id === char?.id ? setting : undefined;
  const videoChoice = char?.companionAvatar?.videoCallCameraChoice ?? 'configured';
  const choice = saveVideoChoice ? videoChoice : local?.choice ?? 'configured';
  const enabled = local?.enabled ?? true;
  const effective = choice === 'configured' ? videoChoice : choice;
  return { choice, enabled, followsVideo: !saveVideoChoice, view: roleCameraView(char, effective, enabled),
    select: (next: RoleCameraChoice) => {
      if (!Object.prototype.hasOwnProperty.call(sourceNames, next) || choice === next) return;
      saveVideoChoice?.(next);
      setSetting({ id: char?.id, choice: next, enabled });
      trackEvent('切换角色镜头形象', { 形象: sourceNames[next] });
    },
    toggle: () => {
      setSetting({ id: char?.id, choice, enabled: !enabled });
      trackEvent('开关角色镜头', { 状态: enabled ? '关' : '开' });
    } };
}

export function RoleCameraSelect({ char, camera }: { char?: CharacterProfile | null; camera: ReturnType<typeof useRoleCamera> }) {
  const configured = roleCameraView(char, 'configured', true);
  const options: {value: RoleCameraChoice; label: string; disabled?: boolean}[] = [
    { value: 'date', label: '见面立绘', disabled: !hasDatePortraits(char) },
    { value: 'chibi', label: 'Chibi 小人', disabled: !roleChibi(char) },
    { value: 'model', label: char?.videoAvatar?.format === 'vrm' ? 'VRM 模型' : 'Live2D 模型', disabled: !char?.videoAvatar },
  ];
  options.unshift({ value: 'configured', label: camera.followsVideo ? '跟随视频通话设置'
    : configured === 'upload' ? '已上传的立绘' : configured === 'avatar' ? '角色头像' : '使用已配置的形象' });
  return <CallChoice label="角色镜头形象" value={camera.choice} options={options} onChange={camera.select}/>;
}
