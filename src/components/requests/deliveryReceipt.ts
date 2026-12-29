import { jsPDF } from 'jspdf'; // incluido en la página: así nunca falta al hacer el comprobante
import { showPdf } from '@/lib/pdfPreview';
import fesaLogo from '@/assets/fesa-logo.png';

export interface ReceiptLine {
  name: string;
  quantity: number;
  unit: string;
  isTool: boolean;
  /** Cambio por desgaste: no se devuelve. */
  isExchange?: boolean;
  oldReceived?: boolean;
  /** Refrigerante: pesos de la bombona. */
  weightOut?: number | null;
  weightIn?: number | null;
  usedKg?: number | null;
  /** Solo herramientas: fecha límite de devolución (ISO). */
  returnBy?: string | null;
}

export interface ReceiptData {
  requestId: string;
  folio?: number | null;
  deliveredAt: string; // ISO
  receiverName: string;
  delivererName: string;
  neededBy?: string | null; // YYYY-MM-DD
  notes?: string | null;
  taskNumber?: string | null;
  lines: ReceiptLine[];
  receiverSignature?: string | null; // data URL PNG
  delivererSignature?: string | null; // data URL PNG
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('es-CL', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
const kg = (n: number) => Number(n).toLocaleString('es-CL', { maximumFractionDigits: 3 });
const fmtDay = (ymd: string) => fmtDate(`${ymd}T12:00:00`);

async function loadImage(src: string): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext('2d')?.drawImage(img, 0, 0);
    return { data: c.toDataURL('image/png'), w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    return null;
  }
}

/** Genera el comprobante de entrega y lo muestra en pantalla (tamaño carta). */
export async function showDeliveryReceipt(d: ReceiptData) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 18;
  const tag = d.folio != null ? String(d.folio) : d.requestId.slice(0, 8).toUpperCase();
  let y = M;

  // Encabezado
  const logo = await loadImage(fesaLogo);
  if (logo) {
    const h = 14;
    doc.addImage(logo.data, 'PNG', M, y, (logo.w / logo.h) * h, h);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Comprobante de entrega', W - M, y + 6, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(`Solicitud N° ${tag}`, W - M, y + 12, { align: 'right' });
  doc.setTextColor(0);
  y += 22;
  doc.setDrawColor(200);
  doc.line(M, y, W - M, y);
  y += 8;

  // Datos de la entrega
  const field = (label: string, value: string, x: number, yy: number) => {
    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(label, x, yy);
    doc.setFontSize(11);
    doc.setTextColor(0);
    doc.text(value, x, yy + 5.5);
  };
  const col2 = W / 2 + 4;
  field('Entregado a', d.receiverName, M, y);
  field('Entregado por (bodega)', d.delivererName, col2, y);
  y += 14;
  field('Fecha y hora de entrega', fmtDateTime(d.deliveredAt), M, y);
  const cylinder = d.lines.some(l => l.weightOut != null && l.usedKg == null);
  const tools = d.lines.filter(l => l.isTool && l.returnBy);
  const lastReturn = tools.length
    ? tools.map(l => l.returnBy as string).sort().slice(-1)[0]
    : null;
  field(
    'Devolver a bodega',
    [lastReturn && `Herramientas (${fmtDate(lastReturn)})`, cylinder && (lastReturn ? 'bombona' : 'Bombona de refrigerante')].filter(Boolean).join(' y ') || 'Nada por devolver',
    col2,
    y
  );
  y += 16;

  // Tabla
  const cols = [
    { title: 'Material / herramienta', x: M + 2 },
    { title: 'Cantidad', x: M + 90 },
    { title: 'Tipo', x: M + 114 },
    { title: 'Devolver antes de', x: M + 140 },
  ];
  doc.setFillColor(241, 245, 249);
  doc.rect(M, y, W - 2 * M, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  cols.forEach(c => doc.text(c.title, c.x, y + 5.5));
  doc.setFont('helvetica', 'normal');
  y += 8;

  doc.setFontSize(10);
  for (const l of d.lines) {
    const nameLines = doc.splitTextToSize(l.name, 84) as string[];
    const rowH = Math.max(8, nameLines.length * 5 + 3);
    if (y + rowH > H - 80) {
      doc.addPage();
      y = M;
    }
    doc.text(nameLines, cols[0].x, y + 5.5);
    doc.text(`${kg(l.quantity)} ${l.unit}`, cols[1].x, y + 5.5);
    doc.text(l.weightOut != null ? 'Se pesa' : l.isExchange ? 'Cambio' : l.isTool ? 'Préstamo' : 'Consumo', cols[2].x, y + 5.5);
    doc.text(l.isTool && l.returnBy ? fmtDate(l.returnBy) : '-', cols[3].x, y + 5.5);
    y += rowH;
    doc.setDrawColor(226);
    doc.line(M, y, W - M, y);
  }
  y += 8;

  // Condiciones
  doc.setFontSize(9.5);
  doc.setTextColor(60);
  const terms: string[] = [];
  if (tools.length) {
    terms.push(
      'Las herramientas marcadas como préstamo deben devolverse a bodega en buen estado, a más tardar en la fecha indicada.'
    );
  }
  for (const l of d.lines.filter(x => x.weightOut != null)) {
    terms.push(`${l.name}: la bombona salió pesando ${kg(l.weightOut as number)} kg` + (l.usedKg != null
      ? `${l.weightIn != null ? `, volvió con ${kg(l.weightIn)} kg` : ', no volvió'} y se usaron ${kg(l.usedKg)} kg.`
      : ' y debe volver a bodega para pesarla.'));
  }
  const swaps = d.lines.filter(l => l.isExchange);
  if (swaps.length) {
    terms.push('Las herramientas marcadas como cambio reemplazan a una gastada y quedan a cargo de quien recibe.');
    const got = swaps.filter(l => l.oldReceived).map(l => l.name);
    const missing = swaps.filter(l => !l.oldReceived).map(l => l.name);
    if (got.length) terms.push(`Entregó la gastada: ${got.join(', ')}.`);
    if (missing.length) terms.push(`No entregó la gastada: ${missing.join(', ')}.`);
  }
  terms.push('Quien firma como receptor declara haber recibido conforme lo detallado en este comprobante.');
  if (d.taskNumber) terms.push(`N° de tarea 2Workers: ${d.taskNumber}.`);
  if (d.neededBy) terms.push(`Fecha solicitada de uso: ${fmtDay(d.neededBy)}.`);
  if (d.notes) terms.push(`Notas: ${d.notes}`);
  const termLines = doc.splitTextToSize(terms.join(' '), W - 2 * M) as string[];
  doc.text(termLines, M, y);
  doc.setTextColor(0);
  y += termLines.length * 4.6 + 10;

  // Firmas
  if (y > H - 62) {
    doc.addPage();
    y = M + 10;
  }
  const boxW = (W - 2 * M - 16) / 2;
  const sig = (img: string | null | undefined, name: string, role: string, x: number) => {
    if (img) {
      // Mantener la proporción de la firma dentro del recuadro
      const props = doc.getImageProperties(img);
      const maxW = boxW - 12;
      const maxH = 28;
      const scale = Math.min(maxW / props.width, maxH / props.height);
      const w = props.width * scale;
      const h = props.height * scale;
      doc.addImage(img, 'PNG', x + (boxW - w) / 2, y + (maxH - h), w, h);
    }
    doc.setDrawColor(60);
    doc.line(x, y + 31, x + boxW, y + 31);
    doc.setFontSize(10);
    doc.text(name, x + boxW / 2, y + 37, { align: 'center' });
    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(role, x + boxW / 2, y + 42, { align: 'center' });
    doc.setTextColor(0);
  };
  sig(d.receiverSignature, d.receiverName, 'Firma de quien recibe', M);
  sig(d.delivererSignature, d.delivererName, 'Firma de quien entrega (bodega)', M + boxW + 16);

  // Pie
  doc.setFontSize(8);
  doc.setTextColor(140);
  doc.text(
    `FESA Ltda. - Sistema de Gestión de Inventario - Generado el ${fmtDateTime(new Date().toISOString())}`,
    W / 2,
    H - 10,
    { align: 'center' }
  );

  showPdf(doc, `Comprobante-entrega-${tag}.pdf`, `Comprobante de entrega N° ${tag}`);
}
