// 随反馈一起发的环境信息：应用采集，页面上列出全部内容；对话模型名称可以关掉。新建反馈和「我也有相同问题」共用。
import React, { useEffect, useState } from 'react';
import { describeEnvironment, describeModel } from '../../utils/community/draft';
import { useOS } from '../../context/OSContext';
import Switch from '../os/Switch';
import { ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS, SECTION_HEADING_CLASS } from '../os/fieldStyles';
import DiscordText from './DiscordText';

/** text 是写进正文的内容，还没采集完时是空串，这时先别发。 */
export function useEnvironmentInfo(onEdit: () => void): { text: string; field: (disabled: boolean) => React.ReactNode } {
  const [environment, setEnvironment] = useState('');
  const [withModel, setWithModel] = useState(true);
  const model = useOS().apiConfig.model.trim();
  useEffect(() => { let alive = true; void describeEnvironment().then((value) => { if (alive) setEnvironment(value); }); return () => { alive = false; }; }, []);
  const text = environment && withModel && model ? `${environment}\n${describeModel(model)}` : environment;
  return {
    text,
    field: (disabled) => (
      <>
        <h2 className={SECTION_HEADING_CLASS}>调试信息</h2>
        <p className={ROW_SUB_CLASS}>以下信息将随反馈一并发布。</p>
        <div className="my-3 rounded-2xl bg-slate-50 px-3 py-2.5"><DiscordText text={text} /></div>
        {model && (
          <div className={`${ROW_CLASS} !border-t`}>
            <span className="min-w-0 flex-1"><span className={ROW_TITLE_CLASS}>附带对话模型名称</span><span className={ROW_SUB_CLASS}>与模型无关的问题可以关闭</span></span>
            <Switch checked={withModel} disabled={disabled} aria-label="附带对话模型名称" onChange={(on) => { onEdit(); setWithModel(on); }} />
          </div>
        )}
      </>
    ),
  };
}
