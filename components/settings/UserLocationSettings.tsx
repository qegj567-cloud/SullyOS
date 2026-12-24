import { ApiSecretInput } from './ApiInput';
import { FIELD_CLASS, FIELD_LABEL_CLASS } from '../os/fieldStyles';
import Switch from '../os/Switch';
import { LocationPinPreference } from '../chat/ChatLocationPin';
import {CharacterLocationAudience} from './CharacterAwarenessSettings';
import type {CharacterProfile} from '../../types';
import React, { useEffect, useState } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { describeDevicePositionError, getCurrentPositionSmart } from '../../utils/geo';
import { IS_IOS_PACKAGE, IS_PACKAGED_APP } from '../../utils/iosPackage';
import { allowInSettings } from '../../utils/platformWording';
import { getUserLocationPreview } from '../../utils/userLocation';
import { MAX_PRIVACY_REGIONS, type UserLocationConfig, type UserPrivacyRegion } from '../../utils/userLocationPrivacy';

export const awarenessSections = {"holidays":"节假日","weather":"天气","news":"新闻与网页读取","notion":"Notion","feishu":"飞书","xhs":"小红书","orders":"点单服务"} as const;
export type UserLocationSettingsPage = keyof typeof awarenessSections | 'calls' | 'characters' | 'main' | 'location' | 'regions' | 'amap' | 'geoapify' | 'about';
export const USER_LOCATION_PAGE_TITLES: Record<UserLocationSettingsPage, string> = {
    ...awarenessSections, calls: '感知调用详细设定', characters: '定位可见角色', main: '实时感知配置', location: '真实定位', regions: '隐藏地点', amap: '高德 API', geoapify: '全球街道 · Geoapify', about: '定位说明',
};
export const getUserLocationParentPage = (page: UserLocationSettingsPage): UserLocationSettingsPage =>
    page in awarenessSections || page === 'location' || page === 'main' ? 'main' : 'location';

// 折叠说明保留 <details> 的语义，但藏掉浏览器默认三角，换成和设置页其他折叠行一样的箭头
const FOLD_SUMMARY = 'flex cursor-pointer list-none items-center gap-1.5 py-2 text-primary-text [&::-webkit-details-marker]:hidden';
const FOLD_ARROW = <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" aria-hidden="true" className="h-3 w-3 shrink-0 opacity-60 transition-transform group-open:rotate-180"><path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" /></svg>;

export default function UserLocationSettings({ value, onChange, onSave, page, onNavigate, onBusyChange, userName, hideBack = false, characters = [] }: {
    value: UserLocationConfig; onChange: (config: UserLocationConfig) => void; onSave: () => boolean;
    page: UserLocationSettingsPage; onNavigate: (page: UserLocationSettingsPage) => void;
    onBusyChange?: (busy: boolean) => void;
    hideBack?: boolean; userName?: string; characters?: Pick<CharacterProfile, 'id'|'name'|'avatar'>[];
}) {
    const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
    const [previewText, setPreviewText] = useState('');
    const [previewSource, setPreviewSource] = useState<'geoapify'>();
    const [failureHint, setFailureHint] = useState(''), [showKey, setShowKey] = useState(false);
    useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
    useEffect(() => { setMessage(''); setShowKey(false); }, [page]);
    useEffect(() => { setPreviewText(''); setFailureHint(''); setPreviewSource(undefined); }, [value, userName]);
    useLocalBackHandler(() => {
        if (busy) return true;
        if (page === 'main' || (hideBack && page === 'location')) return false;
        onNavigate(getUserLocationParentPage(page)); return true;
    }, 40);
    const updateRegion = (id: string, patch: Partial<UserPrivacyRegion>) => onChange({ ...value, regions: value.regions.map(region => region.id === id ? { ...region, ...patch } : region) });
    const addCurrentRegion = async () => {
        if (busy || value.regions.length >= MAX_PRIVACY_REGIONS) return;
        setBusy(true); setMessage('正在记录当前位置，不会发送给地图或角色。');
        try {
            const fix = await getCurrentPositionSmart({ quiet: true, retry: true });
            if (!Number.isFinite(fix.accuracy) || fix.accuracy > 1000) {
                setMessage('当前位置精度不足，未记录隐藏地点，以免家或公司的位置出现偏差。请到窗边重试，或在下方手动填写。');
                return;
            }
            onChange({ ...value, regions: [...value.regions, { id: crypto.randomUUID(), name: value.regions.length ? '隐藏地点' : '家', latitude: fix.latitude, longitude: fix.longitude, radiusKm: 3 }] });
            setMessage('已记录当前位置。请填写名称和隐藏半径，然后保存。');
        } catch (error) { setMessage(describeDevicePositionError(error)); }
        finally { setBusy(false); }
    };
    const preview = async () => {
        if (busy || !onSave()) return;
        setBusy(true); setPreviewText(''); setFailureHint(''); setPreviewSource(undefined); setMessage('正在定位…');
        try {
            const result = await getUserLocationPreview(userName);
            setPreviewText(result.context); setFailureHint(result.failureHint || '');
            setPreviewSource(result.attribution);
            setMessage(result.context ? '' : '真实定位已关闭，或页面已进入后台。');
        } catch { setMessage('本次未取得位置，请稍后重试。'); }
        finally { setBusy(false); }
    };
    const addManual = () => onChange({ ...value, regions: [...value.regions, { id: crypto.randomUUID(), name: '隐藏地点', latitude: NaN, longitude: NaN, radiusKm: 3 }] });
    const pageLink = (target: UserLocationSettingsPage, title: string, detail: string) => <button type="button" disabled={busy} onClick={() => onNavigate(target)} className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-slate-200 py-3 text-left disabled:opacity-40"><span><span className="block text-xs font-bold text-slate-700">{title}</span><span className="mt-1 block text-xs text-slate-500">{detail}</span></span><span aria-hidden="true" className="text-xl text-slate-400">›</span></button>;
    return <section className="space-y-3">
        {!hideBack && page !== 'main' && <button type="button" disabled={busy} onClick={() => onNavigate(getUserLocationParentPage(page))} className="min-h-11 text-xs text-primary-text disabled:opacity-40">{getUserLocationParentPage(page) === 'main' ? '‹ 返回实时感知' : '‹ 返回真实定位'}</button>}
        {(page === 'main' || page === 'location') && <label className="flex items-center justify-between gap-3"><span className="text-sm font-bold text-slate-700">真实定位</span><Switch aria-label="开启真实定位" checked={value.enabled} disabled={busy} onChange={next => onChange({ ...value, enabled: next })} /></label>}
        {page === 'main' && value.enabled && <button type="button" disabled={busy} onClick={() => onNavigate('location')} className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-xs text-primary-text disabled:opacity-40"><span>设置与预览</span><span aria-hidden="true" className="text-xl">›</span></button>}
        {page === 'location' && value.enabled && <>
        <label className="block"><span className={FIELD_LABEL_CLASS}>定位方式</span><select aria-label="定位方式" value={value.provider || 'basic'} disabled={busy} onChange={event => { const provider = event.target.value as NonNullable<UserLocationConfig['provider']>; setMessage(''); onChange({ ...value, provider }); setShowKey(false); }} className={FIELD_CLASS}><option value="basic">免费 · 全球大概地区，无需 Key</option><option value="amap">高德 · 街道和附近地点，需填写 Key</option><option value="geoapify">全球 · 街道地址，Geoapify 免费 Key</option></select></label>
        {value.provider === 'amap' && <div className="space-y-3">
            <label className={FIELD_LABEL_CLASS}>高德 Web服务 Key</label>
            <div className="flex items-center gap-2">
                <ApiSecretInput aria-label="高德 Key" revealed={showKey} value={value.amapKey || ''} disabled={busy} onApply={next => { setMessage(''); onChange({ ...value, provider: 'amap', amapKey: next }); }} placeholder="粘贴高德 Web服务 Key" className={`${FIELD_CLASS} min-w-0 flex-1`} />
                <button type="button" aria-label={showKey ? '隐藏高德 Key' : '显示高德 Key'} aria-pressed={showKey} disabled={busy} onClick={() => setShowKey(current => !current)} className="min-h-11 shrink-0 px-2 text-xs text-primary-text">{showKey ? '隐藏' : '显示'}</button>
            </div>
            <details className="group"><summary className={`${FOLD_SUMMARY} text-xs`}>高德 Key 申请与说明{FOLD_ARROW}</summary>
            <p className="text-xs leading-6 text-slate-600">如无 Key，请前往高德申请，并选择「Web服务」。</p>
            <a href="https://console.amap.com/" target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center rounded-xl bg-slate-100 px-3 text-xs font-bold text-slate-600">前往高德申请 Key ↗</a>
            <details className="group"><summary className={`${FOLD_SUMMARY} text-xs`}>申请步骤{FOLD_ARROW}</summary><ol className="space-y-2 text-xs leading-6 text-slate-600"><li>1. 登录或注册高德控制台。</li><li>2. 创建应用，添加 Key 时选择「Web服务」，而非「Web端 JS API」。</li><li>3. 复制 Key，返回此页粘贴。</li></ol></details>
            <a href="https://lbs.amap.com/api/webservice/create-project-and-key" target="_blank" rel="noreferrer" className="inline-block py-2 text-xs text-primary-text underline">查看高德图文步骤 ↗</a>
            <p className="text-xs leading-5 text-slate-500">查询到的店铺仅为附近地点，不代表你一定在店内，也无法判断楼层。隐藏地点附近不会查询高德。</p></details>
        </div>}
        {value.provider === 'geoapify' && <div className="space-y-3">
            <label className={FIELD_LABEL_CLASS}>Geoapify API Key</label>
            <div className="flex items-center gap-2">
                <ApiSecretInput aria-label="Geoapify Key" revealed={showKey} value={value.geoapifyKey || ''} disabled={busy} onApply={next => {setMessage(''); onChange({...value, provider:'geoapify', geoapifyKey:next});}} placeholder="粘贴 Geoapify Key" className={`${FIELD_CLASS} min-w-0 flex-1`} />
                <button type="button" aria-label={showKey ? '隐藏 Geoapify Key' : '显示 Geoapify Key'} aria-pressed={showKey} disabled={busy} onClick={() => setShowKey(current => !current)} className="min-h-11 shrink-0 px-2 text-xs text-primary-text">{showKey ? '隐藏' : '显示'}</button>
            </div>
            <details className="group"><summary className={`${FOLD_SUMMARY} text-xs`}>Geoapify Key 申请与说明{FOLD_ARROW}</summary><p className="text-xs">注册免费账户，无需绑定信用卡。</p>
            <a href="https://myprojects.geoapify.com/" target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center rounded-xl bg-slate-100 px-3 text-xs font-bold text-slate-600">注册并获取免费 Key ↗</a>
            <ol className="space-y-2 text-xs leading-6 text-slate-600"><li>1. 注册或登录 Geoapify MyProjects。</li><li>2. 创建项目，在 API Keys 中复制自动生成的 Key。</li><li>3. 返回此页粘贴，然后保存并预览。</li></ol>
            <details className="group"><summary className={`${FOLD_SUMMARY} text-xs`}>保护 Key 与免费额度{FOLD_ARROW}</summary><p className="text-xs leading-6 text-slate-600">可在 Key 设置中添加允许的网站 Origin，填写访问糯米机所用的网址。每个账户有免费额度，最新限额以官方页面为准；使用自己的 Key，额度不与其他用户共用。</p><a href="https://myprojects.geoapify.com/help/api-keys/" target="_blank" rel="noreferrer" className="text-xs text-primary-text underline">Key 设置说明 ↗</a></details>
            <a href="https://www.geoapify.com/pricing/" target="_blank" rel="noreferrer" className="inline-block py-2 text-xs text-primary-text underline">查看免费额度与价格 ↗</a>
            <p className="text-xs leading-5 text-slate-500">地址来自地图数据，部分地点可能仅有街道或地区；无法判断你是否在店内或位于哪一层。隐藏地点附近不查询任何地图。</p></details>
        </div>}

        <div className="space-y-3 text-xs">
            <label className="flex items-center gap-3"><span className="shrink-0">地址缓存时间</span><select className={`${FIELD_CLASS} flex-1`} value={value.cacheMinutes ?? 10} onChange={e => onChange({...value, cacheMinutes: Number(e.target.value)})}>
                {[[0,'关闭'],[10,'10 分钟'],[30,'30 分钟'],[180,'3 小时'],[360,'6 小时'],[720,'12 小时']].map(([minutes,label]) => <option key={minutes} value={minutes}>{label}</option>)}
            </select></label>
            <p>默认十分钟内，如果手机位置移动不到 50 米，会复用地址，省去一次地图 API 调用。每轮仍先确认当前位置和隐藏地点。</p>
            <LocationPinPreference />
        </div>
        <nav aria-label="真实定位设置">
            {pageLink('characters', '可见角色', value.characterIds === undefined ? '所有角色可见 · 点击单独授权' : `仅选中的 ${characters.filter(c=>value.characterIds?.includes(c.id)).length} 位角色可见`)}
            {pageLink('regions', '隐藏地点', value.regions.length ? `已设置 ${value.regions.length} 个地点 · 点击修改` : '隐藏家、公司等不希望发送的地点')}
            {pageLink('about', '定位说明', '定位方式与角色可见内容')}
        </nav>
        <div className="space-y-3 border-t border-slate-100 pt-3">
            <h3 className="text-xs font-bold text-slate-700">角色可见内容</h3>
            {failureHint && <p role="alert" className="text-xs leading-6 text-red-600">{failureHint}</p>}
            {previewText ? <>
                <p role="status" className="text-xs leading-6 text-slate-700">{previewText.trim().split('\n')[1]}</p>
                {previewSource === 'geoapify' && <p className="text-[11px] text-slate-500">Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer" className="underline">Geoapify</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">OpenStreetMap contributors</a></p>}
                <details className="group"><summary className={`${FOLD_SUMMARY} text-xs`}>查看完整位置提示词{FOLD_ARROW}</summary><pre className="whitespace-pre-wrap break-words text-xs leading-6 text-slate-600">{previewText.trim()}</pre></details>
            </> : <p className="text-xs leading-6 text-slate-500">{value.enabled ? '点击预览，查看本次将发送给角色的位置。' : '开启真实定位后，可以查看位置预览。'}</p>}
            <button disabled={busy || !value.enabled} onClick={() => void preview()} className="min-h-11 w-full rounded-xl bg-primary-fill hover:bg-primary-fill-focus px-3 text-xs font-bold text-on-primary disabled:opacity-40">{busy ? '正在定位…' : '定位并预览'}</button>
            <details className="group"><summary className={`${FOLD_SUMMARY} text-xs`}>定位持续超时，或未找到权限开关{FOLD_ARROW}</summary><div className="space-y-2 text-xs leading-6 text-slate-600">
                {IS_IOS_PACKAGE ? <>
                <p>请在 iPhone「设置 → 隐私与安全性 → 定位服务」中确认定位服务已打开，再在同一页找到糯米机，选择「使用 App 期间」。需要街道级地址时，请打开「精确位置」。</p>
                <p>室内定位可能存在偏差，打开 Wi-Fi 可以辅助定位；也可以到窗边或室外重试。</p>
                </> : IS_PACKAGED_APP ? <>
                <p>{allowInSettings('使用定位')}，并打开手机的定位服务。需要街道级地址时，请允许使用精确位置。</p>
                <p>手机的「定位精度」服务可能影响室内定位。Wi-Fi／蓝牙扫描可以辅助定位，但无需开启蓝牙；也可以到窗边或室外重试。</p>
                </> : <>
                <p>请先检查系统授予浏览器的定位权限，再检查浏览器「设置 → 网站设置 → 位置信息」中糯米机的权限。安装到桌面的版本（PWA）也使用浏览器定位，不一定有单独的 App 权限开关。</p>
                <p>手机的「定位精度」服务可能影响室内定位。Wi-Fi／蓝牙扫描可以辅助定位，但无需开启蓝牙；也可以到窗边或室外重试。</p>
                </>}
                <p>首次取得位置可能需要约 25 秒。如果提示「设备定位超时」，说明尚未取得坐标，更换地图方式或 Key 无法解决此问题；如果提示「地点查询失败」，请检查地图服务和网络。</p>
                {!IS_PACKAGED_APP && <a href="https://support.google.com/chrome/answer/142065?hl=zh-Hans&co=GENIE.Platform%3DAndroid" target="_blank" rel="noreferrer" className="inline-block text-primary-text underline">Chrome 定位权限说明 ↗</a>}
            </div></details>
            <p className="text-xs text-slate-500">预览会先保存当前设置。</p>
        </div>
        </>}
        {page === 'characters' && <CharacterLocationAudience characters={characters} value={value.characterIds} onChange={characterIds=>onChange({...value,characterIds})}/>}
        {page === 'about' && <div className="space-y-3 text-xs leading-6 text-slate-600">
            <p>{IS_PACKAGED_APP ? '获授权的角色可得知你的位置。首次使用需允许糯米机使用定位。' : '获授权的角色可得知你的位置。首次使用需允许手机或浏览器定位。'}</p>
            <p>任何形式的 API 中转站，理论上都能看到你发送给角色的聊天内容。地址涉及隐私，如不希望发送家、公司等具体地址，请隐藏这些地点。</p>
            <div className="border-t border-slate-100 pt-3 text-xs leading-6 text-slate-700"><div className="font-bold">示例：发送给角色的内容</div><div className="mt-1"><span className="text-slate-500">隐藏前：</span>你现在在 XX市XX区XX路123号附近。</div><div><span className="text-primary-text">隐藏后：</span>你现在在家附近。</div></div>
            <p>{IS_PACKAGED_APP ? '先从手机' : '先从手机或浏览器'}获取你的当前位置，再在本机判断是否位于隐藏地点附近。例如设置「家周围 3 公里」后，在此范围内仅告知角色「在家附近」，不会使用该位置查询地图。</p>
            <p>其他地点由你的设备直接查询所选地图服务，不经过糯米机后台。免 Key 方式可以查询全球大概地区；高德可以查询街道和附近地点；Geoapify 适合海外街道地址。地图服务会收到本次定位；免费地区服务 BigDataCloud 还会使用定位和 IP 改进其数据。</p>
            <p>选择高德或 Geoapify 后，使用所选 API 返回的地址。查询失败时，位置预览中会说明失败的服务及原因，不会自动改用免费地区查询或其他地图。设备重新获取坐标时，也不会更换所选地图服务。</p>
            <p>地址会与天气一起发送给角色。API 中转站理论上能看到这些内容，建议先隐藏家、公司等不希望发送的地点。</p>
            <p>定位失败时仅告知角色「位置未知」，不会使用上次的位置代替。页面关闭后不再定位。</p>
            <a href="https://www.bigdatacloud.com/docs/article/why-is-reverse-geocoding-api-free" target="_blank" rel="noreferrer" className="inline-block py-2 text-primary-text underline">免费服务的说明 ↗</a>
        </div>}
        {page === 'regions' && <div className="space-y-3"><h3 className="text-xs font-bold text-slate-700">不希望发送的地点 · {value.regions.length}/{MAX_PRIVACY_REGIONS}</h3>
            <p className="text-xs leading-5 text-slate-500">例如将家周围 3 公里设为隐藏后，在此范围内仅发送「在家附近」。名称填写「家」「公司」即可，请勿填写真实地址。位置保存在你的设备，并随整合备份、纯文字备份和云端备份保存。修改后请保存。</p>
            {value.regions.map((region, index) => <div key={region.id} className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex gap-2"><label className="flex-1 min-w-0"><span className={FIELD_LABEL_CLASS}>名称</span><input aria-label={`隐私区域 ${index + 1} 名称`} maxLength={30} value={region.name} disabled={busy} onChange={event => updateRegion(region.id, { name: event.target.value })} className={FIELD_CLASS} /></label><label className="w-24"><span className={FIELD_LABEL_CLASS}>半径（公里）</span><input aria-label={`隐私区域 ${index + 1} 半径`} type="number" min="0.1" max="100" step="0.1" value={Number.isFinite(region.radiusKm) ? region.radiusKm : ''} disabled={busy} onChange={event => updateRegion(region.id, { radiusKm: event.target.valueAsNumber })} className={FIELD_CLASS} /></label></div>
                <details className="group"><summary className={`${FOLD_SUMMARY} text-xs`}>手动填写经纬度{Number.isFinite(region.latitude) && Number.isFinite(region.longitude) ? '' : '（必填）'}{FOLD_ARROW}</summary><p className="mb-2 text-xs leading-relaxed text-slate-500">此处使用手机定位的 WGS84 坐标，请勿直接复制高德坐标。</p><div className="grid grid-cols-2 gap-2">{(['latitude', 'longitude'] as const).map(field => <label key={field}><span className={FIELD_LABEL_CLASS}>{field === 'latitude' ? '纬度' : '经度'}</span><input aria-label={`隐私区域 ${index + 1} ${field === 'latitude' ? '纬度' : '经度'}`} type="number" step="any" value={Number.isFinite(region[field]) ? region[field] : ''} disabled={busy} onChange={event => updateRegion(region.id, { [field]: event.target.valueAsNumber })} className={FIELD_CLASS} /></label>)}</div></details>
                <button disabled={busy} onClick={() => onChange({ ...value, regions: value.regions.filter(item => item.id !== region.id) })} className="min-h-10 text-xs text-red-600 disabled:opacity-40">取消隐藏此地点</button>
            </div>)}
            <div className="flex flex-wrap gap-2"><button disabled={busy || value.regions.length >= MAX_PRIVACY_REGIONS} onClick={() => void addCurrentRegion()} className="min-h-11 rounded-xl bg-slate-100 px-3 text-xs text-slate-600 disabled:opacity-40">将当前位置设为隐藏地点</button><button disabled={busy || value.regions.length >= MAX_PRIVACY_REGIONS} onClick={addManual} className="min-h-11 px-2 text-xs text-primary-text disabled:opacity-40">手动填写位置</button></div>
        </div>}
        {message && <p role="status" className="rounded-xl bg-white/70 p-3 text-xs leading-6 text-slate-700">{message}</p>}
    </section>;
}
