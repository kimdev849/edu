// Tests d'intégration : simplification EDUFLOW — matières par classe,
// coefficient de bulletin local, complétude des notes, publication,
// moyens de paiement MTN / Airtel et justificatif automatique.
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

async function main() {
  const superToken = await login('admin', 'admin123');
  const stamp = Date.now();
  const school = await request('POST', '/schools', superToken, {
    name: `École Simplifiée ${stamp}`,
    code: `SIM${String(stamp).slice(-5)}`,
    city: 'Cotonou',
    admin: { name: 'Directeur Simplifié', username: `sim${stamp}`, email: `sim${stamp}@audit.local`, password: 'AdminPass123' },
  });
  const token = await login(`sim${stamp}`, 'AdminPass123');
  const overview = (await request('GET', '/academics/overview', token)).data;
  const year = overview.years.find((item) => item.isActive) ?? overview.years[0];
  const levelCP1 = overview.levels.find((item) => item.name === 'CP1');
  const math = overview.subjects.find((item) => item.code === 'MATH');
  const francais = overview.subjects.find((item) => item.code === 'FRAN');
  const term = overview.terms.find((item) => item.name === 'Trimestre 1' && item.academicYearId === year.id);

  console.log('== Matières et coefficients configurés dans la classe ==');
  const classRes = await request('POST', '/academics/classes', token, {
    name: 'CP1 Simplifié',
    levelId: levelCP1.id,
    academicYearId: year.id,
    registrationFee: 10000,
    reRegistrationFee: 5000,
    tuitionFee: 180000,
    subjects: [
      { subjectId: math.id, coefficient: 4 },
      { subjectId: francais.id, coefficient: 2 },
    ],
  });
  const cp1 = classRes.data;
  check(
    'Classe créée avec ses matières et coefficients',
    classRes.status === 201 &&
      Array.isArray(cp1.subjectIds) &&
      cp1.subjectIds.length === 2 &&
      cp1.subjectIds.includes(math.id) &&
      cp1.subjectIds.includes(francais.id),
    JSON.stringify(classRes),
  );
  const overviewAfter = (await request('GET', '/academics/overview', token)).data;
  const mathAfter = overviewAfter.subjects.find((item) => item.id === math.id);
  const frAfter = overviewAfter.subjects.find((item) => item.id === francais.id);
  check(
    'Coefficients par classe enregistrés sans modifier le coefficient général',
    mathAfter.coefficient === math.coefficient &&
      mathAfter.coefficients.some((entry) => entry.classId === cp1.id && entry.coefficient === 4) &&
      frAfter.coefficients.some((entry) => entry.classId === cp1.id && entry.coefficient === 2),
    JSON.stringify({ math: mathAfter.coefficients, fr: frAfter.coefficients }),
  );

  console.log('\n== Bulletin simplifié, complétude et coefficient local ==');
  const studentRes = await request('POST', '/students', token, {
    firstName: 'Awa',
    lastName: 'Simplifiée',
    gender: 'F',
    birthDate: '2014-05-12',
    birthPlace: 'Cotonou',
    classId: cp1.id,
    parentName: 'M. Simplifié',
    parentPhone: '+22997000222',
    enrollment: { academicYearId: year.id },
  });
  const student = studentRes.data;
  check('Élève inscrit et frais appliqués automatiquement', studentRes.status === 201 && Boolean(student?.id), JSON.stringify(studentRes));

  let res = await request('POST', '/academics/grades', token, {
    classId: cp1.id,
    subjectId: math.id,
    termId: term.id,
    entries: [
      { studentId: student.id, type: 'devoir', score: 12 },
      { studentId: student.id, type: 'composition', score: 14 },
    ],
  });
  check('Notes de mathématiques enregistrées', res.status === 200 && res.data === 2, JSON.stringify(res));

  let report = (await request('GET', `/academics/report-cards/${student.id}?termId=${term.id}`, token)).data;
  const mathResult = report.results.find((item) => item.subjectId === math.id);
  check(
    'Bulletin limité aux matières de la classe, coefficient de classe 4',
    report.results.length === 2 && mathResult.coefficient === 4 && mathResult.average.toFixed(2) === '13.33',
    JSON.stringify(report.results),
  );
  check(
    'Notes incomplètes signalées (moyenne provisoire, rang non définitif)',
    report.missingSubjects === 1 && report.complete === false,
    JSON.stringify({ missing: report.missingSubjects, complete: report.complete }),
  );

  res = await request('PUT', `/academics/report-cards/${student.id}/coefficients`, token, {
    termId: term.id,
    subjectId: math.id,
    coefficient: 2,
  });
  report = res.data;
  check(
    'Coefficient modifiable directement sur le bulletin pour cet élève',
    res.status === 200 &&
      report.results.find((item) => item.subjectId === math.id).coefficient === 2 &&
      report.totalCoefficients === 2,
    JSON.stringify(res),
  );
  const overviewCheck = (await request('GET', '/academics/overview', token)).data;
  const mathCheck = overviewCheck.subjects.find((item) => item.id === math.id);
  check(
    'Le coefficient par défaut de la matière et de la classe reste inchangé',
    mathCheck.coefficient === math.coefficient &&
      mathCheck.coefficients.some((entry) => entry.classId === cp1.id && entry.coefficient === 4),
    JSON.stringify(mathCheck.coefficients),
  );

  await request('POST', '/academics/grades', token, {
    classId: cp1.id,
    subjectId: francais.id,
    termId: term.id,
    entries: [{ studentId: student.id, type: 'composition', score: 10 }],
  });
  report = (await request('GET', `/academics/report-cards/${student.id}?termId=${term.id}`, token)).data;
  check(
    'Moyenne générale pondérée calculée dès que les notes sont complètes',
    report.complete === true &&
      report.missingSubjects === 0 &&
      report.totalCoefficients === 4 &&
      report.average.toFixed(2) === '11.67',
    JSON.stringify({ avg: report.average, coef: report.totalCoefficients, complete: report.complete }),
  );

  res = await request('POST', `/academics/report-cards/${student.id}/validate`, token, { termId: term.id });
  const validationSnapshot = res.data;
  check(
    'Validation fige le coefficient local et la moyenne du bulletin',
    res.status === 201 &&
      validationSnapshot.data.results.find((item) => item.subjectId === math.id).coefficient === 2 &&
      validationSnapshot.data.average.toFixed(2) === '11.67',
    JSON.stringify(res),
  );
  res = await request('PUT', `/academics/report-cards/${student.id}/coefficients`, token, {
    termId: term.id,
    subjectId: math.id,
    coefficient: 3,
  });
  check('Modification après validation refusée sans motif', res.status === 400 && String(res.data?.message).includes('motif'), JSON.stringify(res));
  res = await request('PUT', `/academics/report-cards/${student.id}/coefficients`, token, {
    termId: term.id,
    subjectId: math.id,
    coefficient: 3,
    reason: 'Correction après conseil de classe',
  });
  check('Modification après validation autorisée avec motif', res.status === 200 && res.data.results.find((item) => item.subjectId === math.id).coefficient === 3, JSON.stringify(res));
  const snapshots = (await request('GET', `/academics/report-card-snapshots?studentId=${student.id}&termId=${term.id}`, token)).data;
  const frozen = snapshots.find((item) => item.id === validationSnapshot.id);
  check(
    'Le bulletin validé conserve le coefficient et la moyenne historiques',
    frozen?.data.results.find((item) => item.subjectId === math.id).coefficient === 2 &&
      frozen?.data.average.toFixed(2) === '11.67',
    JSON.stringify(frozen && frozen.data.average),
  );
  res = await request('POST', `/academics/report-card-snapshots/${validationSnapshot.id}/publish`, token);
  check('Publication du bulletin validé', res.status === 200 && Boolean(res.data?.publishedAt), JSON.stringify(res));

  console.log('\n== Paiements MTN / Airtel et justificatif automatique ==');
  const account = (await request('GET', `/finance/students/${student.id}/account?academicYearId=${year.id}`, token)).data;
  check('Frais classe appliqués : inscription + écolage', account.summary.invoiced === 190000 && account.summary.balance === 190000, JSON.stringify(account.summary));

  res = await request('POST', '/finance/payments', token, {
    studentId: student.id,
    amount: 40000,
    method: 'mtn_momo',
    feeKind: 'scolarite',
    transactionRef: 'MTN-001',
  });
  const firstPayment = res.data;
  check(
    'Paiement MTN Mobile Money enregistré comme paiement partiel',
    res.status === 201 &&
      firstPayment.method === 'mtn_momo' &&
      firstPayment.methodLabel === 'MTN Mobile Money' &&
      firstPayment.paidBefore === 0 &&
      firstPayment.remainingBalance === 150000 &&
      firstPayment.impact?.newBalance === 150000 &&
      Boolean(firstPayment.receiptNumber),
    JSON.stringify(res),
  );

  res = await request('POST', '/finance/payments', token, {
    studentId: student.id,
    amount: 10000,
    method: 'airtel_money',
    feeKind: 'inscription',
    transactionRef: 'AIRTEL-001',
  });
  const secondPayment = res.data;
  check(
    'Paiement Airtel Money : déjà payé avant et nouveau solde corrects',
    res.status === 201 &&
      secondPayment.method === 'airtel_money' &&
      secondPayment.methodLabel === 'Airtel Money' &&
      secondPayment.paidBefore === 40000 &&
      secondPayment.remainingBalance === 140000 &&
      secondPayment.totalDue === 190000,
    JSON.stringify(res),
  );
  const receipt = await request('GET', `/finance/receipts/${secondPayment.id}`, token);
  check(
    'Justificatif serveur complet (référence, déjà payé avant, solde restant)',
    receipt.status === 200 &&
      receipt.data.payment.receiptNumber === secondPayment.receiptNumber &&
      receipt.data.paidBefore === 40000 &&
      receipt.data.remainingBalance === 140000 &&
      receipt.data.totalDue === 190000 &&
      receipt.data.allocations.length === 1,
    JSON.stringify(receipt.data && {
      receipt: receipt.data.payment?.receiptNumber,
      paidBefore: receipt.data.paidBefore,
      remaining: receipt.data.remainingBalance,
    }),
  );

  console.log(`\nRésultat : ${passed} test(s) réussi(s), ${failures} échec(s).`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
