import type { SchoolIdentity } from '@/types';
import type { InvoiceRowModel, PaymentRowModel, StudentAccount } from '@/services/finance.service';
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function header(settings: SchoolIdentity, documentTitle: string): string {
  return `
    <header class="doc-header">
      <div class="school">
        ${settings.name ? `<h1>${esc(settings.name)}</h1>` : ''}
        <p>${esc(settings.address || '')}${settings.city ? ` — ${esc(settings.city)}` : ''}</p>
        <p>${settings.phone ? `Tél. ${esc(settings.phone)}` : ''}${settings.email ? ` · ${esc(settings.email)}` : ''}</p>
        ${settings.printHeader ? `<p class="muted">${esc(settings.printHeader)}</p>` : ''}
      </div>
      <div class="doc-title">
        <h2>${esc(documentTitle)}</h2>
        <p>${esc(settings.motto || '')}</p>
      </div>
    </header>
  `;
}

function footer(settings: SchoolIdentity): string {
  return `<footer class="doc-footer">
    <span>${esc(settings.printFooter || '')}</span>
    <span>${esc(settings.website || '')}</span>
  </footer>`;
}

const styles = `
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #1e293b; margin: 0; padding: 24px; font-size: 12px; }
  .sheet { max-width: 820px; margin: 0 auto; }
  .doc-header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 3px solid #244b3c; padding-bottom: 12px; }
  .school h1 { margin: 0; font-size: 20px; color: #244b3c; letter-spacing: .04em; }
  .school p { margin: 2px 0; color: #475569; }
  .doc-title { text-align: right; }
  .doc-title h2 { margin: 0; font-size: 15px; text-transform: uppercase; letter-spacing: .08em; color: #244b3c; }
  .doc-title p { margin: 2px 0; color: #64748b; font-style: italic; }
  .muted { color: #94a3b8; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; margin: 18px 0; }
  .meta div { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px dotted #cbd5e1; padding-bottom: 3px; }
  .meta span:first-child { color: #64748b; }
  .meta span:last-child { font-weight: 600; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th { background: #f1f5f9; text-align: left; padding: 7px 8px; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; color: #475569; }
  td { padding: 7px 8px; border-bottom: 1px solid #e2e8f0; }
  td.right, th.right { text-align: right; }
  .totals { margin-top: 12px; margin-left: auto; width: 300px; }
  .totals div { display: flex; justify-content: space-between; padding: 4px 0; }
  .totals .grand { border-top: 2px solid #244b3c; margin-top: 4px; padding-top: 6px; font-size: 15px; font-weight: 700; color: #244b3c; }
  .badge { display: inline-block; padding: 2px 7px; border-radius: 4px; font-size: 10px; text-transform: uppercase; letter-spacing: .05em; background: #fef3c7; color: #92400e; }
  .badge.cancelled { background: #fee2e2; color: #991b1b; }
  .badge.paid { background: #dcfce7; color: #166534; }
  .signature { display: flex; justify-content: space-between; gap: 40px; margin-top: 48px; }
  .signature div { flex: 1; border-top: 1px solid #94a3b8; padding-top: 6px; text-align: center; color: #64748b; }
  .doc-footer { display: flex; justify-content: space-between; gap: 16px; border-top: 1px solid #e2e8f0; margin-top: 40px; padding-top: 8px; font-size: 10px; color: #94a3b8; }
  @media print { body { padding: 0; } .sheet { max-width: none; } }
`;

export function openPrintWindow(title: string, body: string): void {
  const win = window.open('', '_blank', 'width=900,height=1200');
  if (!win) {
    window.alert('Autorisez les fenêtres pop-up pour imprimer ou enregistrer le document en PDF.');
    return;
  }
  win.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${styles}</style></head><body><div class="sheet">${body}</div></body></html>`);
  win.document.close();
  win.focus();
  win.setTimeout(() => win.print(), 350);
}

export function buildInvoiceHtml(
  row: InvoiceRowModel,
  settings: SchoolIdentity,
  yearName: string,
  categoryName: string,
): string {
  const statusLabel =
    row.status === 'payee'
      ? 'Payée'
      : row.status === 'partielle'
        ? 'Partiellement payée'
        : row.status === 'retard'
          ? 'En retard'
          : row.status === 'annulee'
            ? 'Annulée'
            : row.status === 'brouillon'
              ? 'Brouillon'
              : 'Émise';
  const statusClass = row.status === 'payee' ? 'paid' : row.status === 'annulee' ? 'cancelled' : '';
  const lines = row.invoice.lines?.length
    ? row.invoice.lines
    : [{ label: row.invoice.label, amount: row.invoice.grossAmount }];

  return `
    ${header(settings, 'Facture')}
    <div class="meta">
      <div><span>Numéro</span><span>${esc(row.invoice.id.replace(/^inv_/, 'FAC-').toUpperCase())}</span></div>
      <div><span>Statut</span><span class="badge ${statusClass}">${esc(statusLabel)}</span></div>
      <div><span>Élève</span><span>${esc(row.studentName)}</span></div>
      <div><span>Matricule</span><span>${esc(row.matricule)}</span></div>
      <div><span>Classe</span><span>${esc(row.className)}</span></div>
      <div><span>Année scolaire</span><span>${esc(yearName)}</span></div>
      <div><span>Échéance</span><span>${formatDate(row.invoice.dueDate)}</span></div>
      <div><span>Catégorie</span><span>${esc(categoryName)}</span></div>
    </div>
    <table>
      <thead><tr><th>Désignation</th><th class="right">Montant</th></tr></thead>
      <tbody>
        ${lines.map((line) => `<tr><td>${esc(line.label)}</td><td class="right">${formatCurrency(line.amount)}</td></tr>`).join('')}
      </tbody>
    </table>
    <div class="totals">
      <div><span>Sous-total</span><span>${formatCurrency(row.invoice.grossAmount)}</span></div>
      ${row.invoice.discountAmount > 0 ? `<div><span>Réduction</span><span>- ${formatCurrency(row.invoice.discountAmount)}</span></div>` : ''}
      <div class="grand"><span>Net à payer</span><span>${formatCurrency(row.invoice.amount)}</span></div>
      <div><span>Déjà réglé</span><span>${formatCurrency(row.paid)}</span></div>
      <div><span>Solde restant</span><span>${formatCurrency(row.balance)}</span></div>
    </div>
    <div class="signature"><div>Le comptable</div><div>Le responsable légal</div></div>
    ${footer(settings)}
  `;
}

export function buildStudentAccountHtml(
  account: StudentAccount,
  settings: SchoolIdentity,
  yearName: string,
): string {
  const invoices = account.invoices
    .map(
      (row) => `<tr>
        <td>${esc(row.invoice.label)}</td>
        <td>${formatDate(row.invoice.dueDate)}</td>
        <td>${esc(
          row.status === 'payee'
            ? 'Payée'
            : row.status === 'partielle'
              ? 'Partielle'
              : row.status === 'retard'
                ? 'En retard'
                : row.status === 'annulee'
                  ? 'Annulée'
                  : row.status === 'brouillon'
                    ? 'Brouillon'
                    : 'Émise',
        )}</td>
        <td class="right">${formatCurrency(row.invoice.amount)}</td>
        <td class="right">${formatCurrency(row.paid)}</td>
        <td class="right">${formatCurrency(row.balance)}</td>
      </tr>`,
    )
    .join('');
  const payments = account.payments
    .filter((payment) => payment.status !== 'annule')
    .map(
      (payment) => `<tr>
        <td>${formatDate(payment.date)}</td>
        <td>${esc(payment.receiptNumber)}</td>
        <td>${esc(payment.methodLabel)}</td>
        <td>${esc(payment.recordedBy)}</td>
        <td class="right">${formatCurrency(payment.amount)}</td>
      </tr>`,
    )
    .join('');
  const installments = account.installments
    .map(
      (item) => `<tr>
        <td>${esc(item.planLabel)} · ${esc(item.label)}</td>
        <td>${formatDate(item.dueDate)}</td>
        <td class="right">${formatCurrency(item.amount)}</td>
        <td class="right">${formatCurrency(item.paid)}</td>
        <td class="right">${formatCurrency(item.balance)}</td>
      </tr>`,
    )
    .join('');
  const discounts = account.discounts
    .map(
      (discount) => `<tr>
        <td>${esc(discount.reason)}</td>
        <td>${esc(
          discount.type === 'pourcentage'
            ? `${discount.value} %`
            : discount.type === 'montant'
              ? formatCurrency(discount.value)
              : discount.type === 'bourse'
                ? 'Bourse'
                : 'Exonération',
        )}</td>
        <td>${formatDate(discount.validFrom)}${discount.validTo ? ` → ${formatDate(discount.validTo)}` : ''}</td>
      </tr>`,
    )
    .join('');

  return `
    ${header(settings, 'Situation financière de l’élève')}
    <div class="meta">
      <div><span>Élève</span><span>${esc(account.studentName)}</span></div>
      <div><span>Matricule</span><span>${esc(account.matricule)}</span></div>
      <div><span>Classe</span><span>${esc(account.className)}</span></div>
      <div><span>Année scolaire</span><span>${esc(account.yearName || yearName)}</span></div>
    </div>
    <div class="totals" style="width:100%; margin-left:0; display:grid; grid-template-columns:repeat(4,1fr); gap:8px;">
      <div style="display:block; border:1px solid #e2e8f0; border-radius:8px; padding:8px;"><span style="display:block; font-size:9px; text-transform:uppercase; color:#64748b;">Net facturé</span><strong>${formatCurrency(account.summary.invoiced)}</strong></div>
      <div style="display:block; border:1px solid #e2e8f0; border-radius:8px; padding:8px;"><span style="display:block; font-size:9px; text-transform:uppercase; color:#64748b;">Total payé</span><strong>${formatCurrency(account.summary.paid)}</strong></div>
      <div style="display:block; border:1px solid #e2e8f0; border-radius:8px; padding:8px;"><span style="display:block; font-size:9px; text-transform:uppercase; color:#64748b;">Solde restant</span><strong>${formatCurrency(account.summary.balance)}</strong></div>
      <div style="display:block; border:1px solid #e2e8f0; border-radius:8px; padding:8px;"><span style="display:block; font-size:9px; text-transform:uppercase; color:#64748b;">Dont en retard</span><strong>${formatCurrency(account.summary.overdue)}</strong></div>
    </div>
    <h3 style="font-size:12px; margin:18px 0 4px; color:#244b3c;">Factures</h3>
    <table>
      <thead><tr><th>Libellé</th><th>Échéance</th><th>Statut</th><th class="right">Montant</th><th class="right">Payé</th><th class="right">Solde</th></tr></thead>
      <tbody>${invoices || '<tr><td colspan="6" class="muted">Aucune facture</td></tr>'}</tbody>
    </table>
    <h3 style="font-size:12px; margin:18px 0 4px; color:#244b3c;">Historique des paiements et reçus</h3>
    <table>
      <thead><tr><th>Date</th><th>Reçu</th><th>Mode</th><th>Encaissé par</th><th class="right">Montant</th></tr></thead>
      <tbody>${payments || '<tr><td colspan="5" class="muted">Aucun paiement</td></tr>'}</tbody>
    </table>
    ${installments ? `<h3 style="font-size:12px; margin:18px 0 4px; color:#244b3c;">Échéancier</h3>
    <table>
      <thead><tr><th>Tranche</th><th>Échéance</th><th class="right">Montant</th><th class="right">Payé</th><th class="right">Solde</th></tr></thead>
      <tbody>${installments}</tbody>
    </table>` : ''}
    ${discounts ? `<h3 style="font-size:12px; margin:18px 0 4px; color:#244b3c;">Réductions accordées</h3>
    <table>
      <thead><tr><th>Motif</th><th>Type / valeur</th><th>Validité</th></tr></thead>
      <tbody>${discounts}</tbody>
    </table>` : ''}
    <div class="signature"><div>Le comptable</div><div>Le responsable légal</div></div>
    ${footer(settings)}
  `;
}

export function buildReceiptHtml(
  payment: PaymentRowModel,
  settings: SchoolIdentity,
  yearName: string,
  remainingBalance?: number | null,
  meta?: { paidBefore?: number | null; totalDue?: number | null; nature?: string },
): string {
  const balance = remainingBalance !== undefined && remainingBalance !== null ? remainingBalance : null;
  const isPartial = balance !== null && balance > 0;
  const nature =
    meta?.nature ||
    (payment.allocationsDetailed.length > 0
      ? payment.allocationsDetailed.map((item) => item.label).filter(Boolean).join(' · ')
      : payment.invoiceLabel) ||
    'Règlement de scolarité';
  const settlementLabel = isPartial ? 'Paiement partiel' : 'Paiement intégral';
  return `
    ${header(settings, isPartial ? 'Reçu de paiement partiel' : 'Reçu de paiement intégral')}
    <div class="meta">
      <div><span>Référence / numéro de reçu</span><span>${esc(payment.receiptNumber)}</span></div>
      <div><span>Date et heure</span><span>${esc(formatDateTime(payment.date))}</span></div>
      <div><span>Élève</span><span>${esc(payment.studentName)}</span></div>
      <div><span>Matricule</span><span>${esc(payment.matricule)}</span></div>
      <div><span>Classe</span><span>${esc(payment.className)}</span></div>
      <div><span>Année scolaire</span><span>${esc(yearName)}</span></div>
      <div><span>Payeur</span><span>${esc(payment.payerName || '—')}</span></div>
      <div><span>Nature du paiement</span><span>${esc(nature)}</span></div>
      <div><span>Mode de paiement</span><span>${esc(payment.methodLabel)}</span></div>
      <div><span>Référence de transaction</span><span>${esc(payment.transactionRef || '—')}</span></div>
      <div><span>Encaissé par</span><span>${esc(payment.recordedBy)}</span></div>
      ${meta?.paidBefore !== undefined && meta?.paidBefore !== null ? `<div><span>Déjà payé avant cette opération</span><span>${formatCurrency(meta.paidBefore)}</span></div>` : ''}
      ${meta?.totalDue !== undefined && meta?.totalDue !== null ? `<div><span>Total dû</span><span>${formatCurrency(meta.totalDue)}</span></div>` : ''}
      ${balance !== null ? `<div><span>Solde restant après paiement</span><span>${formatCurrency(balance)}</span></div>` : ''}
    </div>
    <table>
      <thead><tr><th>Facture / échéance réglée</th><th class="right">Montant affecté</th></tr></thead>
      <tbody>
        ${(payment.allocationsDetailed.length > 0
          ? payment.allocationsDetailed
          : [{ label: payment.invoiceLabel, amount: payment.amount }]
        )
          .map(
            (allocation) =>
              `<tr><td>${esc(allocation.label)}</td><td class="right">${formatCurrency(allocation.amount)}</td></tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="totals">
      ${meta?.paidBefore !== undefined && meta?.paidBefore !== null ? `<div><span>Déjà payé avant</span><span>${formatCurrency(meta.paidBefore)}</span></div>` : ''}
      <div class="grand"><span>Montant payé</span><span>${formatCurrency(payment.amount)}</span></div>
      ${balance !== null ? `<div><span>Solde restant après paiement</span><span>${formatCurrency(balance)}</span></div>` : ''}
    </div>
    <p class="badge ${isPartial ? '' : 'paid'}" style="margin-top:12px">${esc(settlementLabel)}${isPartial && balance !== null ? ` — il reste ${formatCurrency(balance)} à régler` : ' — solde soldé'}</p>
    ${payment.status === 'annule' ? `<p class="badge cancelled">Reçu annulé${payment.cancelReason ? ` — ${esc(payment.cancelReason)}` : ''}</p>` : ''}
    ${payment.note ? `<p class="muted">Observation : ${esc(payment.note)}</p>` : ''}
    <div class="signature"><div>Signature de l’établissement</div><div>Signature du responsable</div></div>
    ${footer(settings)}
  `;
}
