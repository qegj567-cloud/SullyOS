import React, {useEffect, useMemo, useState} from 'react';
import {PetObservationSettings} from './PetObservationSettings';
import {useOS} from '../../context/OSContext';
import {INSTALLED_APPS} from '../../constants';
import {AppID} from '../../types';
import PetApiSlotEditor from './PetApiSlotEditor';
import {readSlot, saveSlot, type Slot} from '../../utils/desktopPet/commentary';
import type {PetState} from '../../utils/desktopPet/state';
import './tideSettings.css';

export function PetSettings({state, change}: {state: PetState; change: (update: (s: PetState) => void) => void}) {
    const {apiPresets, addToast} = useOS();
    const [slot, setSlot] = useState<Slot | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [appQuery, setAppQuery] = useState('');

    useEffect(() => {
        let live = true;
        void readSlot().then(
            s => {
                if (live) {
                    setSlot(s);
                    setLoaded(true);
                }
            },
            () => addToast('桌宠 API 读取失败', 'error'),
        );
        return () => {
            live = false;
        };
    }, []);

    const allApps = useMemo(
        () => [
            {id: AppID.Launcher, name: '桌面'},
            ...INSTALLED_APPS.filter(a => a.id !== AppID.CharCreatorDev && a.id !== AppID.Launcher),
        ],
        [],
    );

    const visibleApps = useMemo(() => {
        const q = appQuery.trim().toLowerCase();
        return q ? allApps.filter(a => a.name.toLowerCase().includes(q)) : allApps;
    }, [allApps, appQuery]);

    return (
        <section className="pet-settings">
            <PetObservationSettings state={state} apps={allApps} change={change}/>
            <div className="pet-card pet-local">
                <label className="pet-setting">
                    <span>
                        <b className="tide-setting-title">
                            <svg aria-hidden="true" viewBox="0 0 28 28">
                                <path d="M23 9c4 7-2 14-11 14l-6 3 1-5C-2 15 3 5 13 5c4 0 8 1 10 4Z" opacity=".24"/>
                                <path d="M24 3q0 4 4 5-4 0-4 5-1-5-5-5 4-1 5-5ZM9 13c0-2 2-2 2 0v2c0 2-2 2-2 0Zm7 0c0-2 2-2 2 0v2c0 2-2 2-2 0Z"/>
                            </svg>
                            本地碎碎念
                        </b>
                        <small>出勤时，伙伴约每分钟挑一句本地台词。无需联网，也不看屏幕。</small>
                    </span>
                    <input
                        type="checkbox"
                        className="pet-switch"
                        checked={state.auto}
                        onChange={e => {
                            const value = e.target.checked;
                            change(s => {
                                s.auto = value;
                            });
                        }}
                    />
                </label>
            </div>

            <details className="pet-mute-details">
                <summary>
                    <span className="tide-setting-title">
                        <svg aria-hidden="true" viewBox="0 0 28 28">
                            <path d="M14 2Q8 6 3 6q0 15 11 20Q25 21 25 6q-5 0-11-4Z" opacity=".24"/>
                            <path d="M16 14a3 3 0 1 0-4 0l-1 5h6Z"/>
                        </svg>
                        回避的 App
                    </span>
                    <span>{state.muted.length} 个</span>
                </summary>
                <p className="pet-hint">在勾选的应用里，桌宠会暂停碎碎念、手动观察和自动观察。密码框、锁屏和密钥区始终屏蔽。</p>
                <input
                    type="search"
                    value={appQuery}
                    onChange={e => setAppQuery(e.target.value)}
                    placeholder="筛选应用名称…"
                    aria-label="筛选回避的应用"
                    className="pet-inline-search"
                />
                <div className="pet-mute-grid">
                    {!visibleApps.length && <p className="pet-hint" role="status">没找到匹配的应用</p>}
                    {visibleApps.map(a => (
                        <label className={'pet-mute-item' + (state.muted.includes(a.id) ? ' is-muted' : '')} key={a.id}>
                            <span>{a.name}</span>
                            <input
                                type="checkbox"
                                className="pet-switch"
                                checked={state.muted.includes(a.id)}
                                onChange={() =>
                                    change(s => {
                                        s.muted = s.muted.includes(a.id)
                                            ? s.muted.filter(id => id !== a.id)
                                            : [...s.muted, a.id];
                                    })
                                }
                            />
                        </label>
                    ))}
                </div>
            </details>

            <details className="tide-pet-api" data-pet-private>
                <summary>
                    <span className="tide-setting-title">
                        <svg aria-hidden="true" viewBox="0 0 28 28">
                            <path d="M16 2Q5 1 3 12T13 26q10 1 12-11Q13 19 16 2Z" opacity=".28"/>
                            <path d="M21 2Q20 8 15 8q5 1 6 6 1-5 6-6-5 0-6-6ZM12 12q0 4-4 4 4 1 4 5 1-4 5-5-4 0-5-4Z"/>
                        </svg>
                        桌宠专用 API
                    </span>
                    <span>{!loaded ? '可选' : slot?.presetId ? '使用预设' : slot ? '自定义' : '默认'}</span>
                </summary>
                <p className="pet-hint">语料工坊、旅行来信和角色借眼共用此配置，也可单独选择预设。自己的桌宠默认跟随全局对话 API，角色桌宠优先跟随角色的对话 API。桌宠单独填写的密钥只保存在本机当前用户空间，换设备需重新填写。</p>
                {loaded && (
                    <PetApiSlotEditor
                        value={slot}
                        presets={apiPresets}
                        onCommit={async next => {
                            await saveSlot(next);
                            setSlot(next);
                        }}
                    />
                )}
            </details>
        </section>
    );
}
