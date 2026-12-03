import JSZip from 'jszip';

export const extractDocxText = async (file: File): Promise<string> => {
  const zip = await JSZip.loadAsync(new Uint8Array(await file.arrayBuffer()));
  const documentXml = await zip.file('word/document.xml')?.async('string');
  if (!documentXml) throw new Error('没有在 Word 文件中找到正文');
  const xml = new DOMParser().parseFromString(documentXml, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('Word 文件正文无法解析');
  const paragraphs = Array.from(xml.getElementsByTagNameNS('*', 'p'));
  return paragraphs.map(paragraph => {
    const pieces: string[] = [];
    Array.from(paragraph.getElementsByTagName('*')).forEach(node => {
      const name = node.localName;
      if (name === 't') pieces.push(node.textContent || '');
      else if (name === 'tab') pieces.push('\t');
      else if (name === 'br' || name === 'cr') pieces.push('\n');
    });
    return pieces.join('');
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
};
