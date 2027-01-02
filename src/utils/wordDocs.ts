import JSZip from 'jszip';
import { BulletinRecord } from '../types';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Đọc nội dung văn bản tiếng Việt từ file Word (.docx), .doc hoặc .txt
 */
export async function extractTextFromDocumentFile(file: File): Promise<string> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.docx')) {
    try {
      const arrayBuf = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(arrayBuf);
      const docXmlFile = zip.file('word/document.xml');
      if (!docXmlFile) {
        throw new Error('Không tìm thấy nội dung word/document.xml trong tệp .docx');
      }
      const xmlText = await docXmlFile.async('string');
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
      const paragraphs = Array.from(xmlDoc.getElementsByTagNameNS('*', 'p'));
      const fallbackParagraphs =
        paragraphs.length > 0 ? paragraphs : Array.from(xmlDoc.getElementsByTagName('w:p'));

      const lines: string[] = [];
      for (const p of fallbackParagraphs) {
        const parts: string[] = [];
        const walk = (node: Node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            const el = node as Element;
            const local = el.localName || el.nodeName.replace(/^.*:/, '');
            if (local === 't') {
              parts.push(el.textContent || '');
              return;
            }
            if (local === 'tab') {
              parts.push(' ');
              return;
            }
            if (local === 'br' || local === 'cr') {
              parts.push('\n');
              return;
            }
          }
          for (let i = 0; i < node.childNodes.length; i++) {
            walk(node.childNodes[i]);
          }
        };
        walk(p);
        const line = parts
          .join('')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n[ \t]+/g, '\n')
          .trim();
        if (line) {
          lines.push(line);
        }
      }
      if (lines.length > 0) {
        return lines.join('\n\n');
      }
    } catch {
      // Fallback sang đọc text thô nếu file không phải zip chuẩn
    }
  }

  const rawText = await file.text();
  // Nếu file .doc dạng HTML-Word
  if (rawText.includes('<html') || rawText.includes('<body')) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawText, 'text/html');
    const clean = (doc.body?.innerText || doc.body?.textContent || '').trim();
    if (clean) return clean;
  }
  return rawText.replace(/\u0000/g, '').trim();
}

/**
 * Xuất bản tin ra file Microsoft Word (.doc) chuẩn định dạng văn bản tiếng Việt
 */
export function exportBulletinToWordDoc(b: BulletinRecord): void {
  const paragraphs = [b.intro, b.body, b.outro]
    .filter(Boolean)
    .flatMap((block) => block.split(/\n+/))
    .map((p) => p.trim())
    .filter(Boolean);

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(b.title)}</title>
  <style>
    @page { size: A4; margin: 2cm 2cm 2cm 2.5cm; }
    body { font-family: "Times New Roman", serif; font-size: 13pt; line-height: 1.55; color: #111; }
    .meta { font-size: 11pt; color: #444; margin-bottom: 14pt; border-bottom: 1px solid #999; padding-bottom: 6pt; }
    h1 { font-size: 16pt; font-weight: bold; text-align: center; text-transform: uppercase; margin: 10pt 0 14pt; color: #7C0D12; }
    p { text-align: justify; text-indent: 24pt; margin: 0 0 8pt 0; }
  </style>
</head>
<body>
  <div class="meta">
    <strong>BẢN TIN TRUYỀN THANH NỘI BỘ</strong><br/>
    Chuyên mục: ${escapeHtml(b.category)} &nbsp;|&nbsp; Ngày lưu: ${escapeHtml(b.createdAt)}
  </div>
  <h1>${escapeHtml(b.title)}</h1>
  ${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n  ')}
</body>
</html>`;

  const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName =
    b.title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '_') || 'ban_tin_truyen_thanh';
  a.href = url;
  a.download = `${safeName}.doc`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}
