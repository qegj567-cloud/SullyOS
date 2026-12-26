import React, {useState} from 'react';
import {CaretRight} from '@phosphor-icons/react';
import {ColorWheel} from '../../experiments/chibi/ColorWheel';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {petEvent} from '../../utils/desktopPet/actions';
import {changePets} from '../../utils/desktopPet/store';
import {parsePetTheme, petThemeHex, petThemes, type PetTheme} from '../../utils/desktopPet/theme';
import {TideSheet} from './PetTide';
import {petThemeStyle} from './petThemeStyle';

const title = '悬浮桌宠主题色';

function parseHex(text: string) {
    const hex = text.trim();
    return parsePetTheme(hex.startsWith('#') ? hex : '#' + hex);
}

function Bubble({theme}: {theme: PetTheme}) {
    return <div className="pet-theme-preview" data-pet-theme={theme} style={petThemeStyle(theme) as React.CSSProperties}>
        <span className="pet-balloon-tag">桌宠</span>
        <span className="pet-balloon-body">今天也陪着你。</span>
    </div>;
}

export function PetThemeControl({theme}: {theme: PetTheme}) {
    const [draft, setDraft] = useState<PetTheme | null>(null);
    const [text, setText] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    const invalid = text !== null && !parseHex(text);
    const choose = (next: PetTheme) => {
        setText(null);
        setFailed(false);
        setDraft(next);
    };
    const cancel = () => { if (!saving) setDraft(null); };
    useLocalBackHandler(() => { cancel(); return true; }, 80, draft !== null);
    const apply = async () => {
        if (!draft || saving || invalid) return;
        if (draft === theme) return cancel();
        setSaving(true);
        try {
            await changePets(s => { s.theme = draft; });
            petEvent('应用桌宠主题色');
            setDraft(null);
        } catch (error) {
            console.warn('[随行桌宠] 保存 desktop_pet_v1.theme 失败', error);
            petEvent('主题色写入失败');
            setFailed(true);
        } finally {
            setSaving(false);
        }
    };

    return <>
        <button className="pet-tide-row" type="button" aria-haspopup="dialog" aria-expanded={draft !== null}
            onClick={() => { choose(theme); petEvent('打开桌宠色盘'); }}>
            {title}<span><i className="pet-theme-sample" style={{backgroundColor: petThemeHex(theme)}}/><CaretRight/></span>
        </button>
        {draft && <TideSheet label={title} className="pet-theme-picker" close={cancel}>
            <div className="pet-tide-sheet-head">
                <button type="button" disabled={saving} onClick={cancel}>取消</button>
                <h2>{title}</h2>
                <button type="button" disabled={saving || invalid} onClick={apply}>{saving ? '保存中' : '应用'}</button>
            </div>
            <fieldset disabled={saving} className="pet-theme-controls">
                <div className="pet-theme-swatches" role="group" aria-label="预设色">
                    {petThemes.map(({id, label}) => <button key={id} type="button" className="pet-theme-dot"
                        aria-label={label} title={label} aria-pressed={draft === id} onClick={() => choose(id)}>
                        <i className="pet-theme-sample" style={{backgroundColor: petThemeHex(id)}}/>
                    </button>)}
                </div>
                <ColorWheel label="桌宠主题" value={petThemeHex(draft)}
                    onBegin={() => setText(null)} onEnd={() => {}}
                    onChange={value => { const next = parseHex(value); if (next) choose(next); }}
                    renderResult={hex => <div className="pet-theme-result">
                        <Bubble theme={hex === petThemeHex(draft) ? draft : parseHex(hex) ?? draft}/>
                        <label>HEX<input type="text" maxLength={7} autoComplete="off" spellCheck={false}
                            value={text ?? hex.toUpperCase()} aria-invalid={invalid}
                            onFocus={e => e.currentTarget.select()}
                            onChange={e => {
                                const input = e.currentTarget.value;
                                const next = parseHex(input);
                                setText(input);
                                if (next) setDraft(next);
                                setFailed(false);
                            }}/>
                        </label>
                    </div>}/>
            </fieldset>
            {invalid && <p role="alert">请输入 6 位十六进制色值，如 #7897DD。</p>}
            {failed && <p role="alert">未能保存主题色，请重试。</p>}
        </TideSheet>}
    </>;
}
