// 回归守卫：前端源码里（不含 worker/ 与只在构建、测试时用的目录），安装包看得到的文字不把运行环境说成浏览器，iOS 包也不提安卓（docs/ios-package.md）。
// 按语法树收集界面文字，遇到按构建分写的地方只走那份构建的一支；新文件不用登记，自动在扫描范围里。
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

type Build = 'TestFlight' | 'App Store' | '安卓';
const BUILDS: Build[] = ['TestFlight', 'App Store', '安卓'];
const BROWSER = /浏览器|\bEdge\b|冻结网页|地址栏|刷新(?:页面|网页)|无法打开网页|网页启动|标签页|其他糯米机页面/;
const ANDROID = /安卓|Android|APK/;

/**
 * 确实要提到别的平台、或安装包走不到的文字。text 省略时整个文件都算。
 * 这张表只许减少：能改成 utils/platformWording.ts 或 IS_PACKAGED_APP 分写的，不要登记到这里。
 */
const EXEMPT: { file: string; text?: string; why: string }[] = [
    // 只在网页版出现
    { file: 'components/WebUpdateNotice.tsx', why: '网页更新提示，安装包不检查网页更新' },
    { file: 'components/appearance/FullscreenSettings.tsx', why: '浏览器全屏，安装包不渲染' },
    { file: 'components/settings/CanaryChannelControl.tsx', text: '将切换回正式版并刷新页面', why: 'canary 只有网页版' },
    { file: 'utils/canaryChangelog.ts', why: 'canary 更新日志，只进 canary 网页构建' },
    { file: 'components/settings/PushSubscriptionPanel.tsx', why: '网页推送的诊断；安装包走 APNs 或 UnifiedPush，显示另一组' },
    { file: 'utils/pushDiagnosticsView.ts', why: '同上，网页推送的诊断' },
    { file: 'utils/pushSubscribeShared.ts', why: '同上，创建网页推送订阅的报错' },
    { file: 'apps/MemoryPalaceApp.tsx', text: '已交给浏览器下载', why: '安装包走系统分享' },
    { file: 'components/settings/SullySupportPage.tsx', why: '安装包走系统分享；iOS 包没有打赏入口' },
    { file: 'components/settings/receipts/ReceiptDialog.tsx', why: '同上' },
    // 只在安卓包出现
    { file: 'components/appearance/NativeAppIconEditor.tsx', why: '安卓桌面图标，iOS 包不渲染' },
    { file: 'utils/androidAppUpdate.ts', why: '安卓包自更新' },
    { file: 'utils/androidUpdateSession.ts', why: '安卓包自更新' },
    { file: 'utils/nativeAlarm.ts', why: '安卓系统闹钟' },
    { file: 'utils/nativeAppIcon.ts', why: '安卓桌面图标' },
    { file: 'utils/unifiedPushPlugin.ts', why: '安卓的 UnifiedPush' },
    // 整个功能不在 iOS 包里
    { file: 'components/appearance/AppIconEditor.tsx', why: '主屏图标编辑器，iOS 包不渲染' },
    { file: 'components/settings/receipts/novemberJournalPages.ts', why: '投喂小票的内容，iOS 包没有打赏入口' },
    { file: 'apps/Settings.tsx', text: '用电脑浏览器(Chrome/Edge)登录', why: '小红书 Cookie 的取法，说的是电脑上的浏览器；iOS 包没有这一页' },
    { file: 'apps/Settings.tsx', text: '刷新页面，点击列表最上方的', why: '同上' },
    { file: 'apps/Settings.tsx', text: '从浏览器登录后复制完整 cookie', why: '同上' },
    { file: 'utils/customApps/devGuide.ts', why: '写给做 App 的模型看，iOS 包没有「App 制作」；说的是 App 的运行环境' },
    // 会打进 Worker，不能引用平台判断
    { file: 'utils/networkFailureDiagnosis.ts', text: '浏览器报告当前离线', why: '网页版的初判，安装包按 isPackagedApp 换成另一张表' },
    { file: 'utils/networkFailureDiagnosis.ts', text: '被浏览器的混合内容策略拦截', why: '同上' },
    { file: 'utils/networkFailureDiagnosis.ts', text: '浏览器没有向页面提供', why: '同上' },
    { file: 'utils/networkFailureDiagnosis.ts', text: '被浏览器扩展（', why: '同上' },
    { file: 'utils/xhsMcpClient.ts', why: '小红书连接测试的报错。iOS 包不带小红书；安卓包仍会提到浏览器，下次重打主动消息 Worker 时改为由界面传入 isPackagedApp' },
    { file: 'utils/amsgThirdPartyPush.ts', why: '推送 App 自己的适用平台；iOS 包的说明在 PushModeSelector.tsx 另写' },
    // 说的不是运行环境
    { file: 'apps/BrowserApp.tsx', why: '虚构的浏览器 App，「浏览器」「新标签页」是它的界面' },
    { file: 'utils/apiCallLog.ts', text: '浏览器', why: '上面那个 App 在调用记录里的名字' },
    { file: 'apps/PersonaSim.tsx', why: '给模型的剧情提示，角色手机里的浏览器' },
    { file: 'utils/personaSimLog.ts', text: '，标签页：', why: '同上' },
    { file: 'apps/ScheduleApp.tsx', text: '切换日程标签页', why: '使用统计的事件名' },
    { file: 'utils/desktopPet/travelAnecdotes.ts', why: '桌宠的旅行见闻' },
    { file: 'utils/desktopPet/islands.ts', text: 'Edge-01', why: '岛屿名' },
    { file: 'utils/realtimeContext.ts', text: '请先确认浏览器能否直接打开该地址', why: '让用户用手机上的浏览器打开网址，各平台都做得到' },
    { file: 'utils/sullyHelpDesk.ts', text: '设置摘要里的「当前平台」', why: '给十一号的答题规则，本身就在说各平台的差别' },
    { file: 'utils/builtinPartsPack.ts', why: '捏人器素材包里给维护者看的说明文件' },
];
const EXEMPT_LIMIT = 38;

/** 条件在这份构建里的真假；和构建无关时为 undefined。 */
const truth = (node: ts.Node, build: Build): boolean | undefined => {
    if (ts.isParenthesizedExpression(node)) return truth(node.expression, build);
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
        const name = ts.isIdentifier(node) ? node.text : node.name.text;
        if (name === 'IS_IOS_PACKAGE') return build !== '安卓';
        // 主动消息设置里 iOS 包走 APNs、按「系统推送」处理，nativeApp 只指走 ntfy 的安卓包
        if (name === 'nativeApp') return build === '安卓';
        // isPackagedApp、inApp 是会打进 Worker 的诊断文件里的参数名，由界面传入 IS_PACKAGED_APP
        return name === 'IS_PACKAGED_APP' || name === 'isPackagedApp' || name === 'inApp' ? true : undefined;
    }
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) { const value = truth(node.operand, build); return value === undefined ? undefined : !value; }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'packageHas') {
        const feature = node.arguments[0];
        if (build === '安卓') return true;
        return ts.isStringLiteral(feature) ? build === 'TestFlight' && feature.text === 'customApps' : undefined;
    }
    if (ts.isBinaryExpression(node)) {
        const [left, right] = [truth(node.left, build), truth(node.right, build)];
        if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return left === false || right === false ? false : left && right;
        if (node.operatorToken.kind === ts.SyntaxKind.BarBarToken) return left || right ? true : left === false && right === false ? false : undefined;
    }
    return undefined;
};
const UNSEEN_CALL = /^(?:console\.(?:log|info|debug|warn)|trackEvent)$/;

const leaksOf = (source: string, build: Build, file = 'source.tsx') => {
    const elsewhere = build === '安卓' ? [BROWSER] : [BROWSER, ANDROID];
    const leaks: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
        // console.warn 及以下只进控制台、不进「查看报错」；统计事件名和取值用户看不到
        if (ts.isCallExpression(node) && UNSEEN_CALL.test(node.expression.getText())) return;
        if (ts.isConditionalExpression(node) || ts.isIfStatement(node)) {
            const [test, yes, no] = ts.isIfStatement(node) ? [node.expression, node.thenStatement, node.elseStatement] : [node.condition, node.whenTrue, node.whenFalse];
            const value = truth(test, build);
            if (value !== undefined) { const taken = value ? yes : no; if (taken) visit(taken); return; }
        }
        if (ts.isBinaryExpression(node) && truth(node, build) === false) return;
        // 自查步骤一类的条目自带 only: 'web'，只在网页版列出
        if (ts.isObjectLiteralExpression(node) && node.properties.some(item => item.getText() === "only: 'web'")) return;
        if ((ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) && elsewhere.some(words => words.test(node.text))) leaks.push(node.text.trim().replace(/\s+/g, ' '));
        ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
    return leaks;
};

describe('按构建分写的文字', () => {
    it('扫描本身认得注释、分写的两支和日志', () => {
        const everywhere = (source: string) => BUILDS.map(build => leaksOf(source, build));
        expect(everywhere("a('image/*'); say('请检查浏览器'); b('*/'); // 浏览器")).toEqual([['请检查浏览器'], ['请检查浏览器'], ['请检查浏览器']]);
        expect(everywhere("say(IS_IOS_PACKAGE ? '甲' : '浏览器'); say(!IS_IOS_PACKAGE && 'APK')")).toEqual([[], [], ['浏览器']]);
        expect(everywhere("say(IS_PACKAGED_APP ? '甲' : '浏览器'); if (input.isPackagedApp) say('乙'); else say('地址栏')")).toEqual([[], [], []]);
        expect(everywhere("say(IS_PACKAGED_APP ? '浏览器' : '甲')")).toEqual([['浏览器'], ['浏览器'], ['浏览器']]);
        expect(everywhere("say(packageHas('customApps') && '安卓'); say(packageHas('weibo') && 'APK')")).toEqual([['安卓'], [], []]);
        expect(everywhere('const a = <p>{!IS_IOS_PACKAGE && <b>安卓</b>}地址栏{ready && !IS_IOS_PACKAGE && <i>APK</i>}</p>')).toEqual([['地址栏'], ['地址栏'], ['地址栏']]);
        expect(everywhere("say(packageHas(name) ? '甲' : '地址栏'); say([{ text: '标签页', only: 'web' }])")).toEqual([['地址栏'], ['地址栏'], []]);
        expect(everywhere("console.warn('浏览器'); trackEvent('切换标签页'); console.error('浏览器')")).toEqual([['浏览器'], ['浏览器'], ['浏览器']]);
    });

    it('安装包里没有把环境说成浏览器的文字，iOS 包不提安卓；豁免表没有多余的条目', () => {
        const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.ts', '*.tsx'], { encoding: 'utf8' }).trim().split('\n')
            .filter(file => !/\.test\.tsx?$|^(?:worker|scripts|server|test|art|api|netlify|cloudflare|prototypes|ios|android)\//.test(file));
        expect(files.length).toBeGreaterThan(1500);
        const used = new Set<number>();
        const leaks = files.flatMap(file => {
            const source = readFileSync(file, 'utf8');
            if (!BROWSER.test(source) && !ANDROID.test(source)) return [];
            return BUILDS.flatMap(build => leaksOf(source, build, file).flatMap(text => {
                const at = EXEMPT.findIndex(item => item.file === file && (!item.text || text.includes(item.text)));
                if (at >= 0) { used.add(at); return []; }
                return [`${build} · ${file}: ${text.slice(0, 100)}`];
            }));
        });
        expect(leaks).toEqual([]);
        expect(EXEMPT.filter((_, at) => !used.has(at))).toEqual([]);
        expect(EXEMPT.length).toBeLessThanOrEqual(EXEMPT_LIMIT);
    }, 60_000);
});
