import SettingsSelect from '../settings/SettingsSelect';
import React from 'react';
import type { BankMochiPetConfig } from '../../types';
import BankMochiPetSvg, {
    MOCHI_BODY_COLORS,
    MOCHI_EARS,
    MOCHI_FACES,
    MOCHI_FANTASY_BACKS,
    MOCHI_PATTERNS,
    MOCHI_PRESET_TEMPLATES,
    MOCHI_STAFF_PROPS,
    rollRandomFantasyMochi,
} from './BankMochiPetSvg';

export function CafePetDesigner({
    value,
    onChange,
}: {
    value: BankMochiPetConfig;
    onChange: (config: BankMochiPetConfig) => void;
}) {
    return (
        <div className="cafe-pet-designer">
            <div className="cafe-pet-stage">
                <BankMochiPetSvg config={value} className="cafe-pet-model" />
                <button
                    type="button"
                    className="cafe-pet-dice"
                    onClick={() => onChange(rollRandomFantasyMochi())}
                >
                    ✦ 随机捏一只
                </button>
            </div>
            <div className="cafe-swatches" role="group" aria-label="团子颜色">
                {MOCHI_BODY_COLORS.map((c) => (
                    <button
                        type="button"
                        key={c.id}
                        title={c.label}
                        aria-label={c.label}
                        aria-pressed={value.bodyColor === c.id}
                        style={{ background: c.fill }}
                        onClick={() => onChange({ ...value, bodyColor: c.id })}
                    />
                ))}
            </div>
            <div className="cafe-pet-controls">
                <div className="cafe-picker-field">
                    预设底型
                    <SettingsSelect label="团子造型" value={MOCHI_PRESET_TEMPLATES.find(p => Object.entries(p.config).every(([key, v]) => value[key as keyof BankMochiPetConfig] === v))?.name || ''}
                                options={MOCHI_PRESET_TEMPLATES.map(p => ({value:p.name, label:p.name}))} onChange={name => { const preset = MOCHI_PRESET_TEMPLATES.find(p => p.name === name); if (preset) onChange({...preset.config}); }} />
                </div>
                <div className="cafe-picker-field">
                    花纹
                    <SettingsSelect label="花纹" value={value.pattern || ''}
                                options={MOCHI_PATTERNS.map(o => ({value:o.id, label:o.label}))} onChange={id => onChange({...value, pattern: id as BankMochiPetConfig['pattern']})} />
                </div>
                <div className="cafe-picker-field">
                    耳角
                    <SettingsSelect label="耳角" value={value.ears || ''}
                                options={MOCHI_EARS.map(o => ({value:o.id, label:o.label}))} onChange={id => onChange({...value, ears: id as BankMochiPetConfig['ears']})} />
                </div>
                <div className="cafe-picker-field">
                    表情
                    <SettingsSelect label="表情" value={value.face || ''}
                                options={MOCHI_FACES.map(o => ({value:o.id, label:o.label}))} onChange={id => onChange({...value, face: id as BankMochiPetConfig['face']})} />
                </div>
                <div className="cafe-picker-field">
                    翼尾
                    <SettingsSelect label="翼尾" value={value.fantasyBack || ''}
                                options={MOCHI_FANTASY_BACKS.map(o => ({value:o.id, label:o.label}))} onChange={id => onChange({...value, fantasyBack: id as BankMochiPetConfig['fantasyBack']})} />
                </div>
                <div className="cafe-picker-field">
                    配饰
                    <SettingsSelect label="配饰" value={value.staffProp || ''}
                                options={MOCHI_STAFF_PROPS.map(o => ({value:o.id, label:o.label}))} onChange={id => onChange({...value, staffProp: id as BankMochiPetConfig['staffProp']})} />
                </div>
            </div>
        </div>
    );
}
