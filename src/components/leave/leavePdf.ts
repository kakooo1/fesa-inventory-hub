import { jsPDF } from 'jspdf'; // incluido en la página: así nunca falta al hacer el comprobante
import { showPdf } from '@/lib/pdfPreview';
import fesaLogo from '@/assets/fesa-logo.png';
import { DISCOUNT_LABELS, folioText, ymdToDate, type LeaveRequest, type LeaveDiscount } from './leaveUtils';

const BLUE: [number, number, number] = [31, 95, 168];

const fmt = (ymd?: string | null) =>
  ymd ? ymdToDate(ymd).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const fmtTs = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';

async function loadImage(src: string) {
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

/** PDF con el mismo formato que la hoja "Solicitud de permiso - ausencia laboral y/o vacaciones". */
export async function downloadLeavePdf(r: LeaveRequest) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const M = 18;
  const R = W - M;
  let y = 16;

  const blue = () => doc.setTextColor(...BLUE);
  const black = () => doc.setTextColor(20, 20, 20);
  const line = (x1: number, yy: number, x2: number) => {
    doc.setDrawColor(...BLUE);
    doc.setLineWidth(0.3);
    doc.line(x1, yy, x2, yy);
  };
  /** Etiqueta en azul + valor escrito sobre la línea */
  const field = (label: string, value: string, x: number, yy: number, xEnd = R) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    blue();
    doc.text(label, x, yy);
    const lx = x + doc.getTextWidth(label) + 2;
    line(lx, yy + 1, xEnd);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    black();
    if (value) doc.text(value, lx + 2, yy - 0.5, { maxWidth: xEnd - lx - 3 });
  };
  const checkbox = (checked: boolean, label: string, x: number, yy: number, note?: string) => {
    doc.setDrawColor(...BLUE);
    doc.setLineWidth(0.4);
    doc.rect(x, yy - 4, 5, 5);
    if (checked) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      black();
      doc.text('X', x + 1.1, yy - 0.2);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    blue();
    doc.text(label, x + 8, yy);
    if (note) {
      const lw = doc.getTextWidth(label);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.text(note, x + 10 + lw, yy);
    }
  };
  const sigImg = (img: string | null, x: number, w: number, yy: number) => {
    if (!img) return;
    const p = doc.getImageProperties(img);
    const s = Math.min(w / p.width, 20 / p.height);
    doc.addImage(img, 'PNG', x + (w - p.width * s) / 2, yy - p.height * s, p.width * s, p.height * s);
  };

  // Encabezado
  const logo = await loadImage(fesaLogo);
  if (logo) doc.addImage(logo.data, 'PNG', M, y, (logo.w / logo.h) * 12, 12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(22, 120, 60);
  doc.text(`N° ${folioText(r.folio)}`, R, y + 8, { align: 'right' });
  y += 22;

  doc.setFontSize(12.5);
  blue();
  const title = 'SOLICITUD DE PERMISO - AUSENCIA LABORAL Y/O VACACIONES';
  doc.text(title, W / 2, y, { align: 'center' });
  line(W / 2 - doc.getTextWidth(title) / 2, y + 1.5, W / 2 + doc.getTextWidth(title) / 2);
  y += 12;

  // Datos del trabajador
  field('FECHA SOLICITUD:', fmtTs(r.created_at), M, y);
  y += 9;
  field('NOMBRE:', r.requester_name, M, y);
  y += 9;
  field('RUT:', r.requester_rut || '', M, y);
  y += 13;

  // Solicitud de permisos
  const isPermit = r.kind === 'permiso';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  blue();
  doc.text('SOLICITUD PERMISOS', M, y);
  line(M, y + 1, M + doc.getTextWidth('SOLICITUD PERMISOS'));
  doc.setFontSize(9.5);
  doc.text(`NO APLICA  ${isPermit ? '' : 'X'}`, R, y, { align: 'right' });
  y += 9;
  field('FECHA PERMISO:', isPermit ? fmt(r.permit_date) : '', M, y);
  y += 9;
  field('MOTIVO:', isPermit ? r.reason || '' : '', M, y);
  y += 9;
  field('HORAS: DESDE', isPermit && r.hour_from ? r.hour_from.slice(0, 5) : isPermit ? 'Día completo' : '', M, y, M + 75);
  field('HASTA', isPermit && r.hour_to ? r.hour_to.slice(0, 5) : '', R - 55, y);
  y += 9;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  blue();
  doc.text('DESCUENTO:', M, y);
  y += 7;
  const d = (k: LeaveDiscount) => isPermit && r.discount === k;
  checkbox(d('remuneraciones'), DISCOUNT_LABELS.remuneraciones.toUpperCase() + '.', M + 2, y);
  y += 7;
  checkbox(d('horas_extras'), DISCOUNT_LABELS.horas_extras.toUpperCase() + '.', M + 2, y);
  y += 7;
  checkbox(d('vacaciones'), DISCOUNT_LABELS.vacaciones.toUpperCase(), M + 2, y, '(SOLO AQUELLOS CON ANTIGÜEDAD MIN. 1 AÑO)');
  y += 12;

  // Solicitud de vacaciones
  const isVac = r.kind === 'vacaciones';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  blue();
  doc.text('SOLICITUD VACACIONES', M, y);
  line(M, y + 1, M + doc.getTextWidth('SOLICITUD VACACIONES'));
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`NO APLICA  ${isVac ? '' : 'X'}`, R, y, { align: 'right' });
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.text('(SON DE MUTUO ACUERDO ENTRE PARTES Y DEBES TENER REQUISITO ANTIGÜEDAD)', M, y + 5);
  y += 13;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  blue();
  const p1 = 'Por medio del presente, solicito me sea autorizado';
  doc.text(p1, M, y);
  let x = M + doc.getTextWidth(p1) + 2;
  line(x, y + 1, x + 18);
  black();
  if (isVac) doc.text(String(Number(r.days)).replace('.', ','), x + 9, y - 0.5, { align: 'center' });
  blue();
  doc.text('día (s) a cuenta de mis vacaciones.', x + 20, y);
  y += 9;
  doc.text('Para ser gozadas del', M, y);
  x = M + doc.getTextWidth('Para ser gozadas del') + 2;
  line(x, y + 1, x + 45);
  black();
  if (isVac) doc.text(fmt(r.vacation_from), x + 2, y - 0.5);
  blue();
  doc.text('al', x + 47, y);
  line(x + 53, y + 1, x + 98);
  black();
  if (isVac) doc.text(fmt(r.vacation_to), x + 55, y - 0.5);
  y += 30;

  // Firmas trabajador / supervisor
  const sw = 70;
  sigImg(r.worker_signature, M, sw, y - 1);
  line(M, y, M + sw);
  line(R - sw, y, R);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  blue();
  doc.text('FIRMA TRABAJADOR', M + sw / 2, y + 5, { align: 'center' });
  doc.text('FIRMA SUPERVISOR', R - sw / 2, y + 5, { align: 'center' });
  y += 16;

  // Autoriza gerencia general
  doc.setFontSize(10.5);
  doc.text('AUTORIZA GERENCIA GENERAL:', M, y);
  line(M, y + 1, M + doc.getTextWidth('AUTORIZA GERENCIA GENERAL:'));
  checkbox(r.status === 'approved', 'SI', M + 80, y);
  checkbox(r.status === 'rejected', 'NO', M + 120, y);
  y += 26;
  const gx = W / 2 - 45;
  sigImg(r.admin_signature, gx, 90, y - 1);
  line(gx, y, gx + 90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  blue();
  doc.text('FIRMA GERENCIA GENERAL', W / 2, y + 5, { align: 'center' });
  y += 12;

  // Pie con estado
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(110, 110, 110);
  const estado =
    r.status === 'approved' ? `Aprobado por ${r.decided_by_name || 'administración'} el ${fmtTs(r.decided_at)}`
    : r.status === 'rejected' ? `Rechazado por ${r.decided_by_name || 'administración'} el ${fmtTs(r.decided_at)}`
    : r.status === 'cancelled' ? 'Solicitud anulada por el trabajador'
    : 'Pendiente de aprobación';
  doc.text(estado + (r.admin_comment ? ` - Comentario: ${r.admin_comment}` : ''), M, y, { maxWidth: W - 2 * M });

  showPdf(doc, `Permiso-${folioText(r.folio)}.pdf`, `Permiso ${folioText(r.folio)}`);
}
