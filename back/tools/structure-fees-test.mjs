// Tests d'intégration : structure scolaire, niveaux prédéfinis, frais de classe,
// application automatique inscription/réinscription, soldes séparés et historique.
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

async function main() {
  console.log('== Initialisation établissement ==');
  const superToken = await login('admin', 'admin123');
  const stamp = Date.now();
  const school = await request('POST', '/schools', superToken, {
    name: `École Structure ${stamp}`,
    code: `EST${String(stamp).slice(-5)}`,
    city: 'Cotonou',
    admin: { name: 'Directeur Structure', username: `str${stamp}`, email: `str${stamp}@audit.local`, password: 'AdminPass123' },
  });
  check('Établissement créé', school.status === 201, JSON.stringify(school));
  const token = await login(`str${stamp}`, 'AdminPass123');
  const overview = (await request('GET', '/academics/overview', token)).data;
  const year = overview.years.find((item) => item.isActive) ?? overview.years[0];
  const levelCP1 = overview.levels.find((level) => level.name === 'CP1');
  const levelCM2 = overview.levels.find((level) => level.name === 'CM2');

  console.log('\n== Niveaux prédéfinis et activation ==');
  check(
    'Niveaux prédéfinis chargés (Maternelle, Primaire, Collège, Lycée)',
    ['Petite Section', 'CP1', '6ème', 'Terminale'].every((name) => overview.levels.some((level) => level.name === name)) &&
      ['maternelle', 'primaire', 'college', 'lycee'].every((cycle) => overview.levels.some((level) => level.cycle === cycle)),
  );
  check('Niveaux actifs par défaut', overview.levels.every((level) => level.active !== false));
  const createLevel = await request('POST', '/academics/levels', token, { name: 'Niveau libre', cycle: 'primaire' });
  check('Création libre d’un niveau refusée', createLevel.status === 403, JSON.stringify(createLevel));
  const disable = await request('PUT', `/academics/levels/${levelCM2.id}`, token, { active: false });
  check('Niveau désactivé', disable.status === 200 && disable.data.active === false, JSON.stringify(disable));
  const classOnDisabled = await request('POST', '/academics/classes', token, {
    name: 'CM2 Test Désactivé',
    levelId: levelCM2.id,
    academicYearId: year.id,
    registrationFee: 10000,
    reRegistrationFee: 5000,
    tuitionFee: 180000,
  });
  check('Classe refusée sur niveau désactivé', classOnDisabled.status === 400, JSON.stringify(classOnDisabled));
  const reactivate = await request('PUT', `/academics/levels/${levelCM2.id}`, token, { active: true });
  check('Niveau réactivé', reactivate.status === 200 && reactivate.data.active === true);

  console.log('\n== Création de classe et paramétrage des frais ==');
  const classRes = await request('POST', '/academics/classes', token, {
    name: 'CP1',
    levelId: levelCP1.id,
    academicYearId: year.id,
    registrationFee: 10000,
    reRegistrationFee: 5000,
    tuitionFee: 180000,
  });
  const cp1 = classRes.data;
  check(
    'Classe CP1 créée avec ses trois frais',
    classRes.status === 201 &&
      cp1.registrationFee === 10000 &&
      cp1.reRegistrationFee === 5000 &&
      cp1.tuitionFee === 180000 &&
      cp1.active === true,
    JSON.stringify(classRes),
  );
  const fees = (await request('GET', `/finance/fees?academicYearId=${year.id}&classId=${cp1.id}`, token)).data;
  const feeByKind = (kind) => fees.find((fee) => fee.feeKind === kind);
  check(
    'Trois tarifs de classe synchronisés',
    fees.length === 3 &&
      feeByKind('inscription')?.amount === 10000 &&
      feeByKind('reinscription')?.amount === 5000 &&
      feeByKind('scolarite')?.amount === 180000,
    JSON.stringify(fees),
  );

  console.log('\n== Aperçu et inscription automatique ==');
  const preview = await request(
    'GET',
    `/finance/enrollment-preview?classId=${cp1.id}&academicYearId=${year.id}&enrollmentKind=inscription`,
    token,
  );
  check(
    'Aperçu inscription : inscription 10 000 + scolarité 180 000, sans réinscription',
    preview.status === 200 &&
      preview.data.kindTotals.inscription === 10000 &&
      preview.data.kindTotals.scolarite === 180000 &&
      preview.data.kindTotals.reinscription === 0 &&
      !preview.data.items.some((item) => item.feeKind === 'reinscription'),
    JSON.stringify(preview.data),
  );

  const studentRes = await request('POST', '/students', token, {
    firstName: 'Awa',
    lastName: 'Structure',
    gender: 'F',
    birthDate: '2014-05-12',
    birthPlace: 'Cotonou',
    classId: cp1.id,
    parentName: 'M. Structure',
    parentPhone: '+22997000111',
    enrollment: {
      academicYearId: year.id,
      initialPayment: { amount: 40000, method: 'espece', feeKind: 'scolarite' },
      plan: {
        label: 'Plan scolarité CP1',
        installments: [
          { amount: 40000, dueDate: year.endDate },
          { amount: 50000, dueDate: year.endDate },
          { amount: 50000, dueDate: year.endDate },
        ],
      },
    },
  });
  const student = studentRes.data;
  check('Élève inscrit avec échéancier', studentRes.status === 201 && Boolean(student?.id), JSON.stringify(studentRes));
  let account = (await request('GET', `/finance/students/${student.id}/account?academicYearId=${year.id}`, token)).data;
  check(
    'Inscription auto : frais inscription + scolarité facturés, pas de réinscription',
    account.invoices.some((row) => row.invoice.feeKind === 'inscription') &&
      account.invoices.some((row) => row.invoice.feeKind === 'scolarite') &&
      !account.invoices.some((row) => row.invoice.feeKind === 'reinscription'),
    JSON.stringify(account.invoices.map((row) => [row.invoice.label, row.invoice.feeKind])),
  );
  check(
    'Versement 40 000 affecté à la scolarité : solde scolarité 140 000, inscription 10 000 à part',
    account.summary.byKind.scolarite.paid === 40000 &&
      account.summary.byKind.scolarite.balance === 140000 &&
      account.summary.byKind.inscription.balance === 10000 &&
      account.summary.paid === 40000 &&
      account.summary.balance === 150000,
    JSON.stringify(account.summary),
  );
  check(
    'Échéancier porte sur les 140 000 de scolarité restants',
    account.plans.length === 1 && account.plans[0].totalAmount === 140000 && account.installments.length === 3,
    JSON.stringify({ plans: account.plans, installments: account.installments }),
  );

  console.log('\n== Nouvelle année : reprise des classes et tarifs modifiés ==');
  const newYearRes = await request('POST', '/academics/years', token, {
    name: `2099-${String(stamp).slice(-4)}`,
    startDate: '2099-09-01',
    endDate: '2100-06-30',
    isActive: false,
    copyFromYearId: year.id,
  });
  const newYear = newYearRes.data;
  check('Nouvelle année créée avec reprise des classes', newYearRes.status === 201 && newYear.copiedClasses >= 1, JSON.stringify(newYearRes));
  const newClasses = (await request('GET', `/academics/classes`, token)).data.filter((item) => item.academicYearId === newYear.id);
  const cp1New = newClasses.find((item) => item.name === 'CP1');
  check(
    'Classe reprise avec les tarifs de l’année précédente',
    Boolean(cp1New) && cp1New.tuitionFee === 180000 && cp1New.registrationFee === 10000 && cp1New.reRegistrationFee === 5000,
    JSON.stringify(cp1New),
  );
  const updateNew = await request('PUT', `/academics/classes/${cp1New.id}`, token, { tuitionFee: 195000 });
  check('Tarif de la nouvelle année modifié', updateNew.status === 200 && updateNew.data.tuitionFee === 195000, JSON.stringify(updateNew));
  const oldClass = (await request('GET', '/academics/classes', token)).data.find((item) => item.id === cp1.id);
  check('Tarif de l’ancienne année inchangé', oldClass.tuitionFee === 180000);
  account = (await request('GET', `/finance/students/${student.id}/account?academicYearId=${year.id}`, token)).data;
  check(
    'Ancienne facture de scolarité toujours à 180 000',
    account.summary.byKind.scolarite.invoiced === 180000 && account.summary.balance === 150000,
    JSON.stringify(account.summary),
  );

  console.log('\n== Réinscription automatique ==');
  const reEnroll = await request('POST', `/students/${student.id}/re-enroll`, token, {
    academicYearId: newYear.id,
    classId: cp1New.id,
  });
  check('Réinscription effectuée', reEnroll.status === 200 && reEnroll.data.invoices >= 2, JSON.stringify(reEnroll));
  const newAccount = (await request('GET', `/finance/students/${student.id}/account?academicYearId=${newYear.id}`, token)).data;
  check(
    'Réinscription auto : frais de réinscription 5 000 + scolarité 195 000, pas d’inscription',
    newAccount.summary.byKind.reinscription.invoiced === 5000 &&
      newAccount.summary.byKind.scolarite.invoiced === 195000 &&
      newAccount.summary.byKind.inscription.invoiced === 0,
    JSON.stringify(newAccount.summary.byKind),
  );

  console.log('\n== Ajustement exceptionnel justifié et historisé ==');
  const studentFees = (await request('GET', `/finance/student-fees?studentId=${student.id}&academicYearId=${newYear.id}`, token)).data;
  const tuitionStudentFee = studentFees.find((fee) => fee.feeKind === 'scolarite');
  const noReason = await request('PUT', `/finance/student-fees/${tuitionStudentFee.id}`, token, { amount: 190000, applyToUnpaid: true });
  check('Ajustement sans justification refusé', noReason.status === 400, JSON.stringify(noReason));
  const withReason = await request('PUT', `/finance/student-fees/${tuitionStudentFee.id}`, token, {
    amount: 190000,
    applyToUnpaid: true,
    reason: 'Décision du conseil de direction',
  });
  check(
    'Ajustement justifié accepté et historisé',
    withReason.status === 200 &&
      withReason.data.fee.amount === 190000 &&
      withReason.data.fee.originalAmount === 195000 &&
      withReason.data.fee.overrideHistory?.length === 1 &&
      withReason.data.fee.overrideReason === 'Décision du conseil de direction',
    JSON.stringify(withReason),
  );
  const adjustedAccount = (await request('GET', `/finance/students/${student.id}/account?academicYearId=${newYear.id}`, token)).data;
  check(
    'Factures impayées ajustées à 190 000',
    adjustedAccount.summary.byKind.scolarite.invoiced === 190000,
    JSON.stringify(adjustedAccount.summary.byKind),
  );
  const activities = (await request('GET', `/finance/activities?studentId=${student.id}`, token)).data;
  check('Journal financier contient l’ajustement', activities.some((item) => item.type === 'ajustement' && item.description.includes('conseil de direction')));

  console.log('\n== Archivage sans suppression ==');
  const archiveClass = await request('POST', '/academics/classes', token, {
    name: 'CP2 À archiver',
    levelId: levelCP1.id,
    academicYearId: year.id,
    registrationFee: 10000,
    reRegistrationFee: 5000,
    tuitionFee: 190000,
  });
  const archiveId = archiveClass.data.id;
  const del = await request('DELETE', `/academics/classes/${archiveId}`, token);
  check('Archivage de la classe effectué', del.status === 204, JSON.stringify(del));
  const afterArchive = (await request('GET', '/academics/classes', token)).data.find((item) => item.id === archiveId);
  check(
    'Classe archivée conservée et marquée inactive',
    Boolean(afterArchive) && afterArchive.active === false && Boolean(afterArchive.archivedAt),
    JSON.stringify(afterArchive),
  );
  const enrolledInArchived = await request('POST', '/students', token, {
    firstName: 'Refus',
    lastName: 'Archive',
    gender: 'M',
    birthDate: '2014-01-01',
    classId: archiveId,
  });
  check('Inscription refusée dans classe archivée', enrolledInArchived.status === 400, JSON.stringify(enrolledInArchived));

  console.log(`\nRésultat : ${passed} réussis, ${failures} échec(s).`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
