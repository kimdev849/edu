// Tests d'intégration : coefficients par classe, politiques de paiement,
// inscription financière, échéanciers, paiements libres/famille, reçus, rapports.
// Serveur isolé SQLite attendu sur http://localhost:3999 (TEST_API pour override).
const BASE = process.env.TEST_API ?? 'http://localhost:3999/api';
let failures = 0;
let passed = 0;

function check(label, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  OK  ${label}`);
  } else {
    failures += 1;
    console.log(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function request(method, path, token, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data };
}

async function login(username, password) {
  const res = await request('POST', '/auth/login', null, { username, password });
  if (res.status !== 200 || !res.data?.token) {
    throw new Error(`Connexion impossible pour ${username}: ${JSON.stringify(res)}`);
  }
  return res.data.token;
}

function addMonths(iso, months) {
  const date = new Date(`${iso}T00:00:00`);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const today = new Date().toISOString().slice(0, 10);

async function main() {
  console.log('== Initialisation ==');
  const superToken = await login('admin', 'admin123');
  const stamp = Date.now();
  const school = await request('POST', '/schools', superToken, {
    name: `École Audit Finance ${stamp}`,
    code: `EAF${String(stamp).slice(-5)}`,
    city: 'Cotonou',
    admin: { name: 'Admin Finance', username: `fin${stamp}`, email: `fin${stamp}@audit.local`, password: 'AdminPass123' },
  });
  check('Établissement créé', school.status === 201, JSON.stringify(school));
  const adminToken = await login(`fin${stamp}`, 'AdminPass123');

  const overview = (await request('GET', '/academics/overview', adminToken)).data;
  const year = overview.years.find((item) => item.isActive) ?? overview.years[0];
  const level6 = overview.levels.find((level) => level.name === '6ème');
  const classA = overview.classes.find((item) => item.levelId === level6.id);
  const math = overview.subjects.find((s) => s.name === 'Mathématiques');
  const francais = overview.subjects.find((s) => s.name === 'Français');
  const trimestre1 = overview.terms.find((t) => t.name === 'Trimestre 1' && !t.cycle) ?? overview.terms[0];

  const classBRes = await request('POST', '/academics/classes', adminToken, {
    name: '6ème B Audit',
    levelId: level6.id,
    academicYearId: year.id,
    room: 'B2',
    capacity: 40,
    tuitionFee: 0,
  });
  const classB = classBRes.data;
  check('Classe B créée', classBRes.status < 300 && Boolean(classB?.id), JSON.stringify(classBRes));

  // Catégorie et tarif Scolarité 300 000 FCFA (paiement unique)
  const category = (await request('POST', '/finance/categories', adminToken, {
    name: 'Scolarité',
    description: 'Frais de scolarité annuels',
    defaultPeriodicity: 'unique',
  })).data;
  const fee = await request('POST', '/finance/fees', adminToken, {
    categoryId: category.id,
    academicYearId: year.id,
    levelId: null,
    classId: null,
    label: 'Scolarité annuelle',
    amount: 300000,
    periodicity: 'unique',
    installments: 1,
    firstDueDate: today,
    mandatory: true,
  });
  check('Tarif scolarité 300 000 créé', fee.status === 201, JSON.stringify(fee));

  const enrollStudent = async (firstName, lastName, extra = {}, enrollment = {}) => {
    const res = await request('POST', '/students', adminToken, {
      firstName,
      lastName,
      gender: 'M',
      birthDate: '2013-04-10',
      birthPlace: 'Cotonou',
      classId: classA.id,
      parentName: extra.parentName ?? 'Parent Test',
      parentPhone: extra.parentPhone ?? '+22997000000',
      parentEmail: extra.parentEmail ?? 'parent@test.local',
      enrollment,
    });
    return res;
  };

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 1 : 300 000, acompte 100 000, solde en 4 tranches ==');
  const e1 = await enrollStudent(
    'Alice',
    'Tranches',
    { parentName: 'Famille Koffi', parentPhone: '+22991111111' },
    {
      academicYearId: year.id,
      initialPayment: { amount: 100000, method: 'espece', payerName: 'M. Koffi' },
      plan: {
        label: 'Plan 4 tranches',
        installments: [1, 2, 3, 4].map((i) => ({ amount: 50000, dueDate: addMonths(today, i) })),
      },
    },
  );
  check('Inscription scénario 1 réussie', e1.status === 201, JSON.stringify(e1));
  const s1 = e1.data;
  let account1 = (await request('GET', `/finance/students/${s1.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check(
    'Situation : facturé 300 000, payé 100 000, solde 200 000',
    account1.summary.invoiced === 300000 && account1.summary.paid === 100000 && account1.summary.balance === 200000,
    JSON.stringify(account1.summary),
  );
  check('Échéancier : 4 tranches de 50 000', account1.installments.length === 4 && account1.installments.every((i) => i.amount === 50000));
  const receipt1 = await request('GET', `/finance/receipts/${account1.payments[0].id}`, adminToken);
  check(
    'Reçu : payeur, numéro unique et solde restant 200 000',
    receipt1.status === 200 &&
      receipt1.data.payment.payerName === 'M. Koffi' &&
      Boolean(receipt1.data.payment.receiptNumber) &&
      receipt1.data.remainingBalance === 200000,
    JSON.stringify(receipt1.data),
  );
  check('Paiement initial lié à des factures', account1.payments[0].allocations.length >= 1 && account1.summary.paid === 100000);

  // Anti-doublon idempotence (élève dédié)
  const idemStudent = (await enrollStudent('Idem', 'Doublon', {}, { academicYearId: year.id, initialPayment: { amount: 0 } })).data;
  const dupKey = `idem-${stamp}`;
  const payDup1 = await request('POST', '/finance/payments', adminToken, {
    studentId: idemStudent.id,
    amount: 10000,
    method: 'espece',
    idempotencyKey: dupKey,
    date: today,
  });
  const payDup2 = await request('POST', '/finance/payments', adminToken, {
    studentId: idemStudent.id,
    amount: 10000,
    method: 'espece',
    idempotencyKey: dupKey,
    date: today,
  });
  const idemAccount = (await request('GET', `/finance/students/${idemStudent.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check(
    'Anti-doublon : même clé => même paiement, pas de double encaissement',
    payDup1.status === 201 && payDup2.status === 201 && payDup1.data.id === payDup2.data.id && idemAccount.summary.paid === 10000,
    JSON.stringify({ p1: payDup1.status, p2: payDup2.data?.id, paid: idemAccount.summary.paid }),
  );

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 2 : 300 000, versement 150 000, solde en 2 tranches ==');
  const e2 = await enrollStudent('Bruno', 'DeuxTranches', {}, {
    academicYearId: year.id,
    initialPayment: { amount: 150000, method: 'mobile', transactionRef: 'MOMO-123' },
    plan: {
      installments: [
        { amount: 75000, dueDate: addMonths(today, 1) },
        { amount: 75000, dueDate: addMonths(today, 2) },
      ],
    },
  });
  check('Inscription scénario 2 réussie', e2.status === 201, JSON.stringify(e2));
  const s2 = e2.data;
  let account2 = (await request('GET', `/finance/students/${s2.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check(
    'Situation scénario 2 : payé 150 000, solde 150 000, 2 tranches',
    account2.summary.paid === 150000 && account2.summary.balance === 150000 && account2.installments.length === 2,
    JSON.stringify(account2.summary),
  );

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 3 : aucun paiement initial puis paiements irréguliers ==');
  const e3 = await enrollStudent('Carla', 'Irreguliere', { parentName: 'Famille Trio', parentPhone: '+22992222222' }, {
    academicYearId: year.id,
    initialPayment: { amount: 0 },
  });
  check('Inscription sans versement initial réussie (politique par défaut)', e3.status === 201, JSON.stringify(e3));
  const s3 = e3.data;
  const irregular = [20000, 35000, 15000, 80000, 50000];
  for (const amount of irregular) {
    const res = await request('POST', '/finance/payments', adminToken, {
      studentId: s3.id,
      amount,
      method: 'espece',
      date: today,
    });
    if (res.status !== 201) {
      check(`Paiement irrégulier ${amount} accepté`, false, JSON.stringify(res));
    }
  }
  let account3 = (await request('GET', `/finance/students/${s3.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check(
    'Paiements irréguliers cumulés : payé 200 000, solde 100 000',
    account3.summary.paid === 200000 && account3.summary.balance === 100000,
    JSON.stringify(account3.summary),
  );
  check(
    '5 reçus uniques générés',
    new Set(account3.payments.map((p) => p.receiptNumber)).size === 5,
    account3.payments.map((p) => p.receiptNumber).join(','),
  );

  const overRes = await request('POST', '/finance/payments', adminToken, {
    studentId: s3.id,
    amount: 150000,
    method: 'espece',
    date: today,
  });
  check('Paiement supérieur au solde refusé sans justification', overRes.status === 400, JSON.stringify(overRes));
  const overStudent = (await enrollStudent('Oscar', 'TropPercu', {}, { academicYearId: year.id, initialPayment: { amount: 0 } })).data;
  const overAuthorized = await request('POST', '/finance/payments', adminToken, {
    studentId: overStudent.id,
    amount: 350000,
    method: 'espece',
    date: today,
    overpaymentReason: 'Avance exceptionnelle autorisée par la direction',
  });
  check(
    'Paiement supérieur autorisé avec justification explicite',
    overAuthorized.status === 201 && overAuthorized.data.overpaymentAmount === 50000,
    JSON.stringify(overAuthorized),
  );

  // -------------------------------------------------------------------------
  console.log('\n== Scénarios 4 & 5 : paiement partiel puis couvrant plusieurs échéances ==');
  const partial = await request('POST', '/finance/payments', adminToken, {
    studentId: s1.id,
    amount: 30000,
    method: 'espece',
    date: today,
  });
  check('Paiement partiel accepté', partial.status === 201, JSON.stringify(partial));
  let rows1 = (await request('GET', `/finance/installments?academicYearId=${year.id}&studentId=${s1.id}`, adminToken)).data.rows;
  check(
    'Première échéance partiellement payée (30 000 / 50 000)',
    rows1[0].status === 'partielle' && rows1[0].paid === 30000 && rows1[0].balance === 20000,
    JSON.stringify(rows1[0]),
  );
  const covering = await request('POST', '/finance/payments', adminToken, {
    studentId: s1.id,
    amount: 120000,
    method: 'espece',
    date: today,
  });
  check('Paiement couvrant plusieurs échéances accepté', covering.status === 201, JSON.stringify(covering));
  rows1 = (await request('GET', `/finance/installments?academicYearId=${year.id}&studentId=${s1.id}`, adminToken)).data.rows;
  check(
    '120 000 répartis sur les plus anciennes : échéances 1, 2 et 3 soldées, échéance 4 à venir',
    rows1[0].status === 'payee' && rows1[1].status === 'payee' && rows1[2].status === 'payee' && rows1[3].status === 'a_venir',
    rows1.map((r) => `${r.label}:${r.status}:${r.paid}/${r.amount}`).join(' | '),
  );
  account1 = (await request('GET', `/finance/students/${s1.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check(
    'Solde scénario 1 après paiements : 50 000',
    account1.summary.balance === 50000,
    JSON.stringify(account1.summary),
  );
  check(
    'Impact du paiement renvoyé par l’API (soldées/partielles/restantes)',
    covering.data.impact && Array.isArray(covering.data.impact.settledInstallments),
    JSON.stringify(covering.data.impact),
  );

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 6 : réduction de 50 000 sur 300 000 ==');
  const e6 = await enrollStudent('Dina', 'Reduction', {}, {
    academicYearId: year.id,
    initialPayment: { amount: 0 },
    discounts: [{ type: 'montant', value: 50000, reason: 'Réduction fratrie' }],
  });
  check('Inscription avec réduction réussie', e6.status === 201, JSON.stringify(e6));
  const account6 = (await request('GET', `/finance/students/${e6.data.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check(
    'Facture nette 250 000 avec réduction 50 000',
    account6.summary.invoiced === 250000 && account6.summary.discounts === 50000 && account6.summary.balance === 250000,
    JSON.stringify(account6.summary),
  );

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 7 : report d’une échéance ==');
  account2 = (await request('GET', `/finance/students/${s2.id}/account?academicYearId=${year.id}`, adminToken)).data;
  const inst2 = account2.installments[0];
  const deferNoReason = await request('PUT', `/finance/installments/${inst2.id}/defer`, adminToken, {
    dueDate: addMonths(today, 3),
    reason: '',
  });
  check('Report sans motif refusé', deferNoReason.status === 400, JSON.stringify(deferNoReason));
  const newDate = addMonths(today, 3);
  const deferred = await request('PUT', `/finance/installments/${inst2.id}/defer`, adminToken, {
    dueDate: newDate,
    reason: 'Demande du parent',
  });
  check(
    'Report accepté avec motif et date initiale conservée',
    deferred.status === 200 && deferred.data.dueDate === newDate && deferred.data.originalDueDate === inst2.dueDate && deferred.data.deferReason === 'Demande du parent',
    JSON.stringify(deferred),
  );
  check('Statut de l’échéance reportée = reportee', deferred.data.status === 'reportee', deferred.data.status);

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 8 : modification d’un plan de paiement ==');
  const plan2 = account2.plans.find((plan) => plan.status === 'actif');
  const revise = await request('PUT', `/finance/installments/${plan2.id}/revise`, adminToken, {
    reason: 'Réaménagement demandé',
    installments: [
      { amount: 50000, dueDate: addMonths(today, 1) },
      { amount: 50000, dueDate: addMonths(today, 2) },
      { amount: 50000, dueDate: addMonths(today, 4) },
    ],
  });
  check('Révision d’échéancier acceptée', revise.status === 200, JSON.stringify(revise));
  const newPlan = revise.data.plan;
  check(
    'Nouveau plan : 3 × 50 000, ancien plan conservé et marqué remplacé',
    newPlan.totalAmount === 150000 && newPlan.previousPlanId === plan2.id,
    JSON.stringify(newPlan),
  );
  const plansList = (await request('GET', `/finance/installments?academicYearId=${year.id}&studentId=${s2.id}`, adminToken)).data.plans;
  const oldPlan = plansList.find((p) => p.id === plan2.id);
  check(
    'Ancien échéancier toujours présent avec statut remplace',
    Boolean(oldPlan) && oldPlan.status === 'remplace' && oldPlan.replacedByPlanId === newPlan.id,
    JSON.stringify(oldPlan && { status: oldPlan.status, replacedByPlanId: oldPlan.replacedByPlanId }),
  );
  account2 = (await request('GET', `/finance/students/${s2.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check(
    'Paiements déjà reçus conservés après révision (150 000)',
    account2.summary.paid === 150000 && account2.summary.balance === 150000,
    JSON.stringify(account2.summary),
  );
  check('Nouvelles échéances actives = 3', revise.data.rows.filter((row) => row.planId === newPlan.id).length === 3);

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 9 : annulation traçable d’un paiement ==');
  const cancelTarget = (await request('POST', '/finance/payments', adminToken, {
    studentId: s3.id,
    amount: 5000,
    method: 'espece',
    date: today,
  })).data;
  const cancelNoReason = await request('PUT', `/finance/payments/${cancelTarget.id}/cancel`, adminToken, { reason: '' });
  check('Annulation sans motif refusée', cancelNoReason.status === 400, JSON.stringify(cancelNoReason));
  const cancelled = await request('PUT', `/finance/payments/${cancelTarget.id}/cancel`, adminToken, {
    reason: 'Erreur de saisie',
  });
  check(
    'Paiement annulé avec motif conservé',
    cancelled.status === 200 && cancelled.data.status === 'annule' && cancelled.data.cancelReason === 'Erreur de saisie',
    JSON.stringify(cancelled),
  );
  const cancelledReceipt = await request('GET', `/finance/receipts/${cancelTarget.id}`, adminToken);
  check(
    'Reçu annulé toujours consultable avec motif',
    cancelledReceipt.status === 200 && cancelledReceipt.data.cancelled === true && cancelledReceipt.data.cancelReason === 'Erreur de saisie',
    JSON.stringify(cancelledReceipt.data),
  );
  account3 = (await request('GET', `/finance/students/${s3.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check('Solde restauré après annulation (100 000)', account3.summary.balance === 100000 && account3.summary.paid === 200000, JSON.stringify(account3.summary));

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 10 : paiement multi-enfants d’une même famille ==');
  const e10 = await enrollStudent('Emile', 'Famille', { parentName: 'Famille Koffi', parentPhone: '+22991111111' }, {
    academicYearId: year.id,
    initialPayment: { amount: 0 },
  });
  check('Second enfant de la même famille inscrit', e10.status === 201, JSON.stringify(e10));
  const s10 = e10.data;
  const families = (await request('GET', `/finance/families?academicYearId=${year.id}`, adminToken)).data;
  const family = families.find((item) => item.children.some((child) => child.student.id === s1.id));
  check(
    'Compte familial regroupe les deux enfants',
    Boolean(family) && family.children.some((c) => c.student.id === s10.id) && family.children.length === 2,
    JSON.stringify(family && family.children.map((c) => c.student.id)),
  );
  const invA = (await request('GET', `/finance/invoices/open?studentId=${s1.id}`, adminToken)).data[0];
  const invE = (await request('GET', `/finance/invoices/open?studentId=${s10.id}`, adminToken)).data[0];
  const famPay = await request('POST', '/finance/payments/family', adminToken, {
    familyKey: family.key,
    allocations: [
      { studentId: s1.id, invoiceId: invA.invoice.id, amount: 10000 },
      { studentId: s10.id, invoiceId: invE.invoice.id, amount: 20000 },
    ],
    method: 'espece',
    date: today,
    payerName: 'M. Koffi',
  });
  check(
    'Paiement familial : 2 paiements distincts, un même operationId',
    famPay.status === 201 && famPay.data.payments.length === 2 && famPay.data.payments[0].operationId === famPay.data.payments[1].operationId,
    JSON.stringify(famPay),
  );
  const account1AfterFamily = (await request('GET', `/finance/students/${s1.id}/account?academicYearId=${year.id}`, adminToken)).data;
  const accountE = (await request('GET', `/finance/students/${s10.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check(
    'Soldes individuels correctement affectés (A -10 000, E -20 000)',
    account1AfterFamily.summary.balance === 40000 && accountE.summary.balance === 280000,
    JSON.stringify({ a: account1AfterFamily.summary, e: accountE.summary }),
  );

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 11 : changement de classe sans perte de l’historique financier ==');
  const beforeMove = (await request('GET', `/finance/students/${s1.id}/account?academicYearId=${year.id}`, adminToken)).data;
  const move = await request('POST', `/students/${s1.id}/transfer`, adminToken, {
    newClassId: classB.id,
    previousClassName: classA.name,
    yearName: year.name,
  });
  check('Changement de classe effectué', move.status === 200 && move.data.classId === classB.id, JSON.stringify(move));
  const afterMove = (await request('GET', `/finance/students/${s1.id}/account?academicYearId=${year.id}`, adminToken)).data;
  check(
    'Historique financier intact après changement de classe',
    afterMove.summary.paid === beforeMove.summary.paid &&
      afterMove.summary.balance === beforeMove.summary.balance &&
      afterMove.invoices.length === beforeMove.invoices.length &&
      afterMove.payments.length === beforeMove.payments.length,
    JSON.stringify({ before: beforeMove.summary, after: afterMove.summary }),
  );

  // -------------------------------------------------------------------------
  console.log('\n== Scénario 12 : coefficient de classe, historique et bulletins validés figés ==');
  let coeffRes = await request('PUT', `/academics/coefficients/class/${classA.id}`, adminToken, {
    entries: [{ subjectId: math.id, coefficient: 3 }],
    reason: 'Coefficient 6e A',
  });
  check('Coefficient de classe Mathématiques = 3 enregistré', coeffRes.status === 200 && coeffRes.data.updated >= 1, JSON.stringify(coeffRes));

  const gradeStudent = await enrollStudent('Felix', 'Coefficient', {}, { academicYearId: year.id, initialPayment: { amount: 0 } });
  const s12 = gradeStudent.data;
  await request('POST', '/academics/grades', adminToken, {
    classId: classA.id,
    subjectId: math.id,
    termId: trimestre1.id,
    entries: [{ studentId: s12.id, type: 'composition', score: 10 }],
  });
  await request('POST', '/academics/grades', adminToken, {
    classId: classA.id,
    subjectId: francais.id,
    termId: trimestre1.id,
    entries: [{ studentId: s12.id, type: 'composition', score: 12 }],
  });
  let report = (await request('GET', `/academics/report-cards/${s12.id}?termId=${trimestre1.id}`, adminToken)).data;
  const mathBefore = report.results.find((r) => r.subjectId === math.id);
  check(
    'Bulletin live : Math coef 3 (classe), moyenne pondérée 11,00',
    mathBefore.coefficient === 3 && report.average.toFixed(2) === '11.00' && report.totalCoefficients === 6,
    JSON.stringify({ coef: mathBefore.coefficient, avg: report.average, total: report.totalCoefficients }),
  );
  const validated = await request('POST', `/academics/report-cards/${s12.id}/validate`, adminToken, { termId: trimestre1.id });
  check('Bulletin validé (instantané figé)', validated.status < 300 && validated.data?.id, JSON.stringify(validated));

  coeffRes = await request('PUT', `/academics/coefficients/class/${classA.id}`, adminToken, {
    entries: [{ subjectId: math.id, coefficient: 6 }],
    reason: 'Réforme coefficient 6',
  });
  check('Coefficient de classe Mathématiques modifié à 6', coeffRes.status === 200);
  report = (await request('GET', `/academics/report-cards/${s12.id}?termId=${trimestre1.id}`, adminToken)).data;
  const mathAfter = report.results.find((r) => r.subjectId === math.id);
  check(
    'Bulletin live recalculé avec coef 6 (moyenne 10,67)',
    mathAfter.coefficient === 6 && report.average.toFixed(2) === '10.67',
    JSON.stringify({ coef: mathAfter.coefficient, avg: report.average }),
  );
  const snapshots = (await request('GET', `/academics/report-card-snapshots?studentId=${s12.id}&termId=${trimestre1.id}`, adminToken)).data;
  const frozen = snapshots.find((snap) => snap.reason === 'validation' && !snap.reopenedAt);
  check(
    'Bulletin validé conserve coef 3 et moyenne 11,00 (aucune modification rétroactive)',
    Boolean(frozen) &&
      frozen.data.results.find((r) => r.subjectId === math.id).coefficient === 3 &&
      frozen.data.average.toFixed(2) === '11.00',
    JSON.stringify(frozen && { coef: frozen.data.results.find((r) => r.subjectId === math.id).coefficient, avg: frozen.data.average }),
  );
  const history = (await request('GET', '/academics/coefficients/history', adminToken)).data;
  check(
    'Historique des coefficients conservé',
    Array.isArray(history) && history.length >= 2 && history.some((entry) => entry.reason === 'Réforme coefficient 6'),
    JSON.stringify(history?.slice(0, 2)),
  );
  const copy = await request('POST', '/academics/coefficients/copy', adminToken, {
    fromClassId: classA.id,
    toLevelId: level6.id,
    reason: 'Application au niveau 6ème',
  });
  check(
    'Copie des coefficients vers les classes du niveau',
    copy.status === 200 && copy.data.toClassIds.includes(classB.id) && copy.data.subjectsUpdated >= 1,
    JSON.stringify(copy),
  );
  const classBView = (await request('GET', '/academics/overview', adminToken)).data.subjects.find((s) => s.id === math.id);
  check(
    'Classe B hérite du coefficient 6 pour Mathématiques',
    classBView.coefficients.some((entry) => entry.classId === classB.id && entry.coefficient === 6),
    JSON.stringify(classBView.coefficients),
  );

  // -------------------------------------------------------------------------
  console.log('\n== Politiques de paiement, aperçu et rapports ==');
  const policyRes = await request('POST', '/finance/payment-policies', adminToken, {
    academicYearId: year.id,
    minInitialType: 'montant',
    minInitialValue: 50000,
    defaultInstallments: 3,
    frequencyMonths: 1,
    allowFreePayment: true,
    allowInstallments: true,
    allowDeferral: true,
    allowScheduleEdit: true,
    allowEnrollWithoutPayment: true,
  });
  check('Politique générale créée', policyRes.status === 201, JSON.stringify(policyRes));
  const preview = await request('GET', `/finance/enrollment-preview?classId=${classA.id}&academicYearId=${year.id}`, adminToken);
  check(
    'Aperçu inscription : brut 300 000, net 300 000, minimum 50 000',
    preview.status === 200 && preview.data.totals.gross === 300000 && preview.data.totals.net === 300000 && preview.data.minInitialAmount === 50000,
    JSON.stringify(preview.data),
  );
  const belowMin = await enrollStudent('Gina', 'Minimum', {}, {
    academicYearId: year.id,
    initialPayment: { amount: 30000, method: 'espece' },
  });
  check('Versement inférieur au minimum refusé', belowMin.status === 400, JSON.stringify(belowMin));
  const duplicatePolicy = await request('POST', '/finance/payment-policies', adminToken, {
    academicYearId: year.id,
    minInitialType: 'montant',
    minInitialValue: 1000,
  });
  check('Politique en double sur le même périmètre refusée', duplicatePolicy.status === 409, JSON.stringify(duplicatePolicy));

  // Modification de politique : les plans existants ne changent pas
  const plansBefore = (await request('GET', `/finance/installments?academicYearId=${year.id}`, adminToken)).data.plans.length;
  const updatePolicy = await request('POST', '/finance/payment-policies', adminToken, {
    id: policyRes.data.id,
    academicYearId: year.id,
    minInitialType: 'montant',
    minInitialValue: 0,
    defaultInstallments: 2,
    frequencyMonths: 2,
  });
  check('Politique modifiée', updatePolicy.status === 200 && updatePolicy.data.minInitialValue === 0, JSON.stringify(updatePolicy));
  const plansAfter = (await request('GET', `/finance/installments?academicYearId=${year.id}`, adminToken)).data.plans.length;
  check('Les plans existants ne sont pas modifiés par la politique', plansBefore === plansAfter);

  const detailed = await request('GET', `/finance/reports/detailed?academicYearId=${year.id}`, adminToken);
  check(
    'Rapport détaillé : facturé distinct de l’encaissé, par élève/classe/mode/famille',
    detailed.status === 200 &&
      detailed.data.totals.invoiced > detailed.data.totals.collected &&
      detailed.data.byStudent.length >= 5 &&
      detailed.data.byMethod.length >= 1 &&
      detailed.data.families.length >= 1 &&
      Array.isArray(detailed.data.paidInstallments) &&
      Array.isArray(detailed.data.unpaidInstallments),
    JSON.stringify(detailed.data?.totals),
  );

  // -------------------------------------------------------------------------
  console.log('\n== Permissions par rôle ==');
  const accountantUser = await request('POST', '/users', adminToken, {
    name: 'Comptable Audit',
    username: `compt${stamp}`,
    password: 'Comptable123',
    role: 'accountant',
  });
  check('Compte comptable créé', accountantUser.status === 201, JSON.stringify(accountantUser));
  const accountantToken = await login(`compt${stamp}`, 'Comptable123');
  const teacherUser = await request('POST', '/users', adminToken, {
    name: 'Enseignant Audit',
    username: `prof${stamp}`,
    password: 'Enseignant123',
    role: 'teacher',
  });
  check('Compte enseignant créé', teacherUser.status === 201, JSON.stringify(teacherUser));
  const teacherToken = await login(`prof${stamp}`, 'Enseignant123');

  const teacherFamilies = await request('GET', '/finance/families', teacherToken);
  check('Enseignant sans finance.view : accès familles refusé (403)', teacherFamilies.status === 403, JSON.stringify(teacherFamilies));
  const teacherCoeff = await request('PUT', `/academics/coefficients/class/${classA.id}`, teacherToken, {
    entries: [{ subjectId: math.id, coefficient: 9 }],
  });
  check('Enseignant sans academics.manage : coefficients refusés (403)', teacherCoeff.status === 403, JSON.stringify(teacherCoeff));
  const accountantPayment = await request('POST', '/finance/payments', accountantToken, {
    studentId: s10.id,
    amount: 5000,
    method: 'espece',
    date: today,
  });
  check('Comptable autorisé à encaisser', accountantPayment.status === 201, JSON.stringify(accountantPayment));
  const teacherPolicy = await request('POST', '/finance/payment-policies', teacherToken, {
    academicYearId: year.id,
    minInitialType: 'montant',
    minInitialValue: 0,
  });
  check('Enseignant sans finance.manage : politique refusée (403)', teacherPolicy.status === 403, JSON.stringify(teacherPolicy));
  const accountantPolicy = await request('POST', '/finance/payment-policies', accountantToken, {
    academicYearId: year.id,
    minInitialType: 'montant',
    minInitialValue: 0,
  });
  check('Comptable (finance.manage) : politique acceptée/modifiable', accountantPolicy.status === 200 || accountantPolicy.status === 409 || accountantPolicy.status === 201, JSON.stringify(accountantPolicy));

  console.log(`\nRésultat : ${passed} réussis, ${failures} échec(s).`);
  if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error('Erreur fatale du test :', error);
  process.exitCode = 1;
});
