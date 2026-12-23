import React from 'react';
import { useOS } from '../../context/OSContext';
import { enterDemoModel, exitDemoModel, isOnDemoModel } from '../../utils/demoModel';
import { hasGuideApi } from '../../utils/firstUseGuide';
import { IS_IOS_PACKAGE } from '../../utils/iosPackage';

/** 设置「API 配置 → 对话」里的演示模式入口，见 docs/fake-llm.md「应用内演示模式」。 */
const DemoModelRow: React.FC = () => {
    const { apiConfig, updateApiConfig } = useOS();
    const on = isOnDemoModel(apiConfig);
    // 开启入口只给 iOS 安装包里还没接好模型的人；已经在演示里时任何平台都留着退出（配置可能随备份导过来）。
    if (!on && (!IS_IOS_PACKAGE || hasGuideApi(apiConfig))) return null;
    return (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/10 bg-primary/5 p-3.5">
            <div>
                <div className="text-sm font-bold text-slate-700">{on ? '演示模式已开启' : '演示模式'}</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    {on
                        ? '当前各项功能使用固定的示例内容，并非 AI 生成。接入自己的模型服务前，请先退出演示。'
                        : '尚未接入模型服务时，可通过固定的示例内容体验大部分功能。示例由本机提供，不联网。'}
                </p>
            </div>
            <button
                type="button"
                onClick={() => (on ? exitDemoModel(updateApiConfig) : enterDemoModel(apiConfig, updateApiConfig))}
                className="shrink-0 rounded-full bg-primary-fill px-3.5 py-1.5 text-xs font-bold text-on-primary hover:bg-primary-fill-focus active:scale-95"
            >
                {on ? '退出演示' : '开启'}
            </button>
        </div>
    );
};

export default DemoModelRow;
