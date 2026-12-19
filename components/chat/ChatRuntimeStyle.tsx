import React from 'react';
import css from './chatRuntime.generated.css?inline';
import noticeCompatCss from './ChatNoticeCompat.css?inline';

/** Travels with chat code: first-paint layout without another stylesheet request. */
const runtimeCss = css + '\n' + noticeCompatCss;
export default React.memo(function ChatRuntimeStyle() {
    return <style>{runtimeCss}</style>;
});
