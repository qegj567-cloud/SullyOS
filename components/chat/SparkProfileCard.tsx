import React from 'react';
import TokenImg from '../os/TokenImg';
import { SPARK_PROFILE_STATS, type SparkProfileShare } from '../../utils/sparkShare';

/**
 * 用户的 Spark 主页卡片，私聊和群聊共用。
 * 内容是分享那一刻的快照，应用里没有能打开这份快照的页面，所以卡片不可点，和帖子卡片一致。
 */
const SparkProfileCard: React.FC<{ profile: SparkProfileShare }> = ({ profile }) => (
    <div className="sully-chat-card-face w-64 bg-white rounded-xl overflow-hidden shadow-sm border border-slate-100">
        <div className="p-3 sully-chat-card-body">
            <div className="flex items-center gap-3 sully-chat-card-header">
                {/* 头像为空或加载失败时露出昵称首字 */}
                <div className="relative w-12 h-12 shrink-0 rounded-full overflow-hidden bg-slate-100 text-slate-500 flex items-center justify-center text-base font-bold sully-chat-card-avatar">
                    {Array.from(profile.name)[0]}
                    <TokenImg hideOnError value={profile.avatar} alt="" className="absolute inset-0 w-full h-full object-cover" />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-slate-800 sully-chat-card-title">{profile.name}</div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500 sully-chat-card-subtitle">Spark 号：{profile.sparkId}</div>
                </div>
            </div>
            {profile.bio && <p className="mt-2.5 text-xs text-slate-600 leading-relaxed line-clamp-3 whitespace-pre-wrap [overflow-wrap:anywhere] sully-chat-card-desc">{profile.bio}</p>}
            <div className="mt-3 grid grid-cols-3 gap-2">
                {SPARK_PROFILE_STATS.map(([key, label]) => (
                    <div key={key} className="min-w-0 text-center sully-chat-card-item">
                        <div className="truncate text-xs font-bold text-slate-800 sully-chat-card-value">{profile[key]}</div>
                        <div className="truncate text-[11px] text-slate-500 sully-chat-card-label">{label}</div>
                    </div>
                ))}
            </div>
            <div className="mt-3 pt-2 border-t border-slate-50 flex items-center gap-1 text-[10px] text-slate-500 sully-chat-card-footer">
                <span className="text-red-600 sully-chat-card-source">Spark</span> • 个人主页
            </div>
        </div>
    </div>
);

export default SparkProfileCard;
