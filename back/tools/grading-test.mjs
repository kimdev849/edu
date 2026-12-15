// Tests d'intégration du module notes & bulletins (serveur isolé, SQLite).
const BASE = process.env.TEST_API ?? 'http://localhost:3999/api';
let failures = 0;
let passed = 0;
let lastResponse = null;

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
  lastResponse = { status: response.status, data };
  return lastResponse;
}

async function login(username, password) {
  const res = await request('POST', '/auth/login', null, { username, password });
  if (res.status !== 200 || !res.data?.token) {
    throw new Error(`Connexion impossible pour ${username}: ${JSON.stringify(res)}`);
  }
  return res.data.token;
}

function studentPayload(firstName, lastName, classId, birthDate = '2014-05-12') {
  return { firstName, lastName, gender: 'M', birthDate, birthPlace: 'Cotonou', classId };
}

async function main() {
  console.log('== Connexion et création de l’établissement ==');
  const superToken = await login('admin', 'admin123');
  const school = await request('POST', '/schools', superToken, {
    name: 'École Audit Notes',
    code: 'EAN',
    city: 'Cotonou',
    admin: { name: 'Directeur Audit', username: 'directeur', email: 'directeur@audit.local', password: 'AdminPass123' },
  });
  check('Établissement créé', school.status === 201, JSON.stringify(school));
  const adminToken = await login('directeur', 'AdminPass123');

  const overviewRes = await request('GET', '/academics/overview', adminToken);
  const overview = overviewRes.data;
  const levelByName = (name) => overview.levels.find((level) => level.name === name);
  const classOf = (levelName) => overview.classes.find((item) => item.levelId === levelByName(levelName).id);
  const subjectByName = (name) => overview.subjects.find((subject) => subject.name === name);
  const termByName = (name) => overview.terms.find((term) => term.name === name);

  check('Niveaux par défaut chargés', ['CP1', 'CM2', '6ème', '2nde', 'Terminale'].every((name) => levelByName(name)));
  check('Types d’évaluations par défaut', overview.evaluationTypes.length >= 3);
  check('Coefficients par défaut non vides', overview.subjects.every((subject) => subject.coefficient > 0));

  const primaireTerms = overview.terms.filter((term) => term.kind === 'mois' && term.cycle === 'primaire');
  check('10 périodes mensuelles du primaire créées', primaireTerms.length === 10, `got ${primaireTerms.length}`);
  const septembre = termByName('Septembre');
  const trimestre1 = termByName('Trimestre 1');
  check('Trimestres historiques conservés', Boolean(trimestre1));

  // -------------------------------------------------------------------------
  console.log('\n== Primaire : composition mensuelle ==');
  const cm2Class = classOf('CM2');
  const math = subjectByName('Mathématiques');
  const francais = subjectByName('Français');
  const anglais = subjectByName('Anglais');
  check('Matière mathématique présente', Boolean(math && francais));

  const p1 = (await request('POST', '/students', adminToken, studentPayload('Awa', 'Primaire', cm2Class.id))).data;
  const p2 = (await request('POST', '/students', adminToken, studentPayload('Kofi', 'Zeroprimaire', cm2Class.id))).data;
  const p3 = (await request('POST', '/students', adminToken, studentPayload('Sena', 'Sansnote', cm2Class.id))).data;
  check('Élèves primaire créés', Boolean(p1?.id && p2?.id && p3?.id));

  let res = await request('POST', '/academics/grades', adminToken, {
    classId: cm2Class.id,
    subjectId: math.id,
    termId: septembre.id,
    entries: [
      { studentId: p1.id, type: 'composition', score: 14 },
      { studentId: p2.id, type: 'composition', score: 0 },
    ],
  });
  check('Composition mensuelle enregistrée', res.status === 200 && res.data === 2, JSON.stringify(res));

  let report = (await request('GET', `/academics/report-cards/${p1.id}?termId=${septembre.id}`, adminToken)).data;
  check('Bulletin primaire utilise la période mensuelle', report.term.id === septembre.id && report.cycle === 'primaire');
  check('Moyenne matière correcte (14)', report.results.find((r) => r.subjectId === math.id).average.toFixed(2) === '14.00');
  check('Matières sans note à null (pas 0)', report.results.filter((r) => r.subjectId !== math.id).every((r) => r.average === null && !r.hasGrades));
  check('Moyenne générale = moyenne de la matière notée', report.average.toFixed(2) === '14.00' && report.hasGrades);
  check('Appréciation positive cohérente', !report.teacherComment.toLowerCase().includes('insuffisant'));

  const zeroReport = (await request('GET', `/academics/report-cards/${p2.id}?termId=${septembre.id}`, adminToken)).data;
  check('Note 0/20 est une vraie note (hasGrades)', zeroReport.hasGrades && zeroReport.average === 0);
  check('Appréciation négative seulement pour un vrai 0', zeroReport.teacherComment.toLowerCase().includes('insuffisant'));

  const noGradeReport = (await request('GET', `/academics/report-cards/${p3.id}?termId=${septembre.id}`, adminToken)).data;
  check('Élève sans note : Non évalué', noGradeReport.hasGrades === false && noGradeReport.mention === 'Non évalué');
  check('Élève sans note : pas de résultats insuffisants', noGradeReport.teacherComment.includes('Non évalué') && !noGradeReport.teacherComment.toLowerCase().includes('insuffisant') && noGradeReport.decision === 'Non évalué');

  let ranking = (await request('GET', `/academics/rankings?classId=${cm2Class.id}&termId=${septembre.id}`, adminToken)).data;
  check('Classement : élève sans note exclu', ranking.length === 2 && !ranking.some((row) => row.student.id === p3.id));
  check('Classement : 0/20 reste classé', ranking.some((row) => row.student.id === p2.id));

  res = await request('POST', '/academics/grades', adminToken, {
    classId: cm2Class.id,
    subjectId: math.id,
    termId: septembre.id,
    entries: [{ studentId: p1.id, type: 'composition', score: 16 }],
  });
  report = (await request('GET', `/academics/report-cards/${p1.id}?termId=${septembre.id}`, adminToken)).data;
  check('Modification d’une note existante', res.status === 200 && report.average.toFixed(2) === '16.00');

  res = await request('POST', '/academics/grades', adminToken, {
    classId: cm2Class.id,
    subjectId: math.id,
    termId: septembre.id,
    entries: [{ studentId: p1.id, type: 'composition', score: 25 }],
  });
  check('Note hors barème refusée', res.status === 400 && String(res.data?.message).includes('entre 0 et 20'), JSON.stringify(res));

  // -------------------------------------------------------------------------
  console.log('\n== Collège : évaluations multiples et pondérations ==');
  const sixieme = classOf('6ème');
  const c1 = (await request('POST', '/students', adminToken, studentPayload('Marius', 'College', sixieme.id))).data;
  const c2 = (await request('POST', '/students', adminToken, studentPayload('Nadia', 'College', sixieme.id))).data;
  check('Élèves collège créés', Boolean(c1?.id && c2?.id));

  res = await request('POST', '/academics/grades', adminToken, {
    classId: sixieme.id,
    subjectId: math.id,
    termId: trimestre1.id,
    entries: [
      { studentId: c1.id, type: 'devoir', score: 10 },
      { studentId: c1.id, type: 'interrogation', score: 12 },
      { studentId: c1.id, type: 'composition', score: 8 },
    ],
  });
  check('Trois évaluations enregistrées', res.status === 200 && res.data === 3, JSON.stringify(res));
  report = (await request('GET', `/academics/report-cards/${c1.id}?termId=${trimestre1.id}`, adminToken)).data;
  let mathResult = report.results.find((r) => r.subjectId === math.id);
  check('Pondération devoir×1, interro×1, composition×2', mathResult.average.toFixed(2) === '9.50', `got ${mathResult.average}`);
  check('Les trois évaluations figurent au bulletin', mathResult.evaluations.filter((e) => e.score !== null).length === 3);
  check('Matière sans note au collège = Non évalué', report.results.find((r) => r.subjectId === anglais.id).average === null);

  await request('POST', '/academics/grades', adminToken, {
    classId: sixieme.id,
    subjectId: math.id,
    termId: trimestre1.id,
    entries: [{ studentId: c1.id, type: 'devoir', score: 14 }],
  });
  await request('POST', '/academics/grades', adminToken, {
    classId: sixieme.id,
    subjectId: francais.id,
    termId: trimestre1.id,
    entries: [{ studentId: c1.id, type: 'composition', score: 12 }],
  });
  report = (await request('GET', `/academics/report-cards/${c1.id}?termId=${trimestre1.id}`, adminToken)).data;
  mathResult = report.results.find((r) => r.subjectId === math.id);
  check('Modification du devoir recalcule la moyenne', mathResult.average.toFixed(2) === '10.50', `got ${mathResult.average}`);
  check('Moyenne générale pondérée par coefficients (Math 3, Français 3)', report.average.toFixed(2) === '11.25', `got ${report.average}`);
  check('Total coefficients = 6', report.totalCoefficients === 6);

  // -------------------------------------------------------------------------
  console.log('\n== Lycée : séries et coefficients différents ==');
  const secondeLevel = levelByName('2nde');
  const lyceeLevelIds = ['2nde', '1ère', 'Terminale'].map((name) => levelByName(name).id);
  const serieA = (await request('POST', '/academics/series', adminToken, { name: 'A', levelIds: lyceeLevelIds })).data;
  let serieC = (await request('POST', '/academics/series', adminToken, { name: 'C', levelIds: lyceeLevelIds })).data;
  check('Séries A et C créées', Boolean(serieA?.id && serieC?.id));

  // La classe 2nde A existante reçoit la série A ; on crée 2nde C avec la série C.
  const secondeA = classOf('2nde');
  await request('PUT', `/academics/classes/${secondeA.id}`, adminToken, { serieId: serieA.id });
  const secondeC = (await request('POST', '/academics/classes', adminToken, {
    name: '2nde C Audit',
    levelId: secondeLevel.id,
    academicYearId: secondeA.academicYearId,
    serieId: serieC.id,
  })).data;
  check('Classe de série C créée', Boolean(secondeC?.id));

  res = await request('PUT', `/academics/subjects/${math.id}`, adminToken, {
    coefficients: [
      { levelId: secondeLevel.id, serieId: null, coefficient: 4 },
      { levelId: secondeLevel.id, serieId: serieC.id, coefficient: 6 },
    ],
  });
  check('Coefficients par niveau et série enregistrés', res.status === 200 && res.data.coefficients.length === 2, JSON.stringify(res));

  const lA = (await request('POST', '/students', adminToken, studentPayload('Aline', 'SerieA', secondeA.id, '2008-03-04'))).data;
  const lC = (await request('POST', '/students', adminToken, studentPayload('Carl', 'SerieC', secondeC.id, '2008-07-09'))).data;
  for (const [student, classId] of [[lA, secondeA.id], [lC, secondeC.id]]) {
    await request('POST', '/academics/grades', adminToken, {
      classId,
      subjectId: math.id,
      termId: trimestre1.id,
      entries: [{ studentId: student.id, type: 'composition', score: 10 }],
    });
    await request('POST', '/academics/grades', adminToken, {
      classId,
      subjectId: francais.id,
      termId: trimestre1.id,
      entries: [{ studentId: student.id, type: 'composition', score: 12 }],
    });
  }
  const reportA = (await request('GET', `/academics/report-cards/${lA.id}?termId=${trimestre1.id}`, adminToken)).data;
  const reportC = (await request('GET', `/academics/report-cards/${lC.id}?termId=${trimestre1.id}`, adminToken)).data;
  check('Série A : Math coef 4', reportA.results.find((r) => r.subjectId === math.id).coefficient === 4);
  check('Série C : Math coef 6', reportC.results.find((r) => r.subjectId === math.id).coefficient === 6);
  check('Moyennes générales différentes selon la série', reportA.average.toFixed(2) !== reportC.average.toFixed(2));
  check('Série renseignée sur le bulletin', reportC.serie?.name === 'C' && reportA.serie?.name === 'A');

  // -------------------------------------------------------------------------
  console.log('\n== Dispenses ==');
  await request('POST', '/academics/grades', adminToken, {
    classId: sixieme.id,
    subjectId: francais.id,
    termId: trimestre1.id,
    entries: [{ studentId: c1.id, type: 'composition', score: null }],
  });
  await request('POST', '/academics/grades', adminToken, {
    classId: sixieme.id,
    subjectId: francais.id,
    termId: trimestre1.id,
    entries: [{ studentId: c1.id, type: 'composition', score: 12 }],
  });
  res = await request('POST', '/academics/grade-exemptions', adminToken, {
    studentId: c1.id,
    subjectId: francais.id,
    termId: trimestre1.id,
    exempted: true,
    reason: 'Dispense de langue',
  });
  check('Dispense accordée', res.status === 200 && res.data.exempted === true);
  report = (await request('GET', `/academics/report-cards/${c1.id}?termId=${trimestre1.id}`, adminToken)).data;
  const frResult = report.results.find((r) => r.subjectId === francais.id);
  check('Matière dispensée exclue de la moyenne', frResult.exempted && frResult.average === null && report.totalCoefficients === 3 && report.average.toFixed(2) === '10.50');
  await request('POST', '/academics/grade-exemptions', adminToken, {
    studentId: c1.id,
    subjectId: francais.id,
    termId: trimestre1.id,
    exempted: false,
  });
  report = (await request('GET', `/academics/report-cards/${c1.id}?termId=${trimestre1.id}`, adminToken)).data;
  check('Retrait de la dispense rétablit la moyenne', report.totalCoefficients === 6 && report.average.toFixed(2) === '11.25');

  // -------------------------------------------------------------------------
  console.log('\n== Bulletins de classe, validation et conservation ==');
  res = await request('GET', `/academics/report-cards?classId=${sixieme.id}&termId=${trimestre1.id}`, adminToken);
  check('Génération des bulletins de toute une classe', res.status === 200 && Array.isArray(res.data) && res.data.length === 2, `len ${res.data?.length}`);

  res = await request('POST', `/academics/report-cards/${c1.id}/validate`, adminToken, { termId: trimestre1.id });
  check('Validation d’un bulletin individuel', res.status === 201 && res.data?.reason === 'validation');
  const beforeCoef = res.data?.data.results.find((r) => r.subjectId === math.id).coefficient;
  const coachBefore = report.average.toFixed(2);

  // Modification ultérieure du coefficient de Mathématiques (niveau 6ème).
  await request('PUT', `/academics/subjects/${math.id}`, adminToken, {
    coefficient: 9,
    coefficients: [
      { levelId: secondeLevel.id, serieId: null, coefficient: 4 },
      { levelId: secondeLevel.id, serieId: serieC.id, coefficient: 6 },
    ],
  });
  const snapshots = (await request('GET', `/academics/report-card-snapshots?studentId=${c1.id}`, adminToken)).data;
  const archived = snapshots.find((snapshot) => snapshot.reason === 'validation');
  check('Ancien bulletin conservé après modification des coefficients', Boolean(archived) && archived.data.results.find((r) => r.subjectId === math.id).coefficient === beforeCoef);
  check('Ancienne moyenne conservée', archived.data.average.toFixed(2) === coachBefore);
  report = (await request('GET', `/academics/report-cards/${c1.id}?termId=${trimestre1.id}`, adminToken)).data;
  check('Nouveau calcul utilise le nouveau coefficient', report.results.find((r) => r.subjectId === math.id).coefficient === 9);

  // -------------------------------------------------------------------------
  console.log('\n== Clôture et réouverture d’une période ==');
  res = await request('POST', `/academics/terms/${trimestre1.id}/close`, adminToken);
  check('Clôture de période + archivage', res.status === 200 && res.data.snapshots >= 2, JSON.stringify(res));
  res = await request('POST', '/academics/grades', adminToken, {
    classId: sixieme.id,
    subjectId: math.id,
    termId: trimestre1.id,
    entries: [{ studentId: c1.id, type: 'devoir', score: 11 }],
  });
  check('Saisie refusée sur période clôturée', res.status === 400 && String(res.data?.message).includes('clôturée'), JSON.stringify(res));
  res = await request('POST', `/academics/terms/${trimestre1.id}/reopen`, adminToken);
  check('Réouverture par l’administration', res.status === 200 && res.data.closed === false);
  res = await request('POST', '/academics/grades', adminToken, {
    classId: sixieme.id,
    subjectId: math.id,
    termId: trimestre1.id,
    entries: [{ studentId: c1.id, type: 'devoir', score: 11 }],
  });
  check('Saisie de nouveau autorisée après réouverture', res.status === 200);

  // -------------------------------------------------------------------------
  console.log('\n== Règles pédagogiques et permissions enseignant ==');
  res = await request('PUT', '/academics/grading-settings', adminToken, { showRanking: false, showClassAverage: false });
  check('Options de classement configurables', res.status === 200 && res.data.showRanking === false && res.data.showClassAverage === false);
  await request('PUT', '/academics/grading-settings', adminToken, { showRanking: true, showClassAverage: true });

  const staffMember = (await request('POST', '/staff', adminToken, {
    firstName: 'Paul',
    lastName: 'Enseignant',
    gender: 'M',
    role: 'teacher',
    classIds: [sixieme.id],
    subjectIds: [math.id],
  })).data;
  check('Enseignant créé', Boolean(staffMember?.id));
  const teacherAccount = (await request('POST', '/users', adminToken, {
    name: 'Paul Enseignant',
    username: 'profaudit',
    email: 'prof@audit.local',
    password: 'TeacherPass123',
    role: 'teacher',
    staffId: staffMember.id,
  }));
  check('Compte enseignant créé', teacherAccount.status === 201, JSON.stringify(teacherAccount));
  const teacherToken = await login('profaudit', 'TeacherPass123');

  const teacherOverview = (await request('GET', '/academics/overview', teacherToken)).data;
  check('Enseignant ne voit que sa classe affectée', teacherOverview.classes.length === 1 && teacherOverview.classes[0].id === sixieme.id);

  res = await request('POST', '/academics/grades', teacherToken, {
    classId: sixieme.id,
    subjectId: math.id,
    termId: trimestre1.id,
    entries: [{ studentId: c1.id, type: 'devoir', score: 13 }],
  });
  check('Enseignant saisit dans sa classe et sa matière', res.status === 200, JSON.stringify(res));

  res = await request('POST', '/academics/grades', teacherToken, {
    classId: sixieme.id,
    subjectId: francais.id,
    termId: trimestre1.id,
    entries: [{ studentId: c1.id, type: 'composition', score: 9 }],
  });
  check('Enseignant refusé sur une matière non affectée', res.status === 403, JSON.stringify(res));

  res = await request('POST', '/academics/grades', teacherToken, {
    classId: cm2Class.id,
    subjectId: math.id,
    termId: septembre.id,
    entries: [{ studentId: p1.id, type: 'composition', score: 9 }],
  });
  check('Enseignant refusé sur une classe non affectée', res.status === 403, JSON.stringify(res));

  res = await request('GET', `/academics/report-cards/${p1.id}?termId=${septembre.id}`, teacherToken);
  check('Enseignant ne consulte pas les bulletins d’une classe non affectée', res.status === 403);

  res = await request('PUT', '/academics/grading-settings', teacherToken, { showRanking: false });
  check('Enseignant ne modifie pas les règles pédagogiques', res.status === 403);

  res = await request('POST', `/academics/terms/${trimestre1.id}/close`, teacherToken);
  check('Enseignant ne clôture pas une période', res.status === 403);

  res = await request('GET', '/academics/grade-exemptions?classId=' + sixieme.id + '&termId=' + trimestre1.id, teacherToken);
  check('Enseignant consulte les dispenses de sa classe', res.status === 200);
  res = await request('GET', '/academics/grade-exemptions?classId=' + cm2Class.id, teacherToken);
  check('Enseignant refusé sur les dispenses d’une autre classe', res.status === 403);

  // -------------------------------------------------------------------------
  console.log('\n== Périodes personnalisées et moyenne annuelle ==');
  res = await request('POST', '/academics/terms', adminToken, {
    name: 'Semestre 1 Audit',
    academicYearId: trimestre1.academicYearId,
    startDate: '2026-09-01',
    endDate: '2027-01-31',
    kind: 'semestre',
    cycle: 'college',
    order: 50,
    weight: 2,
  });
  check('Période semestrielle personnalisée créée', res.status === 201 && res.data.kind === 'semestre' && res.data.cycle === 'college', JSON.stringify(res));
  report = (await request('GET', `/academics/report-cards/${c1.id}?termId=${trimestre1.id}`, adminToken)).data;
  check('Moyenne annuelle calculée', report.annual.periods.length >= 1 && (report.annual.average === null || report.annual.average >= 0));

  // -------------------------------------------------------------------------
  console.log('\n== Génération groupée et réouverture tracée des bulletins ==');
  res = await request('POST', '/academics/terms', adminToken, {
    name: 'Trimestre 2 Audit',
    academicYearId: trimestre1.academicYearId,
    startDate: '2027-01-04',
    endDate: '2027-03-31',
    kind: 'trimestre',
    cycle: 'college',
    order: 60,
    weight: 1,
  });
  check('Période de test créée', res.status === 201, JSON.stringify(res));
  const trimestre2 = res.data;

  res = await request('POST', '/academics/report-cards/generate', adminToken, {
    classId: sixieme.id,
    termId: trimestre2.id,
    studentIds: [c1.id, c2.id],
  });
  check(
    'Génération groupée de la classe',
    res.status === 201 && res.data.created === 2 && res.data.skipped === 0 && res.data.snapshots.every((s) => s.reason === 'generation'),
    JSON.stringify(res),
  );
  res = await request('POST', '/academics/report-cards/generate', adminToken, {
    classId: sixieme.id,
    termId: trimestre2.id,
    studentIds: [c1.id, c2.id],
  });
  check('Aucune double génération (doublons ignorés)', res.status === 201 && res.data.created === 0 && res.data.skipped === 2, JSON.stringify(res));

  res = await request('POST', `/academics/report-cards/generate`, teacherToken, {
    classId: sixieme.id,
    termId: trimestre2.id,
    studentIds: [c1.id],
  });
  check('Enseignant ne génère pas les bulletins de la classe', res.status === 403, JSON.stringify(res));

  const genSnapshots = (await request('GET', `/academics/report-card-snapshots?classId=${sixieme.id}&termId=${trimestre2.id}`, adminToken)).data;
  const genSnapshot = genSnapshots.find((s) => s.studentId === c1.id && s.reason === 'generation');
  check('Instantané généré retrouvé', Boolean(genSnapshot));
  res = await request('POST', `/academics/report-card-snapshots/${genSnapshot.id}/reopen`, adminToken, { reason: 'Correction de note test' });
  check('Réouverture tracée d’un bulletin généré', res.status === 200 && Boolean(res.data.reopenedAt) && res.data.reopenReason === 'Correction de note test' && snapshots.length >= 0, JSON.stringify(res));
  const afterReopen = (await request('GET', `/academics/report-card-snapshots?classId=${sixieme.id}&termId=${trimestre2.id}`, adminToken)).data;
  check('Ancien instantané conservé après réouverture', afterReopen.some((s) => s.id === genSnapshot.id && Boolean(s.reopenedAt)));
  res = await request('POST', `/academics/report-card-snapshots/${genSnapshot.id}/reopen`, adminToken, { reason: 'Deuxième essai' });
  check('Réouverture en double refusée', res.status === 400, JSON.stringify(res));
  res = await request('POST', '/academics/report-cards/generate', adminToken, {
    classId: sixieme.id,
    termId: trimestre2.id,
    studentIds: [c1.id],
  });
  check('Nouvelle génération possible après réouverture', res.status === 201 && res.data.created === 1, JSON.stringify(res));
  res = await request('POST', `/academics/report-card-snapshots/${genSnapshot.id}/reopen`, teacherToken, { reason: 'Tentative enseignant' });
  check('Enseignant ne rouvre pas un bulletin', res.status === 403, JSON.stringify(res));

  console.log(`\nRésultat : ${passed} test(s) réussi(s), ${failures} échec(s).`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
