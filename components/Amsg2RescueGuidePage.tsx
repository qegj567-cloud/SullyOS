import React from 'react';
import guide from '../docs/amsg2-rescue-guide.md?raw';
import { MarkdownDocumentPage } from './legal/LegalDocumentPage';

/** 主动消息 2.0 救援模式的用户指引，正文打包进应用：数据丢了的时候不一定打得开外站，iOS 包也不加载包外内容。 */
const Amsg2RescueGuidePage: React.FC<{ onBack: () => void }> = ({ onBack }) =>
    <MarkdownDocumentPage title="救援模式指引" source={guide} onBack={onBack} />;

export default Amsg2RescueGuidePage;
