import { formatDate } from '@/lib/format';

const MARGIN = 16;
const PAGE_WIDTH = 210; // A4 en mm

function money(value) {
  return `${(Number(value) || 0).toLocaleString('fr-FR')} FCFA`;
}

function truncate(doc, text, maxWidth) {
  const value = String(text || '');
  if (doc.getTextWidth(value) <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

// Génère et télécharge la facture PDF d'une commande (client et vendeur).
// order : enregistrement Order ; items : enregistrements OrderItem.
// jspdf est importé à la demande pour ne pas alourdir le bundle initial.
export async function downloadOrderInvoice(order, items = []) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = MARGIN;

  // En-tête
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(31, 71, 59);
  doc.text('KOMERCI', MARGIN, y);
  doc.setFontSize(14);
  doc.setTextColor(182, 92, 58);
  doc.text('FACTURE', PAGE_WIDTH - MARGIN, y, { align: 'right' });
  y += 8;

  doc.setDrawColor(220, 214, 200);
  doc.line(MARGIN, y, PAGE_WIDTH - MARGIN, y);
  y += 8;

  // Références
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(80, 90, 85);
  doc.text(`N° ${order.reference || '—'}`, MARGIN, y);
  doc.text(`Date : ${formatDate(order.created_date)}`, PAGE_WIDTH - MARGIN, y, { align: 'right' });
  y += 12;

  // Parties
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(120, 130, 125);
  doc.text('VENDEUR', MARGIN, y);
  doc.text('CLIENT', PAGE_WIDTH / 2 + 4, y);
  y += 5;
  doc.setFontSize(11);
  doc.setTextColor(23, 41, 34);
  doc.text(truncate(doc, order.vendeur_nom || 'Boutique', PAGE_WIDTH / 2 - 12), MARGIN, y);
  doc.text(truncate(doc, order.client_nom || 'Client', PAGE_WIDTH / 2 - MARGIN - 8), PAGE_WIDTH / 2 + 4, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(80, 90, 85);
  if (order.client_telephone) {
    doc.text(order.client_telephone, PAGE_WIDTH / 2 + 4, y);
  }
  if (order.client_email) {
    doc.text(truncate(doc, order.client_email, PAGE_WIDTH / 2 - MARGIN - 8), PAGE_WIDTH / 2 + 4, y + 4);
    y += 4;
  }
  y += 7;

  // Tableau des articles
  const colX = { article: MARGIN, qte: 128, pu: 152, total: PAGE_WIDTH - MARGIN };
  doc.setFillColor(247, 242, 232);
  doc.rect(MARGIN, y - 4, PAGE_WIDTH - MARGIN * 2, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(80, 90, 85);
  doc.text('ARTICLE', colX.article, y);
  doc.text('QTÉ', colX.qte, y, { align: 'right' });
  doc.text('P.U.', colX.pu, y, { align: 'right' });
  doc.text('TOTAL', colX.total, y, { align: 'right' });
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(23, 41, 34);
  const list = Array.isArray(items) ? items : [];
  list.forEach((item) => {
    const quantite = Number(item.quantite) || 0;
    const pu = Number(item.prix_unitaire) || 0;
    const nom = item.variante ? `${item.product_nom} (${item.variante})` : item.product_nom;
    doc.text(truncate(doc, nom, colX.qte - colX.article - 6), colX.article, y);
    doc.text(String(quantite), colX.qte, y, { align: 'right' });
    doc.text(money(pu), colX.pu, y, { align: 'right' });
    doc.text(money(pu * quantite), colX.total, y, { align: 'right' });
    y += 6;
    if (y > 270) {
      doc.addPage();
      y = MARGIN;
    }
  });

  // Totaux
  y += 4;
  const subtotal = list.reduce((sum, item) => sum + (Number(item.prix_unitaire) || 0) * (Number(item.quantite) || 0), 0);
  const remise = Number(order.remise) || 0;
  const total = Number(order.total) || subtotal - remise;

  doc.setDrawColor(220, 214, 200);
  doc.line(PAGE_WIDTH / 2, y, PAGE_WIDTH - MARGIN, y);
  y += 6;

  const totalRows = [];
  if (remise > 0) totalRows.push(['Sous-total', money(subtotal)]);
  if (remise > 0) totalRows.push(['Remise', `-${money(remise)}`]);
  totalRows.push(['Total TTC', money(total)]);

  totalRows.forEach(([label, value], index) => {
    const isTotal = index === totalRows.length - 1;
    doc.setFont('helvetica', isTotal ? 'bold' : 'normal');
    doc.setFontSize(isTotal ? 12 : 10);
    if (isTotal) doc.setTextColor(31, 71, 59);
    else doc.setTextColor(80, 90, 85);
    doc.text(label, PAGE_WIDTH / 2, y);
    doc.text(value, PAGE_WIDTH - MARGIN, y, { align: 'right' });
    y += isTotal ? 8 : 6;
  });

  // Pied de page
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(138, 150, 143);
  doc.text(
    'Merci de votre confiance — Komerci, la marketplace locale.',
    PAGE_WIDTH / 2,
    285,
    { align: 'center' },
  );

  doc.save(`facture-${order.reference || 'commande'}.pdf`);
}
