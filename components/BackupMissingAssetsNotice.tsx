import React, { useEffect } from 'react';
import { damagedBackupAssetsOutcome, damagedBackupAssetsSummary, missingBackupAssetsSummary, type BackupMissingAsset } from '../utils/backupMissingAssets';
import { clearRestoreDamagedAssets, type RestoreDamagedAssets } from '../utils/backupImportPolicy';

/** export：导出时原文件缺失；restore：恢复时备份包里的文件已损坏、被跳过。total 是实际份数，items 只带了一部分时传。 */
export function BackupMissingAssetsNotice({ items, context = 'export', total = items.length }: { items: readonly BackupMissingAsset[]; context?: 'export' | 'restore'; total?: number }) {
    if (!items.length) return null;
    const restore = context === 'restore';
    return <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 select-text">
        <p className="font-bold">{restore ? damagedBackupAssetsSummary(items, total) : missingBackupAssetsSummary(items)}</p>
        <p className="mt-2 leading-relaxed">{restore
            ? damagedBackupAssetsOutcome(items, total)
            : '原存档未修改。缺失文件无法从此备份恢复，请保留原图或较早的完整备份。'}</p>
        <details className="mt-2">
            <summary className="cursor-pointer">{restore ? '查看跳过的文件' : '查看缺失素材及位置'}</summary>
            <ul className="mt-2 max-h-64 overflow-y-auto space-y-3 break-words">
                {items.slice(0, 20).map(item => <li key={item.id}>
                    <span className="font-mono">{item.id}</span>{item.reason === 'damaged' && (item.kept ? '（文件损坏，已保留本机原有内容）' : '（文件损坏）')}
                    {item.locations.map(location => <p key={location} className="mt-1">{location}</p>)}
                    {!item.locations.length && !restore && <p>此导出路径未记录具体位置</p>}
                    {item.moreLocations && <p>另有其他引用，最多列出五处。</p>}
                </li>)}
            </ul>
            {total > 20 && <p className="mt-2">{restore ? '此处显示前 20 份。' : '此处显示前 20 份，完整清单在备份包内。'}</p>}
        </details>
    </div>;
}

/**
 * 启动后的「恢复完成」提示：上次恢复跳过了备份包里已损坏的素材，有自定义 App 要求更新版本的应用、没有恢复，或媒体备份里的角色、用户与本机对不上。恢复写完库立刻刷新页面，清单存在本机，
 * 弹出即清掉。blocked 期间（免责声明、导入中断提示还开着）先不弹。清单由外壳启动时读一次传进来：外壳据此让后面的公告排队，
 * 两边各读一次的话，另一个标签页先弹出并清掉时会对不上。
 */
export function RestoreDamagedAssetsStartupNotice({ damaged, blocked, onClose }: { damaged: RestoreDamagedAssets | null; blocked: boolean; onClose: () => void }) {
    const visible = !blocked && !!damaged;
    useEffect(() => {
        if (visible) clearRestoreDamagedAssets();
    }, [visible]);
    if (!visible) return null;
    return <div className="fixed inset-0 z-[9999] flex items-center justify-center p-5 animate-fade-in" role="dialog" aria-label="恢复完成">
        <div className="absolute inset-0 bg-black/60 backdrop-blur-md" />
        <div className="relative w-full max-w-sm bg-white/95 backdrop-blur-xl rounded-[2.5rem] shadow-2xl border border-white/30 overflow-hidden animate-slide-up">
            <div className="pt-7 pb-3 px-6 text-center">
                <h2 className="text-lg font-extrabold text-slate-800">恢复完成</h2>
            </div>
            <div className="px-6 max-h-[58vh] overflow-y-auto no-scrollbar text-left">
                <BackupMissingAssetsNotice items={damaged.items} total={damaged.total} context="restore" />
                {damaged.unfilledSecrets && <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 select-text">
                    <p className="font-bold">部分服务的地址与本机不同，密钥未填入，请重新填写。</p>
                    <p className="mt-2 leading-relaxed break-words">涉及的设置：{damaged.unfilledSecrets.join('、')}。</p>
                </div>}
                {damaged.outdatedApps && <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 select-text">
                    <p className="font-bold">有 {damaged.outdatedApps.length} 个自定义 App 未恢复</p>
                    <p className="mt-2 leading-relaxed break-words">当前版本暂不支持：{damaged.outdatedApps.join('、')}。</p>
                    <p className="mt-2 leading-relaxed">备份文件中仍保留这些 App 及其数据，更新至支持的版本后重新恢复此备份即可找回；如已是最新版本，说明所需功能仍在 canary 测试中。重新恢复会替换当前数据。</p>
                </div>}
                {damaged.unmatched && <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 select-text">
                    {damaged.unmatched.users > 0 && <p className="font-bold">媒体备份中有 {damaged.unmatched.users} 个用户不在本机，已跳过。</p>}
                    {damaged.unmatched.characters > 0 && <p className="font-bold">媒体备份中有 {damaged.unmatched.characters} 个角色与本机角色不对应，相关图片未恢复。</p>}
                    {damaged.unmatched.characters > 0 && <p className="mt-2 leading-relaxed">请使用同一时间导出的文字备份与媒体备份，并先导入文字备份。</p>}
                </div>}
            </div>
            <div className="px-6 pb-7 pt-2">
                <button onClick={onClose} className="w-full py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl active:scale-95 transition-transform text-sm">知道了</button>
            </div>
        </div>
    </div>;
}
