import React, {useEffect, useRef, useState} from 'react';
import {ImageSquare} from '@phosphor-icons/react';
import {isSelfPet} from '../../utils/desktopPet/self';
import type {CharacterProfile} from '../../types';
import type {PetState} from '../../utils/desktopPet/state';
import {petEvent} from '../../utils/desktopPet/actions';
import {
    androidPetOwner, androidPetStatus, openAndroidPetPermission, startAndroidPet, stopAndroidPet,setAndroidPetScreenshots,
    hasSavedScreenshotFolder, type AndroidPetStatus,
} from '../../utils/desktopPet/androidPet';

interface Props {
    char?: CharacterProfile;
    members: CharacterProfile[];
    size: number;
    state?: PetState;
    loading: boolean;
}

export function AndroidPetControl({char, members, state, size, loading}: Props) {
    const [status, setStatus] = useState<AndroidPetStatus>();
    const [busy, setBusy] = useState<'pet'|'folder'>();
    const [prompt, setPrompt] = useState(false);
    const [folderHint, setFolderHint] = useState('');
    const chooser = useRef<HTMLButtonElement>(null);
    const choosing = useRef(false);
    const [error, setError] = useState('');
    const generation = useRef(0);
    const reading = useRef(0);
    const requested = useRef(false);
    async function refresh() {
        // The system picker can return focus before its final permission result.
        if (document.hidden || choosing.current) return;
        const turn = ++reading.current;
        try {
            const next = await androidPetStatus();
            if (turn !== reading.current) return;
            setStatus(next);
            setError('');
            if (!next.activePetId || next.screenshots) {
                setPrompt(false);
                setFolderHint('');
            }
            if (requested.current) {
                requested.current = false;
                if (!next.granted) petEvent('悬浮窗未授权');
            }
        } catch {
            if (turn !== reading.current) return;
            setStatus(undefined);
            setError('暂时无法读取桌宠状态，请重试。');
            petEvent('悬浮状态失败');
        }
    }
    useEffect(() => {
        setBusy(undefined);
        setPrompt(false);
        setFolderHint('');
        void refresh();
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            generation.current++;
            choosing.current = false;
            requested.current = false;
            reading.current++;
            window.removeEventListener('focus', refresh);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [char?.id]);

    const active = !!status?.activePetId;
    const owner = status && androidPetOwner(status);
    const name = members.find(c => c.id === owner)?.name;
    const self = isSelfPet(active ? owner : char?.id);
    const canChoose = !!(active && owner && !self && status?.canShare);
    const enabled = canChoose && !!status?.screenshots;
    const remembered = !self && hasSavedScreenshotFolder(status);
    const ask = prompt && canChoose && !enabled;
    useEffect(() => {
        if (!ask) return;
        chooser.current?.focus({preventScroll:true});
        chooser.current?.scrollIntoView?.({block:'nearest'});
    }, [ask]);

    async function toggle() {
        if (busy) return;
        if (!status) return refresh();
        const turn = ++generation.current;
        reading.current++;
        setBusy('pet');
        setPrompt(false);
        setFolderHint('');
        setError('');
        try {
            if (active) {
                const next = await stopAndroidPet();
                if (turn !== generation.current) return;
                reading.current++;
                setStatus(next);
                petEvent('收回手机桌宠');
            } else if (char && !status.granted) {
                requested.current = true;
                const result = await openAndroidPetPermission();
                if (turn !== generation.current) return;
                if (result.granted) setStatus(result);
                petEvent('打开悬浮授权');
            } else if (char) {
                const result = await startAndroidPet(char, size, () => turn === generation.current, state);
                if (turn !== generation.current) return;
                if (result) {
                    reading.current++;
                    setStatus(result);
                    setPrompt(!!result.canShare && !result.screenshots);
                    petEvent('放到手机桌面');
                } else {
                    setError('请停留在此页，待桌宠准备完成后再返回手机桌面。');
                }
            }
        } catch {
            if (turn !== generation.current) return;
            requested.current = false;
            petEvent(active ? '收回手机桌宠失败' : status.granted ? '放到手机桌面失败' : '打开悬浮授权失败');
            setError(active ? '收回失败，请重试或从通知栏收回。' : status.granted ?
                '未能放出，请检查悬浮窗权限，并使用已保存的造型或本机图片。' : '请在系统设置中允许本应用显示在其他应用上层。');
        } finally {
            if (turn === generation.current) setBusy(undefined);
        }
    }

    async function toggleShots(enable:boolean) {
        if (!status || busy || (!canChoose && (enable || active || !remembered))) return;
        const turn = ++generation.current;
        reading.current++;
        choosing.current = true;
        setBusy('folder');
        setFolderHint('');
        setError('');
        try {
            const next = await setAndroidPetScreenshots(status,enable);
            if (turn !== generation.current) return;
            setStatus(next);
            if (next.activePetId !== status.activePetId) {
                setPrompt(false);
                setError('桌宠已收回，请重新开启后再设置。');
            } else if (next.cancelled) {
                setFolderHint('已取消选择，截图提醒仍未开启。');
            } else if (!!next.screenshots === enable) {
                setPrompt(false);
                petEvent(enable ? '开启截图提醒' : '关闭截图提醒');
            } else {
                setFolderHint(enable ? '尚未获得截图文件夹权限，请重新选择并允许。' : '未能关闭，请重试。');
                petEvent('截图提醒失败');
            }
        } catch (reason) {
            if (turn !== generation.current) return;
            setFolderHint(!enable ? '未能关闭，请重试。' :
                reason instanceof Error && reason.message === '请选择本机的截图文件夹'
                    ? '所选文件夹有误，请选择保存截图的子文件夹。'
                    : '无法读取截图文件夹，请检查目录和访问权限后重试。');
            petEvent('截图提醒失败');
        } finally {
            if (turn === generation.current) {
                choosing.current = false;
                setBusy(undefined);
            }
        }
    }

    if (status && !status.supported) return null;
    const disabled = !!busy || (!status ? !error : !active && (!char || loading));
    const label = !status ? (error ? '重试' : '读取中…') : busy === 'pet' ? '准备中…' :
        active ? '收回' : !char ? '未放出' : loading ? '加载中…' : status.granted ? '开启' : '前往授权';
    const hint = error || (!active && status && (!char ? '请先在「阵容」选择伙伴，并打开「放出桌宠」。' :
        !status.granted ? '请先允许「显示在其他应用上层」，返回此页后点击「开启」。' :
        '桌宠和本地台词会显示在桌面和其他应用上方，不读取屏幕。'));
    return <>
        <button className="pet-tide-row pet-phone-action" type="button" disabled={disabled} onClick={toggle}>
            放到手机桌面<span><b>{active ? name : char?.name}</b>{label}</span>
        </button>
        {hint && <p className="pet-look-hint" role="status">{hint}</p>}
        {status && <section className="pet-phone-shots" data-prompt={ask} aria-label="截图后问我">
            <div className="pet-phone-heading">
                <ImageSquare aria-hidden="true" weight="duotone" size={21}/>
                <strong>截图后问我</strong>
                <span role="status">{self ? '仅限角色' : busy === 'folder' ? '设置中…' :
                    enabled ? (remembered ? '已开启' : '本次已开启') : remembered ? '已暂停' : '未开启'}</span>
            </div>
            {self ? <p>自己的桌宠无法识图。更换为角色桌宠后可设置截图提醒。</p> :
                !active ? remembered ? <>
                    <p>已记住此用户的截图文件夹。下次开启角色桌宠时自动恢复提醒。</p>
                    {folderHint && <p role="status" className="pet-phone-notice">{folderHint}</p>}
                    <div className="pet-phone-options"><button type="button" disabled={!!busy} onClick={()=>toggleShots(false)}>关闭提醒</button></div>
                </> : <p>开启手机桌宠后，请在此选择 Screenshots（屏幕截图）文件夹，之后 TA 会在截图后主动询问。</p> :
                !canChoose ? <p>当前桌宠无法设置提醒，请先收回再开启角色桌宠。</p> : <>
                    {ask && <strong className="pet-phone-prompt" role="status">桌宠已放出，要让 TA 在截图后问你吗？</strong>}
                    {folderHint && <p role="status" className="pet-phone-notice">{folderHint}</p>}
                    {!enabled && <p>请选择本机 Pictures 或 DCIM 中的 <b>Screenshots（屏幕截图）</b>，点击「使用此文件夹」并允许。</p>}
                    <div className="pet-phone-options">
                        <button ref={chooser} type="button" disabled={!!busy} onClick={()=>toggleShots(!enabled)}>
                            {enabled ? '关闭提醒' : '选择截图文件夹'}
                        </button>
                        {!enabled && remembered && <button type="button" disabled={!!busy} onClick={()=>toggleShots(false)}>关闭提醒</button>}
                        {ask && <button type="button" disabled={!!busy} onClick={() => {
                            setPrompt(false);
                            setFolderHint('');
                            chooser.current?.focus({preventScroll:true});
                        }}>暂时跳过</button>}
                    </div>
                    <p>{enabled ? '返回手机桌面或其他应用截图后，可能需要几秒才会收到询问。' : '也可长按桌宠，点击「给TA看图」。'}
                        {remembered ? '收回时暂停，下次放出角色桌宠时恢复。关闭提醒会清除此用户的文件夹设置。' :
                            !enabled && status.persistentScreenshots ? '允许后会在本机为此用户记住文件夹。' : '收回桌宠后提醒自动关闭。'}</p>
                    <p>截图可能包含桌宠和台词。点击「预览」仅在本机查看，点击「发给TA」后才会结合私聊调用识图或对话 API，可能计费。短评保存在私聊和手记里。</p>
                </>}
        </section>}
        {active && <p className="pet-look-hint">回手机桌面，长按桌宠可喂食、出门旅行、查看成长或调大小。拖到两侧或底部藏好。长按选衣柜可直接换装。换人请先收回。</p>}
    </>;
}
