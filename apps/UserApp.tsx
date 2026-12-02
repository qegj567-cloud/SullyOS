import { AppID } from '../types';
import { appShortcutLaunch, useAppShortcut } from '../utils/appShortcutLaunch';
import UserSpacePanel from '../components/user/UserSpacePanel';

import React, { useRef, useState } from 'react';
import { useOS } from '../context/OSContext';
import { processImage } from '../utils/file';
import { migrateDataUrlToRef } from '../utils/blobRef';
import PerCharAvatarPicker from '../components/user/PerCharAvatarPicker';
import TokenImg from '../components/os/TokenImg';
import HomeFigureStudio from '../components/character/HomeFigureStudio';

const UserApp: React.FC = () => {
    const { closeApp, openApp, userProfile, updateUserProfile, addToast } = useOS();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [showFigures, setShowFigures] = useState(false);

    // 兼容旧快捷入口：跳往已独立的「生活记录」App
    useAppShortcut(AppID.User, intent => {
        if (intent.entryId !== 'life_todo') return;
        setShowFigures(false);
        appShortcutLaunch.request({ appId: AppID.LifeRecord, entryId: 'life_todo', resourceId: intent.resourceId });
        openApp(AppID.LifeRecord);
    });

    const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            try {
                const base64 = await processImage(file);
                updateUserProfile({ avatar: await migrateDataUrlToRef(base64) });
                addToast('头像已更新', 'success');
            } catch (err: any) {
                addToast(err.message, 'error');
            }
        }
    };

    if (showFigures) return <HomeFigureStudio onClose={() => setShowFigures(false)} />;
    return (
        <div className="h-full w-full bg-slate-50 flex flex-col animate-fade-in">
            {/* Header */}
            <div className="bg-white/70 backdrop-blur-md border-b border-slate-100 shrink-0 sticky top-0 z-10" style={{ paddingTop: 'var(--chrome-top, var(--safe-top))' }}>
                <div className="flex items-center px-4 py-3 gap-2">
                    <button onClick={closeApp} className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-6 h-6 text-slate-600">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                        </svg>
                    </button>
                    <h1 className="text-lg font-bold text-slate-700 tracking-wide">个人档案</h1>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 pb-10 pt-5 space-y-5">
                {/* Profile name card */}
                <div className="bg-white rounded-[1.75rem] shadow-[0_10px_30px_-12px_rgba(80,70,120,0.25)] border border-slate-100 overflow-hidden">
                    {/* Cover banner */}
                    <div className="relative h-24" style={{ background: 'linear-gradient(135deg, hsl(var(--primary-hue),var(--primary-sat),72%) 0%, hsl(var(--primary-hue),var(--primary-sat),60%) 100%)' }}>
                        <div className="absolute -top-6 -right-4 w-28 h-28 rounded-full" style={{ background: 'rgba(255,255,255,0.18)' }} />
                        <div className="absolute top-6 left-6 w-16 h-16 rounded-full" style={{ background: 'rgba(255,255,255,0.12)' }} />
                    </div>

                    {/* Avatar overlapping the banner */}
                    <div className="px-6 pb-6 -mt-12">
                        <div
                            onClick={() => fileInputRef.current?.click()}
                            className="relative w-24 h-24 rounded-full cursor-pointer group mx-auto"
                        >
                            <div className="w-full h-full rounded-full ring-4 ring-white bg-slate-100 overflow-hidden shadow-md">
                                <TokenImg value={userProfile.avatar} className="w-full h-full object-cover group-hover:opacity-80 transition-opacity" />
                            </div>
                            <div className="absolute bottom-0.5 right-0.5 w-7 h-7 rounded-full bg-primary text-white flex items-center justify-center ring-2 ring-white shadow-sm">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-4 h-4">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.821 1.316Z" />
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z" />
                                </svg>
                            </div>
                        </div>
                        <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleAvatarChange} />
                        <p className="mt-2 text-center text-[10px] text-slate-400">整体头像：所有聊天的默认。专属头像与额外信息可在下面「在 TA 面前的我」中设置。</p>

                        {/* Name field */}
                        <div className="mt-4">
                            <label className="text-[11px] font-bold text-slate-400 tracking-widest block text-center mb-1">你的名字</label>
                            <div className="relative">
                                <input
                                    value={userProfile.name}
                                    onChange={(e) => updateUserProfile({ name: e.target.value })}
                                    placeholder="点击输入名字"
                                    className="w-full bg-slate-50 focus:bg-white border border-transparent focus:border-primary/30 rounded-2xl px-4 py-3 text-xl font-bold text-slate-800 text-center outline-none transition-all placeholder:text-slate-300 placeholder:font-normal"
                                />
                            </div>
                        </div>
                    </div>
                </div>

                {/* 独立生活记录引导入口 */}
                <button
                    type="button"
                    onClick={() => openApp(AppID.LifeRecord)}
                    className="w-full text-left bg-white rounded-2xl p-4 border border-slate-100 flex items-center justify-between gap-3 hover:border-slate-200 transition-colors"
                >
                    <div>
                        <strong className="text-sm text-slate-700">生活记录已独立为桌面 App</strong>
                        <span className="block text-xs text-slate-400 mt-0.5">全景生活日历、饮食、跟练动作单、饮水、睡眠、待办与周期记录</span>
                    </div>
                    <span className="text-sm font-bold text-primary shrink-0">前往 ›</span>
                </button>

                {/* 在 TA 面前的我：按角色设置用户头像与资料补充。 */}
                <UserSpacePanel />
                <PerCharAvatarPicker />
                <button onClick={() => setShowFigures(true)} className="w-full text-left bg-white rounded-2xl p-5 border border-slate-100"><strong className="text-slate-700">我的手办柜</strong><span className="block text-sm text-slate-400 mt-1">Chibi 与 3D 家园形象</span></button>

                {/* About / setting card */}
                <div className="bg-white rounded-[1.75rem] shadow-[0_10px_30px_-12px_rgba(80,70,120,0.18)] border border-slate-100 p-5">
                    <div className="flex items-center gap-2 mb-1">
                        <span className="w-7 h-7 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-4 h-4">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125" />
                            </svg>
                        </span>
                        <h2 className="text-sm font-bold text-slate-700">关于我 / 设定</h2>
                    </div>
                    <p className="text-[11px] text-slate-400 mb-3 leading-relaxed">这些信息会发送给 AI，以便它更好地了解你（例如：大学生、喜欢吃辣、性格内向）。</p>
                    <textarea
                        value={userProfile.bio}
                        onChange={(e) => updateUserProfile({ bio: e.target.value })}
                        className="w-full h-52 bg-slate-50 focus:bg-white border border-slate-100 focus:border-primary/30 rounded-2xl px-4 py-3 text-sm text-slate-700 leading-relaxed resize-none outline-none transition-all placeholder:text-slate-300"
                        placeholder="描述你自己..."
                    />
                </div>
            </div>
        </div>
    );
};

export default UserApp;
