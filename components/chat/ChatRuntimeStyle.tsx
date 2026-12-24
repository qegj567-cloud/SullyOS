import React from 'react';
import utilitiesCss from './chatRuntime.generated.css?inline';
import noticeCompatCss from './ChatNoticeCompat.css?inline';
import sideInsetCss from './chatSideInset.css?inline';
import shortCss from './chatShort.css?inline';

const UTILITIES_ID = 'chat-utility-css';

/**
 * 预编译的工具类只为首次渲染就有布局，和页面 Tailwind 生成的是同一批规则。它放在 head 最前面，
 * 页面样式、组件 CSS 和 short: / sm: 变体都排在它后面；放在聊天节点里会反过来盖过它们。
 * 装上后留着：内容与页面样式重复，来回增删只会让整页重算样式。
 */
const installUtilities = () => {
    if (document.getElementById(UTILITIES_ID)) return;
    const style = document.createElement('style');
    style.id = UTILITIES_ID;
    style.textContent = utilitiesCss;
    document.head.prepend(style);
};

/** 要盖过工具类、又要让作者的 CSS 盖过的几段，排在页面样式之后、美化之前。 */
const chatCss = noticeCompatCss + '\n' + sideInsetCss + '\n' + shortCss;

/** Travels with chat code: first-paint layout without another stylesheet request. */
export default React.memo(function ChatRuntimeStyle() {
    React.useInsertionEffect(installUtilities, []);
    return <style>{chatCss}</style>;
});
