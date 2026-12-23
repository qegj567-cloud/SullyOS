import React from 'react';
import css from './chatRuntime.generated.css?inline';
import noticeCompatCss from './ChatNoticeCompat.css?inline';
import sideInsetCss from './chatSideInset.css?inline';

/** Travels with chat code: first-paint layout without another stylesheet request. */
const runtimeCss = css + '\n' + noticeCompatCss + '\n' + sideInsetCss;
export default React.memo(function ChatRuntimeStyle() {
    return <style>{runtimeCss}</style>;
});
