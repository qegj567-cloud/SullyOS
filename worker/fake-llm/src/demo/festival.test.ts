import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseValentineDialogue } from '../../../../components/ValentineEvent';
import { extractJSON } from '../../../../components/WhiteDayEvent';
import { ContextBuilder } from '../../../../utils/context';
import { LIKE520_BANNED_WORDS, runLike520CallA, runLike520CallB, type Like520CallAResult } from '../../../../utils/like520/prompts';
import { buildQixiMemoryBundlePhasePrompt, parseQixiMemoryBundle, prepareQixiMemoryBundle, QIXI_SCENE_IDS, type QixiMemoryBundle, type QixiSceneId } from '../../../../utils/qixiMemoryBundle';
import { buildQixiFinalePrompt, createQixiReunionFallback, parseQixiPromise, parseQixiReunion, prepareQixiReunion, resolveQixiPortraitPlan } from '../../../../utils/qixiReunion';
import { resolveQixiWordArtifacts, resolveQixiWordSelectionIds } from '../../../../utils/qixiSessionState';
import { buildYearReviewPrompt, parseYearReviewAi } from '../../../../utils/yearReview/ai';
import { askDemo, DEMO_API, expectClean, expectInSource, installDemoTransport, materialGuard } from '../../../../test/helpers/demoKit';
import { festival } from './festival';
import { DEMO_MARK } from './types';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const user = { name: '小明' } as any;
let seq = 0;
const nextChar = (extra: object = {}) => ({ id: `demo-festival-${++seq}`, name: '阿一', memories: [], ...extra }) as any;
const chars = (text: string) => [...text].length;

/** 提示词写在组件里：把那段模板从源码里截出来求值，拿到和线上一字不差的提示词；源码改了措辞，下面的测试先挂。 */
function promptFrom(file: string, from: string, to: string, result: string, vars: Record<string, unknown>, prefix = ''): string {
    const source = readFileSync(file, 'utf8');
    const start = source.indexOf(from);
    const end = source.indexOf(to, start);
    expect(start, `${file} 里找不到：${from}`).toBeGreaterThan(-1);
    expect(end, `${file} 里找不到：${to}`).toBeGreaterThan(start);
    return new Function(...Object.keys(vars), `${prefix}${source.slice(start, end)}\nreturn ${result};`)(...Object.values(vars));
}

const EMOTIONS = ['normal', 'happy', 'angry', 'sad', 'shy'];

it('最近聊天里带着求助的话时，活动照常进行', () => {
    materialGuard('情人节剧情生成', line => `[最近记录 (Previous Context)]:\nuser: ${line}\n\n---\n\n当前可用的表情：normal, happy, sad`,
        content => expect(parseValentineDialogue(content).length).toBeGreaterThanOrEqual(10));
});

it('年度报告：各栏齐全，叫得出名字，不提具体数目，也不替用户编往事', () => {
    const ask = (userName: string) => parseYearReviewAi(askDemo('年度报告', buildYearReviewPrompt({ year: 2026, userName, charName: '阿一', material: '## 报告里的数字' })).content)!;
    const ai = ask('小明');
    expect(ai.letter).toContain('小明');
    expect(ai.opening.startsWith(DEMO_MARK)).toBe(true);
    expect(Object.values(ai.comments).every(Boolean)).toBe(true);
    expect(ai.keywords).toHaveLength(3);
    expect(ai.memories).toEqual([]);
    expect(Object.values(ai.comments).join('') + ai.letter).not.toMatch(/\d/);
    expect(ask('').letter.startsWith('你，')).toBe(true);
});

describe('情人节', () => {
    const FILE = 'components/ValentineEvent.tsx';
    const ask = (availableEmotions: string[], turn = 0) => {
        const prompt = promptFrom(FILE, 'const valentinePrompt = `', 'const data = await safeFetchJson', 'valentinePrompt', {
            userProfile: user, availableEmotions, virtualTime: { day: '周六', hours: 20, minutes: 14 },
        });
        return askDemo('情人节剧情生成', `[最近记录 (Previous Context)]:\nuser: 在吗\n\n---\n\n${prompt}`, { turn }).content;
    };

    it('三套台词都能按行解析，表情只用列出来的，标记不影响第一行', () => {
        const seen = new Set<string>();
        for (const turn of [0, 1, 2]) {
            const content = ask(EMOTIONS, turn);
            const lines = parseValentineDialogue(content);
            expect(lines).toHaveLength(content.split('\n').length);
            expect(lines.length).toBeGreaterThanOrEqual(10);
            expect(lines[0].text.startsWith(DEMO_MARK)).toBe(true);
            expect(lines.every(line => EMOTIONS.includes(line.emotion) && !line.text.startsWith('['))).toBe(true);
            expect(new Set(lines.map(line => line.emotion)).size).toBeGreaterThan(2);
            expect(content).toContain('小明');
            expect(content).toContain('情人节');
            seen.add(content);
        }
        expect(seen.size).toBe(3);
    });

    it('角色只有自定义表情、或一张立绘都没有时，标签也不会露出来', () => {
        for (const emotions of [['微笑', 'wink'], ['微笑'], []]) {
            const lines = parseValentineDialogue(ask(emotions));
            expect(lines.every(line => /^\w+$/.test(line.emotion) && !line.text.includes('['))).toBe(true);
            if (emotions.includes('wink')) expect(lines.every(line => line.emotion === 'wink')).toBe(true);
        }
    });
});

describe('白色情人节：出题 → 批改 → 点评 → 摆件', () => {
    const FILE = 'components/WhiteDayEvent.tsx';
    const vars = { userProfile: user, char: { name: '阿一' }, availableEmotions: EMOTIONS, QUIZ_PASS_SCORE: 5, QUIZ_TOTAL: 7 };
    const quizOf = (turn: number) => extractJSON(askDemo('默契问答出题', promptFrom(FILE, 'const prompt = `### 特别活动：白色情人节默契测验', 'const data = await safeFetchJson', 'prompt', vars), { turn }).content);
    const review = (quizData: any, userAnswers: number[], turn = 0) => extractJSON(askDemo('默契答卷批改',
        promptFrom(FILE, 'const answerSummary =', 'const data = await safeFetchJson', 'prompt', { ...vars, quizData, userAnswers }), { turn }).content);
    /** 与 generateComment 里的拆行写法相同。 */
    const commentLines = (content: string) => content.split('\n').map(line => {
        const match = line.trim().match(/^\[(\w+)\]\s*(.+)$/)!;
        return { emotion: match[1], text: match[2].replace(/^["「『]|["」』]$/g, '') };
    });

    it('两套题都是七道四选一，答案位置不固定', () => {
        const quizzes = [0, 1].map(quizOf);
        expect(quizzes[0].questions[0].question).not.toBe(quizzes[1].questions[0].question);
        for (const { intro, questions } of quizzes) {
            expect(intro.startsWith(DEMO_MARK)).toBe(true);
            expect(questions).toHaveLength(7);
            for (const q of questions) {
                expect(chars(q.question)).toBeLessThanOrEqual(45);
                expect(new Set(q.options).size).toBe(4);
                expect(q.options[q.correctIndex]).toBeTruthy();
                expect(q.correctThought && q.wrongThought).toBeTruthy();
            }
            expect(new Set(questions.map((q: any) => q.correctIndex)).size).toBe(4);
        }
    });

    it('批改逐题引用实际选项：全对、放水及格、重答、再答放水', () => {
        for (const turn of [0, 1]) {
            const quiz = quizOf(turn);
            const right: number[] = quiz.questions.map((q: any) => q.correctIndex);
            const missed = (count: number) => right.map((answer, i) => (i < count ? (answer + 1) % 4 : answer));
            const check = (answers: number[], attempt: number, score: number) => {
                const result = review(quiz, answers, attempt);
                expect(result.reviews.map((r: any) => r.questionIndex)).toEqual([0, 1, 2, 3, 4, 5, 6]);
                result.reviews.forEach((r: any, i: number) => {
                    expect(r.dialogue).toContain(answers[i] < 0 ? '空着' : quiz.questions[i].options[answers[i]]);
                    expect(EMOTIONS).toContain(r.emotion);
                    if (answers[i] === right[i]) expect(r.isCorrect).toBe(true);
                });
                expect(result.finalScore).toBe(score);
                expect(result.reviews.filter((r: any) => r.isCorrect)).toHaveLength(score);
                expect(result.finalDialogue.startsWith(DEMO_MARK)).toBe(true);
                expect(result.finalDialogue).toContain(`${score} 道`);
                expect(Boolean(result.chocolateDialogue)).toBe(score >= 5);
                return result;
            };
            check(right, 0, 7);
            check(missed(2), 0, 5);
            expect(JSON.stringify(check(missed(4), 0, 5))).toContain('放水');
            check(missed(6), 0, 1);
            check(missed(6), 1, 5);
            check(right.map(() => -1), 0, 0);
        }
    });

    it('题目不是示例出的，也按请求里的作答批改；没有答卷时交回默认回复', () => {
        const quiz = { questions: Array.from({ length: 7 }, (_, i) => ({ question: `问题${i}`, options: ['甲', '乙', '丙', '丁'], correctIndex: 1 })) };
        const result = review(quiz, [1, 1, 1, 1, 1, 0, 0]);
        expect(result.finalScore).toBe(5);
        expect(result.reviews[5].dialogue).toContain('甲');
        expect(result.reviews[5].dialogue).toContain('乙');
        expect(festival.replies['默契答卷批改']({ requestText: '没有答卷', turn: 0 } as any)).toBeNull();
    });

    it('点评两种请求都写明不识别图片，三套轮换', () => {
        expectInSource(FILE, 'line.match(/^\\[(\\w+)\\]\\s*(.+)$/)');
        const prompts = [
            promptFrom(FILE, 'const prompt = `这是你和', 'const ask =', 'prompt', vars),
            promptFrom(FILE, 'return ask(`你和', '});', 'ask()', vars, 'const ask = text => text; '),
        ];
        const seen = new Set<string>();
        for (const prompt of prompts) for (const turn of [0, 1, 2]) {
            const { content } = askDemo('手作巧克力点评', prompt, { turn });
            const lines = commentLines(content);
            expect(lines).toHaveLength(4);
            expect(lines[0].text).toMatch(/^（演示内容）演示模式不识别图片/);
            expect(lines.every(line => EMOTIONS.includes(line.emotion))).toBe(true);
            seen.add(content);
        }
        expect(seen.size).toBe(3);
    });

    it('摆件名称和描述都在字数内', () => {
        const text = promptFrom(FILE, "{ type: 'text', text: `这是 ${char.name}", ",\n                                    { type: 'image_url'", 'part.text', vars, 'const part = ');
        for (const turn of [0, 1, 2]) {
            const { content } = askDemo('巧克力摆件生成', text, { turn });
            const { name, desc } = JSON.parse(content.match(/\{[\s\S]*?\}/)![0]);
            expect(chars(name)).toBeLessThanOrEqual(8);
            expect(desc.startsWith(DEMO_MARK)).toBe(true);
            expect(chars(desc.slice(DEMO_MARK.length))).toBeLessThanOrEqual(30);
        }
    });
});

describe('520：主剧本 → 醒来与信', () => {
    const banned = new RegExp(LIKE520_BANNED_WORDS.join('|'));
    /** 与 Like520Event.tsx 的 WishPaperOverlay 相同：从场景旁白里取纸条上的那行字。 */
    const wishOf = (scene: string) => scene.match(/[:：][\s]*[「『"""]?([^」』"""]+?)[」』"""]?\s*$/)?.[1];

    const checkScript = (script: Like520CallAResult) => {
        expect(JSON.stringify(script)).not.toMatch(banned);
        const spoken = [...script.opening, ...Object.values(script.tucao_responses).flat(), ...script.anchors.flatMap(a => a.dialogue), ...script.touch_lines, ...script.reveal_transition, ...script.uncovered_line];
        // 对白必须是纯对白：不夹括号动作
        expect(spoken.filter(line => /[（(*]/.test(line))).toEqual([]);
        expect(script.opening.length).toBeGreaterThanOrEqual(6);
        expect(script.opening.length).toBeLessThanOrEqual(10);
        expect(script.anchors.length).toBeGreaterThanOrEqual(7);
        expect(script.anchors.length).toBeLessThanOrEqual(10);
        expect(new Set(script.anchors.map(a => a.item_label)).size).toBe(script.anchors.length);
        script.anchors.forEach((anchor, i) => {
            expect(anchor.is_photo_anchor).toBe(i === script.anchors.length - 1);
            expect(chars(anchor.item_label)).toBeLessThanOrEqual(4);
            expect(anchor.user_action_options).toHaveLength(3);
            for (const option of anchor.user_action_options) { expect(option).toMatch(/^你/); expect(chars(option)).toBeLessThanOrEqual(15); }
            expect(anchor.dialogue.length).toBeGreaterThanOrEqual(5);
            expect(anchor.dialogue.length).toBeLessThanOrEqual(9);
        });
        const wish = wishOf(script.anchors.at(-1)!.scene);
        expect(wish).toMatch(/^(?:第三条不着急|希望薄荷)[\s\S]*[。？]$/);
        expect(script.touch_lines.length).toBeGreaterThanOrEqual(12);
        expect(script.touch_lines.length).toBeLessThanOrEqual(18);
        expect(script.reveal_transition.length).toBeGreaterThanOrEqual(3);
        expect(script.reveal_transition.at(-1)).toContain('你');
        expect(script.uncovered_line.length).toBeGreaterThanOrEqual(16);
        expect(script.uncovered_line.length).toBeLessThanOrEqual(28);
        expect(chars(script.uncovered_line.join(''))).toBeGreaterThanOrEqual(350);
    };

    it('两轮都能一次生成到底，信里不出现禁用词', async () => {
        expectInSource('components/Like520Event.tsx', 'sceneText.match(/[:：][\\s]*[「『"""]?([^」』"""]+?)[」』"""]?\\s*$/)');
        vi.spyOn(console, 'log').mockImplementation(() => {}); // 520 会把整份剧本打进日志
        const calls = installDemoTransport();
        const runs: string[] = [];
        for (const tucao of ['becamesmall', 'cute'] as const) {
            const char = nextChar();
            const script = await runLike520CallA(char, user, DEMO_API, []);
            checkScript(script);
            expect(script.anchors.at(-1)!.scene).toContain('小明');
            const { wake_up, letter } = await runLike520CallB(char, user, DEMO_API, script, tucao, []);
            expect(wake_up.length).toBeGreaterThanOrEqual(3);
            expect(wake_up.length).toBeLessThanOrEqual(5);
            expect(wake_up.join('')).not.toMatch(/[（(*]/);
            expect(letter.startsWith(DEMO_MARK)).toBe(true);
            expect(chars(letter)).toBeGreaterThanOrEqual(700);
            expect(wake_up.join('') + letter).not.toMatch(banned);
            expect(letter).not.toMatch(/亲爱的|今天那个下午|刚才那个梦/);
            runs.push(JSON.stringify([script, letter]));
        }
        // 校验失败会自动重试；恰好四次说明每段都一次通过
        expect(calls.map(call => call.purpose)).toEqual(['520活动主剧本生成', '520活动书信与尾声生成', '520活动主剧本生成', '520活动书信与尾声生成']);
        for (const call of calls) expectClean(call.content);
        expect(runs[0]).not.toBe(runs[1]);
    });
});

describe('七夕：上篇 → 中篇 → 下篇与鹊桥 → 重逢立约', () => {
    const TITLES: Record<QixiSceneId, string> = { lostLayer: '失联层', doubleWish: '双面祈愿处', threadNeedle: '穿针乞巧处', offerings: '供果与记忆陈列', reflection: '投针照影', nightMarket: '乞巧市', wordCloud: '葡萄架下的词云' };
    const within = (text: string, min: number, max: number) => {
        expect(chars(text), text).toBeGreaterThanOrEqual(min);
        expect(chars(text), text).toBeLessThanOrEqual(max);
    };

    const checkBundle = (bundle: QixiMemoryBundle) => {
        const evidenceIds = bundle.evidence.map(item => item.id);
        expect(new Set(evidenceIds).size).toBe(evidenceIds.length);
        expect(bundle.artifacts.every(item => item.evidenceIds.every(id => evidenceIds.includes(id)))).toBe(true);
        expect(bundle.openingChat).toHaveLength(2);
        expect(bundle.openingChat[0].startsWith(DEMO_MARK)).toBe(true);
        expect(bundle.openingChat.join('')).not.toMatch(/七夕|活动|梦|夹层/);
        expect(bundle.personalizedSceneIds).toEqual([...QIXI_SCENE_IDS]);
        const uses = new Map<string, Set<string>>();
        for (const sceneId of QIXI_SCENE_IDS) {
            const scene = bundle.scenes[sceneId];
            expect(scene.artifactIds.every(id => bundle.artifacts.some(item => item.id === id))).toBe(true);
            within(String(scene.transitionLines!.length), 1, 1);
            for (const line of scene.transitionLines!) {
                within(line, 12, 38);
                expect(line).not.toMatch(/数据流|字符化|上下文|协议|接口|系统指令|【/);
            }
            // 旁白用第二人称；角色那一层还不知道对面是谁，不能说「你」，也不能叫出名字
            const narration = [...scene.transitionLines!, scene.memoryLine, scene.reveal, ...scene.options.flatMap(option => [option.label, option.result])];
            const inner = [scene.charAction, scene.charVisibleText, scene.charMutter, scene.charContribution, ...(scene.charQuips ?? []), ...scene.options.map(option => option.charReply)].filter(Boolean) as string[];
            expect(narration.join('\n')).not.toMatch(/User|用户|玩家|ta|他|她|小明|阿一/);
            expect(inner.join('\n')).not.toMatch(/你|小明|阿一|User/);
            expect([...narration, ...inner].join('\n')).not.toMatch(/\be\d+\b|\ba\d+\b|evidence|微微发亮|泛起涟漪|轻轻颤动/);
            for (const quip of scene.charQuips!) within(quip, 4, 26);
            expect(scene.options).toHaveLength(sceneId === 'wordCloud' ? 0 : 3);
            for (const option of scene.options) {
                expect(option.evidenceIds.length).toBeGreaterThan(0);
                for (const id of option.evidenceIds) {
                    expect(evidenceIds).toContain(id);
                    uses.set(id, (uses.get(id) ?? new Set()).add(sceneId));
                }
            }
        }
        // 同一条记忆最多服务两站
        for (const [id, scenes] of uses) expect(scenes.size, id).toBeLessThanOrEqual(2);
        const { lostLayer, doubleWish, offerings, nightMarket, wordCloud } = bundle.scenes;
        within(lostLayer.charMutter!, 2, 18);
        within(lostLayer.charVisibleText!, 2, 36);
        expect(lostLayer.charQuips).toHaveLength(2);
        for (const option of lostLayer.options) within(option.charReply!, 4, 48);
        within(doubleWish.charVisibleText!, 2, 36);
        expect(doubleWish.charVisibleText).toMatch(/^希望/);
        within(offerings.charContribution!, 2, 24);
        within(nightMarket.charContribution!, 2, 24);
        expect(wordCloud.charQuips).toHaveLength(3);
        const words = resolveQixiWordArtifacts(wordCloud.artifactIds, wordCloud.charSelectionIds, bundle.artifacts);
        expect(words).toHaveLength(20);
        expect(words.every(word => word.kind === 'trait')).toBe(true);
        expect(resolveQixiWordSelectionIds(wordCloud.charSelectionIds, words)).toHaveLength(3);
        const { userMagpies, charMagpies, finalMagpie } = bundle.bridge!;
        for (const side of [userMagpies, charMagpies]) {
            within('x'.repeat(side.length), 1, 6);
            expect(new Set(side.map(item => item.evidenceId)).size).toBe(side.length);
            for (const magpie of side) expect(bundle.evidence.find(item => item.id === magpie.evidenceId)).toMatchObject({ fact: magpie.memory, object: magpie.name });
        }
        expect(finalMagpie.name).toBe('小明');
        expect(finalMagpie.line).not.toMatch(/果然是你|就知道是你|找到你/);
    };

    it('照真实顺序连走两遍：每段的结果进入下一段的请求，最后落成约定', async () => {
        const calls = installDemoTransport();
        const seen = new Set<string>();
        for (const [char, expression] of [[nextChar(), null], [nextChar({ sprites: { normal: 'n', happy: 'h', shy: 's', chibi: 'c' } }), 'key']] as const) {
            const phases: string[] = [];
            const { bundle, usedFallback } = await prepareQixiMemoryBundle(char, user, DEMO_API, { forceRegenerate: true, onPhaseReady: phase => { phases.push(phase); } });
            expect(phases).toEqual(['first', 'second', 'third']);
            expect(usedFallback).toBe(false);
            checkBundle(bundle);
            expectClean(JSON.stringify(bundle));

            const journey = QIXI_SCENE_IDS.map(sceneId => ({ sceneId, sceneName: TITLES[sceneId], sharedObject: bundle.scenes[sceneId].sharedObject, userChoices: [], userResults: [], charAction: bundle.scenes[sceneId].charAction }));
            const finale = await prepareQixiReunion(char, user, DEMO_API, bundle, journey);
            expectClean(JSON.stringify(finale));
            expect(finale.reunion.lines.slice(0, 2).join('')).toContain('小明');
            within('x'.repeat(finale.reunion.lines.length), 3, 5);
            within('x'.repeat(finale.companionshipReflection.length), 4, 7);
            within('x'.repeat(finale.blessing.length), 4, 7);
            within('x'.repeat(finale.touch.invitation.length), 1, 3);
            expect(finale.blessing.join('')).toContain('七夕快乐');
            expect(finale.returnMessage.startsWith(DEMO_MARK)).toBe(true);
            // 台词里提到的记忆会在画面上亮起来，至少要有一处
            expect(bundle.evidence.some(item => [...finale.reunion.lines, ...finale.companionshipReflection, ...finale.blessing].some(line => line.includes(item.object)))).toBe(true);
            const { lineExpressions } = finale.portrait;
            expect(lineExpressions.blessing).toHaveLength(finale.blessing.length);
            const faces = Object.values(lineExpressions).flat();
            if (expression) expect(new Set(faces)).toEqual(new Set(['normal', 'happy', 'shy']));
            else expect(faces.every(face => face === null)).toBe(true);
            seen.add(JSON.stringify([bundle.openingChat, finale.reunion]));
        }
        expect(seen.size).toBe(2);
        expect(calls.slice(0, 4).map(call => call.purpose)).toEqual(['七夕双层记忆·上篇', '七夕双层记忆·中篇', '七夕双层记忆·下篇与鹊桥', '七夕重逢立约']);
    });

    it('重逢台词没有被安全过滤吃掉，逐句表情与台词等长', () => {
        const char = nextChar({ sprites: { normal: 'n', love: 'l' } });
        const plan = resolveQixiPortraitPlan(char);
        const bundle = parseQixiMemoryBundle('{"scenes":{}}')!;
        for (const turn of [0, 1]) {
            const { content } = askDemo('七夕重逢立约', buildQixiFinalePrompt(char, user, bundle, [], plan), { turn, stream: true });
            const raw = JSON.parse(content);
            const reunion = parseQixiReunion(content, createQixiReunionFallback(char, user, plan), plan)!;
            const promise = parseQixiPromise(content, reunion, plan)!;
            expect(promise.reunion.lines).toEqual(raw.reunion.lines);
            expect(promise.metaReflection).toEqual(raw.metaReflection);
            expect(promise.companionshipReflection).toEqual(raw.companionshipReflection);
            expect(promise.blessing).toEqual(raw.blessing);
            expect(promise.touch).toEqual(raw.touch);
            for (const [group, lines] of [['reunion', raw.reunion.lines], ['metaReflection', raw.metaReflection], ['companionshipReflection', raw.companionshipReflection], ['blessing', raw.blessing], ['invitation', raw.touch.invitation]] as const) {
                expect(raw.portrait.lineExpressions[group]).toHaveLength(lines.length);
            }
        }
    });

    it('前一段换了编号时，中篇和下篇照底稿里的编号引用', async () => {
        const seed = JSON.stringify({ evidence: ['m-1', 'm-2', 'm-3'].map(id => ({ id, fact: `${id} 的往事`, object: `${id} 的物件`, tags: [] })), artifacts: [], completedScenes: {} });
        const ask = async (purpose: string, phase: 'second' | 'third') => JSON.parse(askDemo(purpose, await ContextBuilder.buildCharacterRequest({ scene: 'apps.qixi', char: nextChar(), user }, [
            { role: 'user', content: buildQixiMemoryBundlePhasePrompt({ name: '阿一' } as any, user, undefined, phase, seed) },
        ]) as any, { stream: true }).content);
        const second = await ask('七夕双层记忆·中篇', 'second');
        const third = await ask('七夕双层记忆·下篇与鹊桥', 'third');
        const cited = [second, third].flatMap(chunk => Object.values<any>(chunk.scenes).flatMap(scene => scene.options.flatMap((option: any) => option.evidenceIds)));
        expect(cited.length).toBe(12);
        expect(cited.every((id: string) => /^m-[123]$/.test(id))).toBe(true);
        for (const side of [third.bridge.userMagpies, third.bridge.charMagpies]) {
            expect(new Set(side.map((item: any) => item.evidenceId)).size).toBe(side.length);
            expect(side.every((item: any) => item.memory === `${item.evidenceId} 的往事`)).toBe(true);
        }
    });

    it('角色的层色避开用户选的相近颜色', () => {
        const color = (userColor: string) => JSON.parse(askDemo('七夕双层记忆·上篇', buildQixiMemoryBundlePhasePrompt({ name: '阿一' } as any, user, userColor, 'first')).content).charLayerColor;
        expect(color('#F2B36F')).toBe('#8FC8FF');
        expect(color('#7FA9E8')).toBe('#F0B66F');
    });
});
