import React, { useState } from 'react';
import type { CharacterProfile } from '../../types';
import { hasDatePortraits } from '../../utils/companionAvatar';
import { roleCameraView, roleChibi, type RoleCameraChoice } from '../../utils/roleCamera';
import { trackEvent } from '../../utils/analytics';
import { CallChoice } from './CallChoice';

const sourceNames = { configured: '跟随角色', date: '见面立绘', chibi: 'Chibi', model: '动态模型' } as const;

export function useRoleCamera(char?: CharacterProfile | null) {
  const [setting, setSetting] = useState<{ id?: string; choice: RoleCameraChoice; enabled: boolean }>();
  const { choice, enabled } = setting && setting.id === char?.id ? setting : { choice: 'configured' as const, enabled: true };
  return { choice, enabled, view: roleCameraView(char, choice, enabled),
    select: (next: RoleCameraChoice) => {
      if (!Object.prototype.hasOwnProperty.call(sourceNames, next) || choice === next) return;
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
  if (configured === 'upload' || configured === 'avatar') options.unshift({ value: 'configured', label: configured === 'upload' ? '已上传的立绘' : '角色头像' });
  const value = camera.choice === 'configured' && options.some(option => option.value === configured)
    ? configured as RoleCameraChoice : camera.choice;
  return <CallChoice label="角色镜头形象" value={value} options={options} onChange={camera.select}/>;
}
