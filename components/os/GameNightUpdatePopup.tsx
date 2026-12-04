import React, { useEffect, useRef } from 'react';
import { NovemberNotice } from './NovemberUpdatePopups';
import { trackEvent } from '../../utils/analytics';

/** v3.18 (Game Night) 版本公告。前缀沿用 sullyos_update_，已读记号跨用户空间共用。 */
export const GAME_NIGHT_UPDATE_KEY = 'sullyos_update_20261204_game_night_seen';
const VERSION = { 版本: 'changelog-2026-12-04-game-night' };

export function GameNightUpdatePopup({ onDone, onVisit }: { onDone: () => void; onVisit: () => void }) {
    const shown = useRef(false);
    useEffect(() => {
        if (shown.current) return;
        shown.current = true;
        trackEvent('弹出版本更新提醒', VERSION);
    }, []);
    return <NovemberNotice noticeKey={GAME_NIGHT_UPDATE_KEY} eyebrow="v3.18 · Game Night"
        title="群聊小游戏来了" visitLabel="去群聊玩"
        additionalPages={[{ title: '桌面可以自由摆了', body: <>
            <section>
                <h3>想放哪就放哪</h3>
                <p>长按图标、组件或空白处进入整理，图标和组件都能拖到任意一页的任意空位，横屏和竖屏各存一份。整理时直接划是翻页，按住一下再拖是挪动。</p>
            </section>
            <section>
                <h3>三十多种新组件</h3>
                <p>整理时点左上角的加号打开组件库，按 App 找：天气、相识天数、未读消息、TA 在听、今日预算、待办清单、记忆便利贴……预览里就是你自己的数据。同一种可以加好几个，各自选尺寸、指定角色。</p>
                <p>也可以导入自制组件模板，或者在协同工作里选「桌面组件」，让角色帮你写一个。</p>
            </section>
        </> }, { title: '同行与生活记录', body: <>
            <section>
                <h3>同行</h3>
                <p>打开「同行」先选伙伴，就能边走边聊，可以选镜头布局、语音输入和视频理解。回复会读你们的聊天记录，视频摘要也会记进聊天。</p>
            </section>
            <section>
                <h3>生活记录</h3>
                <p>桌面上的「生活记录」可以拍餐食、扫条码、照着动作图跟练，选未来的日期能排待办。生理期可以按日期更正或清除误记。</p>
            </section>
            <section>
                <h3>时光契约</h3>
                <p>新增角色分册、习惯打卡和可以拆封的时光胶囊。聊天里的约定卡能回到分册，确认赴约后才会加进角色日程。</p>
            </section>
        </> }, { title: 'TA 可以管你的糯米机了', body: <section>
            <p>角色可以帮你锁住某个 App 或某个联系人的聊天窗口，到点自动解开。</p>
            <ul>
                <li>先在「设置 › 应用锁」里勾选哪些能锁。</li>
                <li>再到角色资料页的「应用锁」里打开「允许 TA 上锁」，<strong>默认关闭</strong>。</li>
                <li>然后跟 TA 说想让 TA 帮你管一会儿。急用时可以在设置里一键解除。</li>
            </ul>
        </section> }, { title: '还有这些', body: <>
            <section>
                <ul>
                    <li>离开后消息可以按角色设勿扰时间（默认 23:00–07:00），落在这段时间的消息会等勿扰结束再发。</li>
                    <li>开着主动消息 2.0 发图聊天时，原图不再限制单张大小，同一张图在云端只存一份。</li>
                    <li>上传过的字体可以在「外观 › 全局字体 › 本地文件」里换回或删掉；纯文字备份不再带字体文件，小了很多。</li>
                    <li>应用外观预设前可以勾选要用哪些部分，没勾的保留本机现有的。</li>
                    <li>Spark 可以设置帖子保留多少条、保存多久，收藏的和自己发的不会被清掉。</li>
                    <li>见面「剧情」里收进事件盒的正文可以拆回来，也能从某一层起整段删掉重推。</li>
                    <li>世界书首页重排了书目和分组，导入 TXT 或 DOCX 可以先看正文草稿再保存。</li>
                </ul>
                <aside className="november-notice-worker"><strong>勿扰时间和聊天图片需要新版 Worker</strong><p>开着自动更新的会自己跟上。</p></aside>
            </section>
        </> }]}
        onRead={() => { trackEvent('查看更新说明', VERSION); onDone(); }}
        onDone={() => { trackEvent('跳过本次更新说明', VERSION); onDone(); }}
        onVisit={() => { trackEvent('点立刻体验', VERSION); onVisit(); }}>
        <section>
            <h3>和群友玩一局</h3>
            <p>在群聊里点「＋ → 小游戏」，可以玩默契避雷、谁最懂 TA、你画我猜。揭晓后能把战报和手绘图发回群里。</p>
        </section>
        <section>
            <h3>私聊按住说话</h3>
            <p>私聊表情旁多了麦克风，按住说话、松开发送。语音条跟着聊天装扮走，可以回听原声，也能展开看转写。</p>
            <p className="november-notice-hint">安卓 App 要装新版 APK 才能录音。</p>
        </section>
    </NovemberNotice>;
}
