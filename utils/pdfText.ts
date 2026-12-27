import * as bundledPdfJs from 'pdfjs-dist';
import bundledPdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.js?url';

type PdfTextItemLike = {
    str?: unknown;
    hasEOL?: boolean;
    transform?: number[];
    height?: number;
};

type PdfTextLine = {
    text: string;
    x?: number;
    y?: number;
    height?: number;
    blank?: boolean;
};

type PdfPageLike = {
    getTextContent: () => Promise<{ items?: PdfTextItemLike[] }>;
    cleanup?: () => void;
};

export type PdfDocumentLike = {
    numPages: number;
    getPage: (pageNumber: number) => Promise<PdfPageLike>;
    destroy?: () => Promise<void> | void;
};

type CMapReaderFactoryLike = new () => {
    fetch: (request: { name: string }) => Promise<{ cMapData: Uint8Array; compressionType: number }>;
};

type PdfJsLike = {
    getDocument: (src: {
        data: ArrayBuffer;
        isEvalSupported?: boolean;
        CMapReaderFactory?: CMapReaderFactoryLike;
    }) => { promise: Promise<PdfDocumentLike> };
    GlobalWorkerOptions?: { workerSrc?: string };
};

export interface PdfExtractionProgress {
    page: number;
    totalPages: number;
}

export interface PdfTextResult {
    text: string;
    pageCount: number;
    extractedPages: number;
    /** 明显没读出文字（扫描件、字体不受支持）。调用方应提示用户并停下，不拿 text 往下走。 */
    unreadable: boolean;
}

export const PDF_UNREADABLE_MESSAGE = '无法读取此 PDF 的文字，可能是扫描件，或所用字体不受支持。扫描件请先进行 OCR 识别后再导入。';

export interface ExtractPdfTextOptions {
    maxPages?: number;
    onProgress?: (progress: PdfExtractionProgress) => void;
}

let pdfjsPromise: Promise<PdfJsLike> | null = null;

/**
 * PDF.js 与 worker 都随站点/APK 构建，不再从第三方 CDN 动态加载。
 * Android WebView 因而不会再被跨域 Worker、CDN 可达性或离线状态卡住。
 */
const loadPdfJs = async (): Promise<PdfJsLike> => {
    if (!pdfjsPromise) {
        pdfjsPromise = Promise.resolve().then(() => {
            const pdfjs = bundledPdfJs as unknown as PdfJsLike;
            if (!pdfjs?.getDocument) throw new Error('PDF.js 加载失败');
            if (pdfjs.GlobalWorkerOptions) pdfjs.GlobalWorkerOptions.workerSrc = bundledPdfWorkerSrc;
            return pdfjs;
        }).catch(error => {
            pdfjsPromise = null;
            throw error;
        });
    }
    return pdfjsPromise;
};

export const isPdfFile = (file: Pick<File, 'name' | 'type'>): boolean =>
    file.type.toLowerCase() === 'application/pdf' || /\.pdf$/i.test(file.name);

const CJK_CHAR = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
const NO_SPACE_BEFORE = /^[,.;:!?%。，、；：！？）》】』”’]/;
const NO_SPACE_AFTER = /[(（《【『“‘，。、；：！？）》】』”’…]$/;
const CHAPTER_HEADING = /^(?:第.{1,12}[章节回部卷篇]|chapter\b)/i;

const finiteNumber = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const itemMetrics = (item: PdfTextItemLike) => {
    const x = finiteNumber(item.transform?.[4]);
    const y = finiteNumber(item.transform?.[5]);
    const height = (finiteNumber(item.height) ?? Math.abs(finiteNumber(item.transform?.[3]) ?? 0)) || undefined;
    return { x, y, height };
};

const inlineSeparator = (left: string, right: string): string => {
    if (!left || !right || /\s$/.test(left) || /^\s/.test(right)) return '';
    if (NO_SPACE_BEFORE.test(right) || NO_SPACE_AFTER.test(left)) return '';
    if (CJK_CHAR.test(left.slice(-1)) && CJK_CHAR.test(right[0])) return '';
    return ' ';
};

const isNewVisualLine = (line: PdfTextLine, item: PdfTextItemLike): boolean => {
    const next = itemMetrics(item);
    if (line.y == null || next.y == null) return false;
    const height = Math.max(line.height || 0, next.height || 0, 1);
    return Math.abs(line.y - next.y) > height * 0.55;
};

const median = (values: number[]): number | undefined => {
    if (values.length === 0) return undefined;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
        ? (sorted[middle - 1] + sorted[middle]) / 2
        : sorted[middle];
};

/**
 * 估算正文的常用左边界，而不是直接取全页最小 x。
 *
 * PDF 的页眉、页码、章节装饰经常比正文更靠左。把它们的 x 当正文左边界后，
 * 每一行正文都会看起来像“缩进了两格”，继而被误判成新段落。正文续行的 x
 * 通常会在一个很窄的范围内反复出现，因此取最密集的 x 簇更可靠。
 */
const estimateBodyLeftEdge = (lines: PdfTextLine[]): number | undefined => {
    const positioned = lines.filter((line): line is PdfTextLine & { x: number } =>
        !!line.text && line.x != null && Number.isFinite(line.x));
    if (positioned.length === 0) return undefined;

    const typicalHeight = median(positioned
        .map(line => line.height)
        .filter((value): value is number => value != null && value > 0)) || 10;
    const tolerance = Math.max(1.5, typicalHeight * 0.35);
    const sorted = [...positioned].sort((a, b) => a.x - b.x);
    const clusters: Array<{ xs: number[]; chars: number }> = [];

    for (const line of sorted) {
        const last = clusters[clusters.length - 1];
        const center = last ? (median(last.xs) ?? line.x) : line.x;
        if (last && Math.abs(line.x - center) <= tolerance) {
            last.xs.push(line.x);
            last.chars += line.text.length;
        } else {
            clusters.push({ xs: [line.x], chars: line.text.length });
        }
    }

    clusters.sort((a, b) =>
        b.xs.length - a.xs.length
        || b.chars - a.chars
        || (median(a.xs) || 0) - (median(b.xs) || 0));
    return median(clusters[0].xs);
};

const shouldKeepParagraphBreak = (previous: PdfTextLine, current: PdfTextLine, leftEdge?: number): boolean => {
    if (previous.blank || current.blank) return true;
    if (CHAPTER_HEADING.test(previous.text.trim()) || CHAPTER_HEADING.test(current.text.trim())) return true;

    const lineHeight = Math.max(previous.height || 0, current.height || 0, 1);
    if (previous.y != null && current.y != null && Math.abs(previous.y - current.y) > lineHeight * 1.65) {
        return true;
    }
    if (leftEdge != null && current.x != null && current.x - leftEdge > lineHeight * 1.4) {
        return true;
    }
    return false;
};

const joinPdfLines = (lines: PdfTextLine[]): string => {
    const contentLines = lines.filter(line => line.text || line.blank);
    const leftEdge = estimateBodyLeftEdge(contentLines);
    let output = '';
    let previous: PdfTextLine | undefined;
    let pendingBlank = false;

    for (const line of contentLines) {
        if (line.blank || !line.text) {
            pendingBlank = !!previous;
            continue;
        }
        if (!previous) {
            output = line.text;
            previous = line;
            continue;
        }

        if (pendingBlank || shouldKeepParagraphBreak(previous, line, leftEdge)) {
            output += `\n\n${line.text}`;
        } else if (/[-‐‑]$/.test(output) && /^[a-z]/i.test(line.text)) {
            output = `${output.slice(0, -1)}${line.text}`;
        } else {
            output += `${inlineSeparator(output, line.text)}${line.text}`;
        }
        previous = line;
        pendingBlank = false;
    }

    return output.trim();
};

export const pdfItemsToText = (items: PdfTextItemLike[]): string => {
    const lines: PdfTextLine[] = [];
    let line: PdfTextLine = { text: '' };

    const flush = (blank = false) => {
        if (line.text.trim() || blank) lines.push({ ...line, text: line.text.trim(), blank });
        line = { text: '' };
    };

    for (const item of items) {
        const value = typeof item.str === 'string' ? item.str.replace(/\u0000/g, '') : '';
        if (value && line.text && isNewVisualLine(line, item)) flush();
        if (value) {
            const metrics = itemMetrics(item);
            line.x ??= metrics.x;
            line.y ??= metrics.y;
            line.height = Math.max(line.height || 0, metrics.height || 0) || undefined;
            line.text += `${inlineSeparator(line.text, value)}${value}`;
        }
        if (item.hasEOL) flush(!value && !line.text);
    }
    flush();
    return joinPdfLines(lines);
};

/**
 * 三页以下字少属于正常短文档，只有一个字都没有才算读不出。
 * 页数多起来后，平均每页不到 10 个字（只剩页码、水印），或三分之二以上的页面没有字，也算读不出；
 * 比例放宽到三分之二，是为了不误伤插图页多的书。
 */
const isUnreadable = (pages: string[]): boolean => {
    // 控制字符、私用区字符和替换符不算文字：字体缺映射表时，字形常落在这些码位。
    const counts = pages.map(text => text.replace(/[\s\p{Cc}\p{Co}\uFFFD]/gu, '').length);
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (total === 0) return true;
    const blankPages = counts.filter(count => count === 0).length;
    return pages.length >= 3 && (total < pages.length * 10 || blankPages > pages.length * 2 / 3);
};

export const extractPdfDocumentText = async (
    pdf: PdfDocumentLike,
    options: ExtractPdfTextOptions = {},
): Promise<PdfTextResult> => {
    const requestedPages = options.maxPages == null
        ? pdf.numPages
        : Math.max(0, Math.floor(options.maxPages));
    const extractedPages = Math.min(pdf.numPages, requestedPages);
    const pages: string[] = [];

    for (let pageNumber = 1; pageNumber <= extractedPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        try {
            const content = await page.getTextContent();
            pages.push(pdfItemsToText(content.items || []));
        } finally {
            page.cleanup?.();
        }
        options.onProgress?.({ page: pageNumber, totalPages: extractedPages });
    }

    const text = pages.filter(Boolean).join('\n\n').trim();
    const unreadable = isUnreadable(pages);
    if (unreadable) console.warn(`[PDF] 未读出文字：共 ${pdf.numPages} 页，读取 ${extractedPages} 页，得到 ${text.length} 个字符`);
    return { text, pageCount: pdf.numPages, extractedPages, unreadable };
};

export const extractPdfText = async (
    data: ArrayBuffer,
    options: ExtractPdfTextOptions = {},
): Promise<PdfTextResult> => {
    const pdfjs = await loadPdfJs();
    let cMapError: unknown;
    // 部分中日韩 PDF 只写字形编号，没有映射表就解不出文字；映射表随包分发，见 docs/ios-package.md。
    const pdf = await pdfjs.getDocument({
        data,
        isEvalSupported: false,
        CMapReaderFactory: class {
            async fetch({ name }: { name: string }) {
                try {
                    const { loadPdfCMap } = await import('./pdfCMaps');
                    return { cMapData: await loadPdfCMap(name), compressionType: bundledPdfJs.CMapCompressionType.BINARY };
                } catch (error) {
                    cMapError = error;
                    throw error;
                }
            }
        },
    }).promise;
    try {
        const result = await extractPdfDocumentText(pdf, options);
        // pdf.js 会吞掉映射表的加载失败，只是少掉那部分字；这里抛出来，避免拿残缺的正文往下走。
        if (cMapError) throw new Error('PDF 字体数据加载失败，请检查网络后重试', { cause: cMapError });
        return result;
    } finally {
        await pdf.destroy?.();
    }
};
