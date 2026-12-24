// @vitest-environment jsdom
// 自习室：等模型期间换章节、离开、删课程、改别的数据，结果只合并自己那一份；停止和失败时输入、旧内容都在，能从原处重试。
import { settleTurns } from './testSettle';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const os = vi.hoisted(() => ({
    characters: [{ id: 'tutor', name: '角色', avatar: '', memories: [] as any[] }], characterGroups: [], activeCharacterId: 'tutor',
    userProfile: { name: '小明' }, apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'k', model: 'm' }, apiPresets: [],
    addToast: vi.fn(), closeApp: vi.fn(), updateCharacter: vi.fn(),
}));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn(async () => {}) }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: vi.fn(async (_: unknown, messages: unknown) => messages) } }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./pdfText', () => ({ isPdfFile: () => true, PDF_UNREADABLE_MESSAGE: '', extractPdfText: vi.fn(async () => ({ text: '教材正文', unreadable: false })) }));

import StudyApp from '../apps/StudyApp';
import { DB } from './db';
import { dismissGeneration } from './generationRuns';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
type Pending = { prompt: string; aborted: () => boolean; reply: (content: string) => Promise<void>; fail: () => Promise<void>; drop: () => void };
let host: HTMLDivElement, root: Root, pending: Pending[];
const tick = () => act(async () => { await settleTurns(40); });
// act 里的更新要等它退出才渲染，黑板的打字动画在那之后才开始，所以等两轮
const settle = async () => { await tick(); await tick(); };
const chapter = (id: string, content?: string) => ({ id, title: `章节${id}`, summary: '', difficulty: 'normal', isCompleted: false, content });
const course = (chapters: any[]) => ({ id: 'course-1', title: '教材甲', rawText: '正文', chapters, currentChapterIndex: 0, createdAt: 1, coverStyle: '', totalProgress: 0 }) as any;

beforeEach(() => {
    pending = [];
    os.addToast.mockClear(); os.updateCharacter.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => new Promise((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        pending.push({
        prompt: init.body, aborted: () => !!init.signal?.aborted, drop: () => reject(new Error('测试结束')),
        reply: async content => { resolve(Response.json({ choices: [{ message: { content } }] })); await settle(); },
        fail: async () => { resolve(new Response('{}', { status: 504 })); await settle(); },
        });
    })));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
    // 生成状态留在模块里，收掉没答完的请求再清
    pending.forEach(item => item.drop()); await settle();
    for (const key of ['curriculum', 'review:quiz-1', 'followup:quiz-1', ...['a', 'b', 'c'].flatMap(id => ['teach', 'ask', 'quiz'].map(kind => `${kind}:course-1/${id}`))]) dismissGeneration(`study:${key}`);
    await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    for (const c of await DB.getAllCourses()) await DB.deleteCourse(c.id);
    for (const q of await DB.getAllQuizzes()) await DB.deleteQuiz(q.id);
});

const open = async () => { await act(async () => root.render(createElement(StudyApp))); await settle(); };
const click = async (node: Element | null | undefined) => { expect(node).toBeTruthy(); await act(async () => (node as HTMLElement).click()); await settle(); };
const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.trim().includes(text));
const byText = (text: string) => [...document.querySelectorAll('div,span')].reverse().find(item => item.textContent?.trim() === text);
const type = async (node: Element | null, value: string) => {
    expect(node).toBeTruthy();
    const proto = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(node, value); node!.dispatchEvent(new Event('input', { bubbles: true })); });
};
const openChapter = async (id: string) => { await click(document.querySelector('.max-w-\\[150px\\]')?.parentElement); await click(button(`章节${id}`)); };
/** 发起后半秒内的停止不算，测试里把时间往后拨 */
const stop = async () => { vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000); await click(button('停止')); vi.mocked(Date.now).mockRestore(); };
const reopen = async () => { await act(async () => root.unmount()); root = createRoot(host); await open(); };
const load = async () => (await DB.getAllCourses())[0];

it('两章先后生成，后回来的不盖掉先回来的，也不把黑板拉回旧章节', async () => {
    await DB.saveCourse(course([chapter('a'), chapter('b')]));
    await open(); await click(byText('教材甲'));
    await openChapter('b');
    expect(pending).toHaveLength(2);
    await pending[1].reply('乙章讲义');
    await pending[0].reply('甲章讲义');
    const saved = await load();
    expect(saved.chapters.map(c => c.content)).toEqual(['甲章讲义', '乙章讲义']);
    expect(saved.currentChapterIndex).toBe(1);
    expect(host.textContent).toContain('乙章讲义');
    expect(host.textContent).not.toContain('甲章讲义');
});

it('生成期间回到同一章不重复请求', async () => {
    await DB.saveCourse(course([chapter('a'), chapter('b', '已有讲义')]));
    await open(); await click(byText('教材甲'));
    await openChapter('b'); await openChapter('a');
    expect(pending).toHaveLength(1);
    await pending[0].reply('甲章讲义');
    expect(host.textContent).toContain('甲章讲义');
});

it('生成期间删除的课程不会被写回', async () => {
    await DB.saveCourse(course([chapter('a')]));
    await open(); await click(byText('教材甲'));
    await DB.deleteCourse('course-1');
    await pending[0].reply('讲义');
    expect(await DB.getAllCourses()).toEqual([]);
});

it('重新生成失败时黑板仍是旧讲义，原处显示原因，可直接重试', async () => {
    await DB.saveCourse(course([chapter('a', '旧讲义')]));
    await open(); await click(byText('教材甲'));
    await click(host.querySelectorAll('.pb-safe button')[0]);
    await click(button('重新生成'));
    expect(pending).toHaveLength(1);
    await pending[0].fail();
    expect(host.textContent).toContain('旧讲义');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('请求失败');
    expect(os.addToast).not.toHaveBeenCalled();
    await click(button('重试'));
    await pending[1].reply('新讲义');
    expect(host.textContent).toContain('新讲义');
    expect((await load()).chapters[0].content).toBe('新讲义');
});

it('停止讲义后请求中断、不写入，也不算失败', async () => {
    await DB.saveCourse(course([chapter('a')]));
    await open(); await click(byText('教材甲'));
    await stop();
    expect(pending[0].aborted()).toBe(true);
    expect(host.querySelector('[role=alert]')).toBeNull();
    await click(button('生成讲义'));
    expect(pending).toHaveLength(2);
    expect((await load()).chapters[0].content).toBeUndefined();
});

it('离开应用再回来，仍在生成的能看到并等到结果，不重复请求', async () => {
    await DB.saveCourse(course([chapter('a')]));
    await open(); await click(byText('教材甲'));
    await reopen(); await click(byText('教材甲'));
    expect(pending).toHaveLength(1);
    expect(button('停止')).toBeTruthy();
    await pending[0].reply('甲章讲义');
    expect(host.textContent).toContain('甲章讲义');
});

it('结课日记接在角色最新的记忆后面', async () => {
    await DB.saveCourse(course([chapter('a', '讲义一'), chapter('b', '讲义二')]));
    await open(); await click(byText('教材甲'));
    await click(button('下一章'));
    await pending[0].reply('今天讲了课');
    const update = os.updateCharacter.mock.calls[0][1];
    expect(typeof update).toBe('function');
    const existing = { id: 'mem-other' };
    expect(update({ memories: [existing] }).memories).toEqual([existing, expect.objectContaining({ summary: '[教学] 今天讲了课' })]);
});

const questionInput = () => host.querySelector('input[placeholder="输入你的问题..."]') as HTMLInputElement;
const ask = async (question: string) => { await click(host.querySelectorAll('.pb-safe button')[1]); await type(questionInput(), question); await click(button('发送')); };

it('提问失败后问题还在输入框里，黑板回到讲义，重试用原问题', async () => {
    await DB.saveCourse(course([chapter('a', '讲义一')]));
    await open(); await click(byText('教材甲'));
    await ask('什么是极限？');
    await pending[0].fail();
    expect(questionInput().value).toBe('什么是极限？');
    expect(host.textContent).toContain('讲义一');
    await click(button('重试'));
    expect(pending[1].prompt).toContain('什么是极限？');
    await pending[1].reply('极限就是趋近');
    expect(host.textContent).toContain('极限就是趋近');
});

it('提问后离开，回答在回来打开本章时显示；停止则问题还在', async () => {
    await DB.saveCourse(course([chapter('a', '讲义一')]));
    await open(); await click(byText('教材甲'));
    await ask('什么是极限？');
    await act(async () => root.unmount());
    await pending[0].reply('极限就是趋近');
    root = createRoot(host); await open(); await click(byText('教材甲'));
    expect(host.textContent).toContain('极限就是趋近');
    await ask('什么是导数？');
    await stop();
    expect(pending[1].aborted()).toBe(true);
    expect(questionInput().value).toBe('什么是导数？');
});

const quiz = (extra: any = {}) => ({
    id: 'quiz-1', courseId: 'course-1', chapterId: 'a', chapterTitle: '章节a', courseTitle: '教材甲', score: 0, totalQuestions: 1, aiReview: '', status: 'in_progress', createdAt: 1,
    questions: [{ id: 'q1', type: 'fill_blank', stem: '题干', answer: '答案', explanation: '', isCorrect: false }], ...extra,
}) as any;
const openQuiz = async () => { await click(host.querySelector('button[title="练习册"]')); await click(byText('章节a')?.closest('.cursor-pointer, button') || byText('章节a')); };

it('评语失败时分数已保住，结果页可重新生成评语，不重算分数、不重复发成绩卡', async () => {
    const send = vi.spyOn(DB, 'saveMessage').mockResolvedValue(1 as any);
    await DB.saveQuiz(quiz());
    await open(); await openQuiz();
    await type(host.querySelector('input[placeholder="输入你的答案..."]'), '答案');
    await click(button('交卷'));
    expect((await DB.getAllQuizzes())[0]).toMatchObject({ status: 'graded', score: 1, aiReview: '' });
    await pending[0].fail();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('请求失败');
    await click(button('重试'));
    await pending[1].reply('写得不错');
    expect((await DB.getAllQuizzes())[0]).toMatchObject({ score: 1, aiReview: '写得不错' });
    expect(host.textContent).toContain('写得不错');
    expect(send).toHaveBeenCalledOnce();
});

it('旧版把报错存成评语的试卷，也能重新生成评语', async () => {
    await DB.saveQuiz(quiz({ status: 'graded', aiReview: '批改出错: API Error: 500' }));
    await open(); await openQuiz();
    expect(host.textContent).not.toContain('批改出错');
    await click(button('重新生成评语'));
    expect(pending).toHaveLength(1);
});

it('错题追问失败时问题还在；成功时不覆盖期间新增的记录', async () => {
    await DB.saveQuiz(quiz({ status: 'graded' }));
    await open(); await openQuiz();
    await click(button('追问'));
    const input = () => host.querySelector('input[placeholder="哪里不明白？"]') as HTMLInputElement;
    await type(input(), '为什么？'); await click(button('发送'));
    await pending[0].fail();
    expect(input().value).toBe('为什么？');
    await click(button('发送'));
    const other = { question: '另一问', answer: '另一答', timestamp: 1 };
    await DB.saveQuiz(quiz({ status: 'graded', questions: [{ ...quiz().questions[0], notes: [other] }] }));
    await pending[1].reply('因为如此');
    expect((await DB.getAllQuizzes())[0].questions[0].notes).toEqual([other, expect.objectContaining({ question: '为什么？', answer: '因为如此' })]);
    expect(input().value).toBe('');
});

it('大纲生成失败后离开再回来，原因、教材和偏好都在，可直接重试', async () => {
    await open();
    const file = host.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(file, 'files', { value: [new File(['x'], '教材.pdf')], configurable: true });
    await act(async () => { file.dispatchEvent(new Event('change', { bubbles: true })); }); await settle();
    const preference = () => document.querySelector('textarea[placeholder^="例如：请用中文讲解"]') as HTMLTextAreaElement;
    await type(preference(), '多举例子');
    await click(button('开始生成'));
    await pending[0].fail();
    await reopen();
    expect(host.querySelector('[role=alert]')).toBeTruthy();
    await click(button('继续导入'));
    expect(preference().value).toBe('多举例子');
    await click(button('重试'));
    expect(pending[1].prompt).toContain('多举例子');
    await pending[1].reply(JSON.stringify({ chapters: [{ title: '第一章', summary: '' }] }));
    expect(host.textContent).not.toContain('继续导入');
    expect(await DB.getAllCourses()).toHaveLength(1);
});

it('出题期间返回，上一份试卷存好的作答不会被清空', async () => {
    await DB.saveCourse(course([chapter('c', '讲义一')]));
    await open(); await click(byText('教材甲'));
    const setup = async () => { await click(host.querySelectorAll('.pb-safe button')[2]); await click(button('开始出题')); };
    await setup();
    await pending[0].reply(JSON.stringify({ questions: [{ type: 'fill_blank', stem: '题干', answer: '答案', explanation: '' }] }));
    await type(host.querySelector('input[placeholder="输入你的答案..."]'), '我的作答');
    const back = () => host.querySelector('button[aria-label]') as HTMLElement;
    await click(back());
    await setup();
    await click(back());
    expect((await DB.getAllQuizzes())[0].questions[0].userAnswer).toBe('我的作答');
});
