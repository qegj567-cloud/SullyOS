import React from 'react';
import { IS_IOS_PACKAGE } from '../../utils/iosPackage';

/**
 * 使用统计的首次告知弹窗，排在免责弹窗之后，只弹一次。给谁看、点完之后发生什么，
 * 都在 utils/analytics.ts（shouldShowAnalyticsNotice / answerAnalyticsNotice）。
 *
 * 这个组件里不许调 trackEvent：点掉弹窗之前不能有任何上报，弹窗自己也不例外。
 * 文案跟设置页「使用统计」那段和 docs/analytics.md 的边界保持一致，改一处要对另两处。
 */
const AnalyticsNoticePopup: React.FC<{ onAnswer: (participate: boolean) => void }> = ({ onAnswer }) => (
  <div
    className="fixed inset-0 z-[9999] flex items-center justify-center p-5 animate-fade-in"
    role="dialog"
    aria-modal="true"
    aria-labelledby="analytics-notice-title"
  >
    <div className="absolute inset-0 bg-black/60 backdrop-blur-md" />
    <div className="relative w-full max-w-sm bg-white/95 backdrop-blur-xl rounded-[2.5rem] shadow-2xl border border-white/30 overflow-hidden animate-slide-up short:flex short:flex-col short:max-h-full">
      <div className="shrink-0 pt-7 pb-3 short:pt-4 short:pb-2 px-6 text-center">
        <h2 id="analytics-notice-title" className="text-lg font-extrabold text-slate-800">使用统计</h2>
      </div>

      <div className="px-6 pb-4 max-h-[55vh] short:max-h-none short:min-h-0 overflow-y-auto no-scrollbar space-y-3">
        <p className="text-[13px] text-slate-600 leading-relaxed">
          SullyOS·糯米机 会收集使用统计，用于了解各项功能的使用情况，以及配置过程中的常见障碍。
        </p>
        <p className="text-[13px] text-slate-600 leading-relaxed">
          仅统计页面打开与功能使用的次数、各项设置的开关状态与所选选项，
          以及记忆条数、角色数等数字所在的区间。随请求一并记录的还有系统与设备类型、
          网页内核所在的版本区间、屏幕尺寸、语言和国家级的地区。网页版还会记录此设备打开页面的耗时。
          另按日、按月统计活跃设备数，仅在本机记录最近一次计数的日期。
        </p>
        <p className="text-[13px] text-slate-600 leading-relaxed">
          <strong className="text-slate-800">不收集你和角色的任何对话、记忆、设定</strong>，不收集你输入的任何文字，也不收集 API 和 MCP 的配置内容。
        </p>
        <p className="text-[12px] text-slate-500 leading-relaxed">
          之后可随时在「设置 → 使用统计」中关闭，不影响任何功能。
        </p>
        {IS_IOS_PACKAGE && <p className="text-[12px] text-slate-500 leading-relaxed">
          例外：在美国地区的 App Store 正式版中，求助卡片出现的次数按当地法律要求统计，不受此项选择控制，
          上报内容仅为「出现了一次」。
        </p>}
      </div>

      <div className="shrink-0 px-6 pb-7 pt-2 short:pb-4 space-y-2">
        <button
          onClick={() => onAnswer(true)}
          className="w-full py-3.5 bg-gradient-to-r from-indigo-500 to-purple-500 text-white font-bold rounded-2xl shadow-lg shadow-indigo-200 active:scale-95 transition-transform text-sm"
        >
          参与统计
        </button>
        <button
          onClick={() => onAnswer(false)}
          className="w-full py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl active:scale-95 transition-transform text-sm"
        >
          不参与，关闭统计
        </button>
      </div>
    </div>
  </div>
);

export default AnalyticsNoticePopup;
