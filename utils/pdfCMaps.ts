// pdf.js 的字符映射表（CMap）。单独成模块并动态导入，只有遇到需要它的 PDF 才加载；
// 经 ?url 进入 assets/build/，文件名带内容 hash，小文件由 Vite 内联。
const CMAP_DIR = '/node_modules/pdfjs-dist/cmaps/';
const cMapUrls = import.meta.glob<string>('/node_modules/pdfjs-dist/cmaps/*.bcmap', {
    query: '?url',
    import: 'default',
    eager: true,
});

export const loadPdfCMap = async (name: string): Promise<Uint8Array> => {
    const url = cMapUrls[`${CMAP_DIR}${name}.bcmap`];
    if (!url) throw new Error(`安装包内没有字符映射表 ${name}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`字符映射表 ${name} 加载失败：HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
};
