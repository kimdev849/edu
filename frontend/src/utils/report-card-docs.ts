import type { ReportCardData, SchoolIdentity } from '@/types';
import { cycleLabel } from '@/utils/academic';
import { formatDate } from '@/utils/format';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function bulletinTitle(report: ReportCardData): string {
  if (report.cycle === 'primaire') return 'Bulletin mensuel';
  if (report.term.kind === 'semestre') return 'Bulletin semestriel';
  if (report.term.kind === 'personnalise') return 'Bulletin de période';
  return 'Bulletin trimestriel';
}

function appreciationFor(
  average: number | null,
  hasGrades: boolean,
  exempted: boolean,
  passThreshold: number,
): string {
  if (exempted) return 'Dispensé';
  if (!hasGrades || average === null) return 'Non évalué';
  if (average >= 16) return 'Très bien';
  if (average >= 14) return 'Bien';
  if (average >= 12) return 'Assez bien';
  if (average >= passThreshold) return 'Passable';
  return 'Insuffisant';
}

function logoTextFor(settings: SchoolIdentity | null): string {
  const short = settings?.shortName?.trim().slice(0, 2).toUpperCase();
  if (short) return short;
  return settings?.name?.trim().slice(0, 2).toUpperCase() || 'EF';
}

const reportStyles = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #1f2937; background: #fff; font-size: 11px; }
  .sheet { max-width: 210mm; margin: 0 auto; padding: 10mm 9mm; background: #fff; }
  .sheet + .sheet { page-break-before: always; break-before: page; }
  .rc-header { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2.5px solid #244b3c; padding-bottom: 8px; }
  .rc-brand { display: flex; gap: 10px; align-items: flex-start; }
  .rc-logo { width: 46px; height: 46px; border-radius: 8px; background: #244b3c; color: #fff; display: flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 700; }
  .rc-school { font-size: 15px; font-weight: 700; margin: 0; color: #244b3c; text-transform: uppercase; letter-spacing: .04em; }
  .rc-line { margin: 1px 0; color: #64748b; font-size: 10px; }
  .rc-title { text-align: right; }
  .rc-title .eyebrow { margin: 0; font-size: 11px; font-weight: 700; color: #355f4b; text-transform: uppercase; letter-spacing: .08em; }
  .rc-title p { margin: 2px 0; color: #475569; font-size: 10px; }
  .rc-student { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px 16px; background: #f8f7f2; border-radius: 8px; padding: 9px 10px; margin-top: 12px; }
  .rc-student .label { font-size: 8.5px; text-transform: uppercase; letter-spacing: .06em; color: #94a3b8; }
  .rc-student .value { font-weight: 600; color: #1f2937; font-size: 11px; margin-top: 1px; }
  table.marks { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 10px; }
  table.marks th { background: #244b3c; color: #fff; padding: 5px 4px; font-weight: 600; text-align: center; }
  table.marks th.left { text-align: left; }
  table.marks td { padding: 4px 4px; border-bottom: 1px solid #e2e8f0; text-align: center; }
  table.marks td.left { text-align: left; }
  table.marks tr:nth-child(even) td { background: #faf9f5; }
  table.marks tfoot td { background: #f1eee6; font-weight: 700; border-top: 1.5px solid #cbd5e1; color: #1f2937; }
  .ok { color: #166534; }
  .ko { color: #b91c1c; }
  .muted { color: #94a3b8; }
  .rc-summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 12px; }
  .rc-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 8px; text-align: center; }
  .rc-card .label { font-size: 8px; text-transform: uppercase; letter-spacing: .06em; color: #94a3b8; }
  .rc-card .value { font-size: 14px; font-weight: 700; color: #244b3c; margin-top: 2px; }
  .rc-card .sub { font-size: 8.5px; color: #94a3b8; }
  .rc-block { margin-top: 12px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; }
  .rc-block-title { font-size: 8.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #94a3b8; margin: 0 0 4px; }
  .rc-block p { margin: 0; font-size: 10.5px; color: #334155; }
  .rc-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
  .rc-signatures { display: flex; justify-content: space-between; gap: 32px; margin-top: 26px; text-align: center; font-size: 10px; color: #475569; }
  .rc-signatures div { flex: 1; }
  .rc-signatures .line { margin-top: 28px; border-top: 1px dashed #94a3b8; padding-top: 3px; font-size: 9px; color: #94a3b8; }
  .rc-footer { display: flex; justify-content: space-between; gap: 12px; border-top: 1px solid #e2e8f0; margin-top: 18px; padding-top: 5px; font-size: 8.5px; color: #94a3b8; }
  @media print { body { padding: 0; } .sheet { max-width: none; padding: 0; } @page { size: A4; margin: 10mm; } }
`;

export function buildReportCardBodyHtml(report: ReportCardData, settings: SchoolIdentity | null): string {
  const reportSettings = report.settings ?? { showRanking: true, showClassAverage: true, maxScore: 20, passThreshold: 10 };
  const maxScore = reportSettings.maxScore;
  const evaluations = report.results[0]?.evaluations ?? report.evaluationTypes.map((type) => ({ typeId: type.id, label: type.label, weight: type.weight, score: null }));
  const showLogo = settings?.showLogoOnDocuments !== false;
  const logoText = logoTextFor(settings);
  const schoolName = settings?.name?.trim() ?? '';
  const contact = [settings?.address, settings?.city].filter(Boolean).join(' · ');
  const contact2 = [settings?.phone ? `Tél. ${settings.phone}` : '', settings?.email].filter(Boolean).join(' · ');

  const rows = report.results
    .map((result) => {
      const evalCells = evaluations
        .map((evaluation) => {
          const own = result.evaluations.find((item) => item.typeId === evaluation.typeId);
          return `<td>${result.exempted ? '—' : own?.score === null || own?.score === undefined ? '—' : Number(own.score).toFixed(2)}</td>`;
        })
        .join('');
      return `<tr>
        <td class="left">${esc(result.subjectName)}</td>
        <td>${result.coefficient}</td>
        ${evalCells}
        <td class="${result.average === null ? 'muted' : result.average >= reportSettings.passThreshold ? 'ok' : 'ko'}"><strong>${
          result.average === null ? 'Non évalué' : result.average.toFixed(2)
        }</strong></td>
        <td>${result.weightedTotal === null ? '—' : result.weightedTotal.toFixed(2)}</td>
        <td class="left">${esc(appreciationFor(result.average, result.hasGrades, result.exempted, reportSettings.passThreshold))}</td>
      </tr>`;
    })
    .join('');

  const weightedTotal = report.hasGrades
    ? report.results
        .filter((result) => result.hasGrades && result.weightedTotal !== null)
        .reduce((sum, result) => sum + (result.weightedTotal ?? 0), 0)
        .toFixed(2)
    : '—';

  return `
    <header class="rc-header">
      <div class="rc-brand">
        ${showLogo ? `<div class="rc-logo">${esc(logoText)}</div>` : ''}
        <div>
          ${schoolName ? `<p class="rc-school">${esc(schoolName)}</p>` : ''}
          ${contact ? `<p class="rc-line">${esc(contact)}</p>` : ''}
          ${contact2 ? `<p class="rc-line">${esc(contact2)}</p>` : ''}
          ${settings?.motto ? `<p class="rc-line"><em>${esc(settings.motto)}</em></p>` : ''}
        </div>
      </div>
      <div class="rc-title">
        <p class="eyebrow">${esc(bulletinTitle(report))}</p>
        <p>Année scolaire ${esc(report.year?.name ?? '—')}</p>
        <p><strong>${esc(report.term.name)}</strong></p>
      </div>
    </header>

    ${report.complete === false ? `<div style="margin-top:8px;border:1px solid #f59e0b;background:#fffbeb;color:#92400e;border-radius:6px;padding:6px 9px;font-size:9.5px;font-weight:600;">Bulletin provisoire — ${report.missingSubjects ?? 'certaines'} matière(s) sans note. La moyenne et le rang affichés ne sont pas définitifs.</div>` : ''}

    <section class="rc-student">
      <div><p class="label">Nom et prénom</p><p class="value">${esc(report.student.lastName)} ${esc(report.student.firstName)}</p></div>
      <div><p class="label">Matricule</p><p class="value">${esc(report.student.matricule)}</p></div>
      <div><p class="label">Classe</p><p class="value">${esc(report.schoolClass.name)}${report.serie ? ` · Série ${esc(report.serie.name)}` : ''}</p></div>
      <div><p class="label">Effectif / Rang</p><p class="value">${report.classSize} élève(s)${reportSettings.showRanking && report.rank > 0 ? ` · ${report.rank}e` : ''}</p></div>
    </section>

    <table class="marks">
      <thead>
        <tr>
          <th class="left">Matière</th>
          <th>Coef.</th>
          ${evaluations.map((evaluation) => `<th>${esc(evaluation.label)}</th>`).join('')}
          <th>Moyenne / ${maxScore}</th>
          <th>Moy. × coef.</th>
          <th class="left">Appréciation</th>
        </tr>
      </thead>
      <tbody>
        ${rows || `<tr><td colspan="${evaluations.length + 5}" class="muted">Aucune matière rattachée à cette classe.</td></tr>`}
      </tbody>
      <tfoot>
        <tr>
          <td class="left">Total</td>
          <td>${report.totalCoefficients}</td>
          ${evaluations.map(() => '<td></td>').join('')}
          <td>${report.hasGrades ? report.average.toFixed(2) : 'Non évalué'}</td>
          <td>${weightedTotal}</td>
          <td class="left">${report.hasGrades ? esc(report.mention) : 'Non évalué'}</td>
        </tr>
      </tfoot>
    </table>

    <section class="rc-summary">
      <div class="rc-card"><p class="label">Moyenne générale</p><p class="value">${report.hasGrades ? `${report.average.toFixed(2)} / ${maxScore}` : 'Non évalué'}</p></div>
      ${reportSettings.showRanking ? `<div class="rc-card"><p class="label">Rang</p><p class="value">${report.rank > 0 ? `${report.rank}e` : '—'}</p><p class="sub">sur ${report.classSize} élèves</p></div>` : ''}
      ${reportSettings.showClassAverage ? `<div class="rc-card"><p class="label">Moyenne de la classe</p><p class="value">${report.classAverage === null ? 'Non évalué' : `${report.classAverage.toFixed(2)} / ${maxScore}`}</p></div>` : ''}
      <div class="rc-card"><p class="label">Mention</p><p class="value">${report.hasGrades ? esc(report.mention) : 'Non évalué'}</p></div>
      <div class="rc-card"><p class="label">Total coefficients</p><p class="value">${report.totalCoefficients}</p></div>
      <div class="rc-card"><p class="label">Décision</p><p class="value" style="font-size:11px">${esc(report.hasGrades ? report.decision : 'Non évalué')}</p></div>
      <div class="rc-card"><p class="label">Présences</p><p class="value">${report.attendance.present}</p><p class="sub">${report.attendance.total > 0 ? `${report.attendance.absent} absence(s) · ${report.attendance.late} retard(s)` : 'Aucun appel'}</p></div>
      <div class="rc-card"><p class="label">Taux de présence</p><p class="value">${report.attendance.total > 0 ? `${report.attendance.rate} %` : '—'}</p><p class="sub">sur la période</p></div>
    </section>

    ${report.annual && report.annual.periods.length > 1 && report.annual.hasGrades ? `
      <section class="rc-block">
        <p class="rc-block-title">Moyenne annuelle (${esc(report.year?.name ?? '')})</p>
        <p><strong>${report.annual.average === null ? 'Non évalué' : `${report.annual.average.toFixed(2)} / ${maxScore}`}</strong></p>
        <p class="rc-line" style="margin-top:3px">${report.annual.periods.filter((period) => period.hasGrades).map((period) => `${esc(period.name)} : ${period.average === null ? '—' : period.average.toFixed(2)}`).join(' · ')}</p>
      </section>` : ''}

    <div class="rc-cols">
      <section class="rc-block">
        <p class="rc-block-title">Appréciation générale</p>
        <p><em>${esc(report.teacherComment || '—')}</em></p>
      </section>
      <section class="rc-block">
        <p class="rc-block-title">Décision du conseil de classe</p>
        <p><strong>${esc(report.hasGrades ? report.decision : 'Non évalué')}</strong></p>
      </section>
    </div>

    <div class="rc-cols">
      <section class="rc-block">
        <p class="rc-block-title">Observation de l’enseignant</p>
        <p>&nbsp;</p>
        <p>&nbsp;</p>
      </section>
      <section class="rc-block">
        <p class="rc-block-title">Cycle & professeur principal</p>
        <p>${esc(cycleLabel(report.cycle))}${report.serie ? ` · Série ${esc(report.serie.name)}` : ''}</p>
        <p style="margin-top:3px">Professeur principal : <strong>${esc(report.mainTeacher)}</strong></p>
      </section>
    </div>

    <div class="rc-signatures">
      <div>Le professeur principal<div class="line">${esc(report.mainTeacher)}</div></div>
      <div>La direction<div class="line">${esc(settings?.director || 'Signature et cachet')}</div></div>
    </div>

    <footer class="rc-footer">
      <span>${esc(settings?.printFooter || '')}</span>
      <span>Édité le ${esc(formatDate(new Date()))}${settings?.website ? ` · ${esc(settings.website)}` : ''}</span>
    </footer>
  `;
}

export function buildReportCardDocument(report: ReportCardData, settings: SchoolIdentity | null): string {
  const title = `${bulletinTitle(report)} — ${report.student.lastName} ${report.student.firstName}`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${reportStyles}</style></head><body><div class="sheet">${buildReportCardBodyHtml(report, settings)}</div></body></html>`;
}

export function openReportCardsPrint(
  reports: ReportCardData[],
  settings: SchoolIdentity | null,
  title: string,
): void {
  if (reports.length === 0) return;
  const sheets = reports
    .map((report) => `<div class="sheet">${buildReportCardBodyHtml(report, settings)}</div>`)
    .join('');
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${reportStyles}</style></head><body>${sheets}</body></html>`;
  const win = window.open('', '_blank', 'width=1000,height=1300');
  if (!win) {
    window.alert('Autorisez les fenêtres pop-up pour imprimer ou enregistrer les bulletins en PDF.');
    return;
  }
  win.document.write(html);
  win.document.close();
  win.focus();
  win.setTimeout(() => win.print(), 400);
}

// ---------------------------------------------------------------------------
// ZIP (méthode « store », sans dépendance) pour les bulletins d’une classe.
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.data);

    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0x21, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, file.data.length, true);
    localView.setUint32(22, file.data.length, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    localParts.push(local, file.data);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0x21, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, file.data.length, true);
    centralView.setUint32(24, file.data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length + file.data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  endView.setUint16(20, 0, true);

  const all = [...localParts, ...centralParts, end];
  const total = all.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let position = 0;
  for (const part of all) {
    output.set(part, position);
    position += part.length;
  }
  return output;
}

function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'document';
}

export function downloadReportCardsZip(
  reports: ReportCardData[],
  settings: SchoolIdentity | null,
  filename: string,
): void {
  if (reports.length === 0) return;
  const encoder = new TextEncoder();
  const files = reports.map((report) => ({
    name: `bulletin_${slug(report.student.matricule || report.student.lastName)}_${slug(
      `${report.student.lastName}_${report.student.firstName}`,
    )}.html`,
    data: encoder.encode(buildReportCardDocument(report, settings)),
  }));
  const zip = makeZip(files);
  const buffer = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${slug(filename)}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
