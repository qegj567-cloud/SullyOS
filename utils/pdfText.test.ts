import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { assembleImagePdf, extractSourceFile } from '../features/collaboration/files';
import { readHelpFile } from './sullyHelpAttachments';
import {
    extractPdfDocumentText,
    extractPdfText,
    isPdfFile,
    PDF_UNREADABLE_MESSAGE,
    pdfItemsToText,
    type PdfDocumentLike,
} from './pdfText';

describe('PDF 文本提取', () => {
    it('同时识别 MIME 和扩展名', () => {
        expect(isPdfFile({ name: 'novel.bin', type: 'application/pdf' })).toBe(true);
        expect(isPdfFile({ name: 'novel.PDF', type: '' })).toBe(true);
        expect(isPdfFile({ name: 'novel.txt', type: 'text/plain' })).toBe(false);
    });

    it('合并中文 PDF 的视觉折行，不在半句话中留下换行或空格', () => {
        expect(pdfItemsToText([
            { str: '她抬头看向窗外，夜色正' },
            { str: '', hasEOL: true },
            { str: '一点点漫进房间。', hasEOL: true },
        ])).toBe('她抬头看向窗外，夜色正一点点漫进房间。');
    });

    it('合并英文软换行并去掉行末断词连字符', () => {
        expect(pdfItemsToText([
            { str: 'The sentence was inter-', hasEOL: true },
            { str: 'rupted by a visual line break.', hasEOL: true },
        ])).toBe('The sentence was interrupted by a visual line break.');
    });

    it('保留显式空行和明显的版面段间距', () => {
        expect(pdfItemsToText([
            { str: '第一段。' },
            { str: '', hasEOL: true },
            { str: '', hasEOL: true },
            { str: '第二段。', hasEOL: true },
        ])).toBe('第一段。\n\n第二段。');

        expect(pdfItemsToText([
            { str: '同一段的第一行', hasEOL: true, transform: [12, 0, 0, 12, 40, 700], height: 12 },
            { str: '继续这一段。', hasEOL: true, transform: [12, 0, 0, 12, 40, 686], height: 12 },
            { str: '新的自然段。', hasEOL: true, transform: [12, 0, 0, 12, 40, 650], height: 12 },
        ])).toBe('同一段的第一行继续这一段。\n\n新的自然段。');
    });

    it('页眉或页码更靠左时，仍以正文常用左边界判断软折行', () => {
        expect(pdfItemsToText([
            { str: '夏以星×你 sweet talk', hasEOL: true, transform: [10, 0, 0, 10, 8, 790], height: 10 },
            { str: '但今天你心里想着事情，懒得同他计较，只是抬', hasEOL: true, transform: [12, 0, 0, 12, 42, 720], height: 12 },
            { str: '手拍了拍肩膀上的魅魔大狗狗，', hasEOL: true, transform: [12, 0, 0, 12, 42.2, 706], height: 12 },
            { str: '示意他安分点。', hasEOL: true, transform: [12, 0, 0, 12, 42, 692], height: 12 },
        ])).toBe('夏以星×你 sweet talk\n\n但今天你心里想着事情，懒得同他计较，只是抬手拍了拍肩膀上的魅魔大狗狗，示意他安分点。');
    });

    it('正文左边界不受杂项干扰时，仍保留真正的首行缩进', () => {
        expect(pdfItemsToText([
            { str: '上一段的第一行', hasEOL: true, transform: [12, 0, 0, 12, 42, 720], height: 12 },
            { str: '上一段的续行。', hasEOL: true, transform: [12, 0, 0, 12, 42, 706], height: 12 },
            { str: '新段落缩进开头，', hasEOL: true, transform: [12, 0, 0, 12, 66, 680], height: 12 },
            { str: '然后回到正文左边界。', hasEOL: true, transform: [12, 0, 0, 12, 42, 666], height: 12 },
        ])).toBe('上一段的第一行上一段的续行。\n\n新段落缩进开头，然后回到正文左边界。');
    });

    it('逐页提取全文、报告进度并释放页面资源', async () => {
        const cleanup = vi.fn();
        const progress = vi.fn();
        const pdf: PdfDocumentLike = {
            numPages: 2,
            getPage: vi.fn(async pageNumber => ({
                getTextContent: async () => ({ items: [{ str: `第 ${pageNumber} 页`, hasEOL: true }] }),
                cleanup,
            })),
        };

        const result = await extractPdfDocumentText(pdf, { onProgress: progress });

        expect(result).toEqual({ text: '第 1 页\n\n第 2 页', pageCount: 2, extractedPages: 2, unreadable: false });
        expect(progress).toHaveBeenNthCalledWith(1, { page: 1, totalPages: 2 });
        expect(progress).toHaveBeenNthCalledWith(2, { page: 2, totalPages: 2 });
        expect(cleanup).toHaveBeenCalledTimes(2);
    });

    it('为学习 App 保留可配置的页数上限', async () => {
        const getPage = vi.fn(async (pageNumber: number) => ({
            getTextContent: async () => ({ items: [{ str: `P${pageNumber}` }] }),
        }));
        const result = await extractPdfDocumentText({ numPages: 80, getPage }, { maxPages: 50 });

        expect(result.extractedPages).toBe(50);
        expect(result.pageCount).toBe(80);
        expect(getPage).toHaveBeenCalledTimes(50);
        expect(getPage).toHaveBeenLastCalledWith(50);
    });
});

const repoFile = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url));

/** pdf.js 在 Node 里用同线程的 worker；映射表的 ?url 指向仓库里的文件。 */
const useRealPdfJs = () => {
    beforeAll(async () => {
        vi.stubGlobal('pdfjsWorker', await import('pdfjs-dist/build/pdf.worker.js' as string));
    });
    afterEach(() => vi.restoreAllMocks());
};
const serveCMaps = () => vi.spyOn(globalThis, 'fetch').mockImplementation(async url => new Response(repoFile(`node_modules/pdfjs-dist/cmaps/${String(url).split('/').pop()}`)));

describe('只写字形编号、不带文字对照的中文 PDF', () => {
    useRealPdfJs();
    // 第 1 页按 macOS 系统导出的写法（Identity-H + Adobe-GB1），第 2 页用预定义的 UniGB-UCS2-H。
    const sample = () => new Uint8Array(repoFile('test/fixtures/pdf-cjk-predefined-cmap.pdf')).buffer;

    it('用随包的字符映射表读出中文，不请求外部地址', async () => {
        const fetchSpy = serveCMaps();
        const result = await extractPdfText(sample());

        expect(result.text).toBe('春天的湖面很平静，风吹过柳树。\n\n小船慢慢靠岸，远处有人唱歌。\n\n她把书放回架子，窗外下起了小雨。');
        expect(result.unreadable).toBe(false);
        const urls = fetchSpy.mock.calls.map(([url]) => String(url));
        expect(urls.some(url => url.endsWith('/Adobe-GB1-UCS2.bcmap'))).toBe(true);
        expect(urls.every(url => /^\/(?!\/)/.test(url))).toBe(true);
    }, 30_000); // 首次要转换全部映射表模块

    it('映射表加载失败时报错并带上原因，不返回残缺的正文', async () => {
        const cause = new TypeError('Failed to fetch');
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(cause);
        await expect(extractPdfText(sample())).rejects.toMatchObject({ message: 'PDF 字体数据加载失败，请检查网络后重试', cause });
    });
});

describe('读不出文字的 PDF', () => {
    useRealPdfJs();
    const pages = (texts: string[]): PdfDocumentLike => ({
        numPages: texts.length,
        getPage: async pageNumber => ({ getTextContent: async () => ({ items: [{ str: texts[pageNumber - 1] }] }) }),
    });
    const unreadable = async (texts: string[]) => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        return (await extractPdfDocumentText(pages(texts))).unreadable;
    };
    const paragraph = '这一页有完整的一段正文，字数和普通的书页差不多。'.repeat(5);

    it('没有文字、只剩页码、大多数页面空白、只有无法显示的字符时标记为读不出', async () => {
        expect(await unreadable([''])).toBe(true);
        expect(await unreadable(['1', '2', '3', '4'])).toBe(true);
        expect(await unreadable([paragraph, '', '', '', ''])).toBe(true);
        expect(await unreadable(['\uE001\uE002\u0003'.repeat(40)])).toBe(true);
    });

    it('短文档、简短的幻灯片和带插图页的书照常读取', async () => {
        expect(await unreadable(['请假条'])).toBe(false);
        expect(await unreadable(['产品介绍', paragraph, '谢谢'])).toBe(false);
        expect(await unreadable([paragraph, '', ''])).toBe(false);
        expect(await unreadable([paragraph, '', '', paragraph, '', ''])).toBe(false);
    });

    it('协同上传和使用帮助遇到只有图片的 PDF 时给出提示，不往下传', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const scan = new File([assembleImagePdf([{ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 1, height: 1 }])], '扫描件.pdf', { type: 'application/pdf' });

        await expect(extractSourceFile(scan)).rejects.toThrow(PDF_UNREADABLE_MESSAGE);
        await expect(readHelpFile(scan)).rejects.toThrow('无法读取此 PDF 前 8 页的文字');
    });

    it('自习室提示后停下，不打开课程设置', () => {
        const study = repoFile('apps/StudyApp.tsx').toString('utf8');
        expect(study).toMatch(/if \(unreadable\) \{\s*addToast\(PDF_UNREADABLE_MESSAGE, 'error'\);\s*setIsProcessing\(false\);\s*return;/);
    });
});
