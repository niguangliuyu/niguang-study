import { t } from './i18n';
import type { ExportProgress, PreparedReply } from './share-image';
import { paint } from './share-image';

export async function makeReplyPdf(ready: PreparedReply, progress: ExportProgress, signal?: AbortSignal): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({ title: ready.title, creator: 'CodexView', subject: t("完整阅读内容") });
  const printableWidth = 190, printableHeight = 277;
  const parts = ready.slices(Math.floor(ready.width * printableHeight / printableWidth), true);
  await ready.render(parts, progress, async (bytes, part, index) => {
    signal?.throwIfAborted(); if (index) pdf.addPage();
    const rgb = ready.background.match(/[\d.]+/g)?.slice(0,3).map(Number) || [255,255,255];
    pdf.setFillColor(rgb[0],rgb[1],rgb[2]); pdf.rect(0,0,210,297,'F');
    pdf.addImage(bytes, 'PNG', 10, 10, printableWidth, part.height / ready.width * printableWidth, `page-${index}`, 'FAST');
    const fg = ready.textColor.match(/[\d.]+/g)?.slice(0,3).map(Number) || [30,30,30];
    pdf.setTextColor(fg[0],fg[1],fg[2]); pdf.setFontSize(9); pdf.text(`${index + 1} / ${parts.length}`,105,292,{ align:'center' });
    await paint();
  }, signal);
  progress(94, t("正在合成为一个完整 PDF 文件")); await paint(); signal?.throwIfAborted();
  return new Uint8Array(pdf.output('arraybuffer'));
}
