import { Router } from 'express';
import type { Gender, Student, StudentStatus } from '../types';
import { getDb, saveDb } from '../db/store';
import { currentUser, requireAuth, requirePermission } from '../middleware/auth';
import { asyncHandler, assert, notFound } from '../middleware/http';
import { logActivity } from '../services/activity';
import { isFutureDate, isIsoDate, nextMatricule, normalize, todayIso, uid } from '../utils/format';
import { applyEnrollmentFinances, buildStudentAccount, enrollStudentFinances, runTransaction, type EnrollmentFinanceOptions } from '../utils/finance';

export const studentsRouter = Router();

studentsRouter.use(requireAuth);

function matchesFilters(
  student: Student,
  filters: { search?: string; classId?: string; status?: string; gender?: string },
): boolean {
  if (filters.classId && student.classId !== filters.classId) return false;
  if (filters.status && student.status !== filters.status) return false;
  if (filters.gender && student.gender !== filters.gender) return false;
  if (filters.search) {
    const haystack = normalize(
      `${student.firstName} ${student.lastName} ${student.matricule} ${student.parentName} ${student.parentPhone}`,
    );
    if (!haystack.includes(normalize(filters.search))) return false;
  }
  return true;
}

function defaultStudentFields() {
  return {
    gender: 'M' as Gender,
    birthDate: '',
    birthPlace: '',
    classId: null as string | null,
    status: 'actif' as StudentStatus,
    enrollmentDate: todayIso(),
    address: '',
    parentName: '',
    parentRelation: 'Tuteur',
    parentPhone: '',
    parentEmail: '',
    parentAddress: '',
    bloodType: 'Inconnu',
    allergies: '',
    notes: '',
  };
}

studentsRouter.get(
  '/',
  requirePermission('students.view'),
  asyncHandler(async (req, res) => {
    const filters = {
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      classId: typeof req.query.classId === 'string' ? req.query.classId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      gender: typeof req.query.gender === 'string' ? req.query.gender : undefined,
    };
    res.json(getDb().students.filter((student) => matchesFilters(student, filters)));
  }),
);

studentsRouter.post(
  '/import',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const rows = (req.body ?? {}).rows as Record<string, string>[] | undefined;
    assert(Array.isArray(rows), 400, 'Le tableau « rows » est obligatoire.');

    const db = getDb();
    const actor = currentUser(res).name;
    const activeYear = db.academicYears.find((year) => year.isActive) ?? db.academicYears[0];
    let generatedInvoices = 0;
    const classByName = new Map(db.classes.map((schoolClass) => [normalize(schoolClass.name), schoolClass]));
    let created = 0;
    let skipped = 0;

    rows.forEach((row) => {
      const firstName = row['prénom'] || row['prenom'] || row['firstname'] || '';
      const lastName = row['nom'] || row['lastname'] || '';
      const className = row['classe'] || row['class'] || '';
      if (!firstName || !lastName) {
        skipped += 1;
        return;
      }
      const schoolClass = classByName.get(normalize(className));
      const genderValue = (row['sexe'] || row['genre'] || 'M').toUpperCase();
      const gender: Gender = genderValue.startsWith('F') ? 'F' : 'M';
      const student: Student = {
        ...defaultStudentFields(),
        id: uid('std'),
        matricule: nextMatricule('ELV', db.students.map((item) => item.matricule)),
        firstName,
        lastName,
        gender,
        birthDate: row['date de naissance'] || row['naissance'] || '2012-01-01',
        birthPlace: row['lieu de naissance'] || 'Cotonou',
        classId: schoolClass?.id ?? null,
        address: row['adresse'] || '',
        parentName: row['parent'] || row['tuteur'] || '',
        parentRelation: row['relation'] || 'Tuteur',
        parentPhone: row['téléphone'] || row['telephone'] || row['phone'] || '',
        parentEmail: row['email'] || '',
        bloodType: row['groupe sanguin'] || 'Inconnu',
        notes: 'Importé depuis un fichier Excel',
        history: [],
        createdAt: new Date().toISOString(),
      };
      db.students.push(student);
      created += 1;
      if (activeYear) {
        generatedInvoices += enrollStudentFinances(db, student, activeYear.id, actor, 'inscription').invoices;
      }
    });

    logActivity(db, {
      type: 'student',
      title: 'Import d’élèves',
      description: `${created} élève(s) importé(s) depuis un fichier Excel — ${generatedInvoices} facture(s) générée(s)`,
      actor,
    });
    await saveDb(db);
    res.json({ created, skipped });
  }),
);

studentsRouter.get(
  '/:id',
  requirePermission('students.view'),
  asyncHandler(async (req, res) => {
    const student = getDb().students.find((item) => item.id === req.params.id);
    assert(student, 404, 'Élève introuvable.');
    res.json(student);
  }),
);

studentsRouter.post(
  '/',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const input = (req.body ?? {}) as Partial<Student> & {
      enrollment?: EnrollmentFinanceOptions & { academicYearId?: string };
    };
    const { enrollment, ...studentInput } = input;
    assert(
      typeof studentInput.firstName === 'string' && studentInput.firstName.trim(),
      400,
      'Le prénom est obligatoire.',
    );
    assert(typeof studentInput.lastName === 'string' && studentInput.lastName.trim(), 400, 'Le nom est obligatoire.');
    assert(studentInput.gender === 'M' || studentInput.gender === 'F', 400, 'Le sexe doit être « M » ou « F ».');
    assert(
      isIsoDate(studentInput.birthDate),
      400,
      'La date de naissance est obligatoire au format AAAA-MM-JJ.',
    );
    assert(!isFutureDate(studentInput.birthDate), 400, 'La date de naissance ne peut pas être dans le futur.');

    const db = getDb();
    const result = runTransaction(db, (draft) => {
      if (studentInput.classId) {
        const schoolClass = draft.classes.find((item) => item.id === studentInput.classId);
        assert(schoolClass, 400, 'Classe introuvable.');
        assert(schoolClass.active !== false, 400, 'Cette classe est inactive : sélectionnez une classe active.');
        const level = draft.levels.find((item) => item.id === schoolClass.levelId);
        assert(level && level.active !== false, 400, 'Le niveau de cette classe est désactivé pour l’établissement.');
      }
      const student: Student = {
        ...defaultStudentFields(),
        ...studentInput,
        id: uid('std'),
        matricule: nextMatricule('ELV', draft.students.map((item) => item.matricule)),
        firstName: studentInput.firstName as string,
        lastName: studentInput.lastName as string,
        gender: studentInput.gender as Gender,
        history: [],
        createdAt: new Date().toISOString(),
      };
      draft.students.unshift(student);
      const activeYear = draft.academicYears.find((year) => year.isActive) ?? draft.academicYears[0];
      const requestedYear = enrollment?.academicYearId;
      const year = requestedYear
        ? draft.academicYears.find((item) => item.id === requestedYear)
        : activeYear;
      assert(!requestedYear || year, 404, 'Année scolaire introuvable.');
      let finances = { fees: 0, invoices: 0, discounts: [] as unknown[], payment: null as unknown, plan: null as unknown };
      if (year) {
        const options: EnrollmentFinanceOptions = {
          enrollmentKind: 'inscription',
          initialPayment: enrollment?.initialPayment,
          discounts: enrollment?.discounts,
          plan: enrollment?.plan,
          overridePolicyReason: enrollment?.overridePolicyReason,
        };
        finances = applyEnrollmentFinances(draft, student, year.id, currentUser(res).name, options);
      }
      logActivity(draft, {
        type: 'student',
        title: 'Nouvelle inscription',
        description: `${student.firstName} ${student.lastName} (${student.matricule}) a été inscrit(e) — ${finances.invoices} facture(s) générée(s)`,
        actor: currentUser(res).name,
      });
      return { student, finances };
    });
    await saveDb(db);
    res.status(201).json({
      ...result.student,
      generatedInvoices: result.finances.invoices,
      enrollment: result.finances,
    });
  }),
);

studentsRouter.put(
  '/:id',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const index = db.students.findIndex((item) => item.id === req.params.id);
    assert(index !== -1, 404, 'Élève introuvable.');
    const input = (req.body ?? {}) as Partial<Student>;
    if (input.birthDate !== undefined) {
      assert(
        isIsoDate(input.birthDate),
        400,
        'La date de naissance est obligatoire au format AAAA-MM-JJ.',
      );
      assert(!isFutureDate(input.birthDate), 400, 'La date de naissance ne peut pas être dans le futur.');
    }
    const { id: _id, matricule: _matricule, createdAt: _createdAt, history: _history, ...updates } = input;
    void _id;
    void _matricule;
    void _createdAt;
    void _history;
    db.students[index] = { ...db.students[index], ...updates };
    await saveDb(db);
    res.json(db.students[index]);
  }),
);

studentsRouter.delete(
  '/:id',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const student = db.students.find((item) => item.id === req.params.id);
    assert(student, 404, 'Élève introuvable.');

    db.students = db.students.filter((item) => item.id !== student.id);
    db.grades = db.grades.filter((grade) => grade.studentId !== student.id);
    db.attendance = db.attendance.filter((record) => record.studentId !== student.id);
    db.discipline = db.discipline.filter((record) => record.studentId !== student.id);
    // Les factures, paiements, reçus, réductions et échéanciers sont conservés :
    // l'historique financier doit rester consultable après le départ de l'élève.

    logActivity(db, {
      type: 'student',
      title: 'Dossier supprimé',
      description: `Le dossier de ${student.firstName} ${student.lastName} a été supprimé — historique financier conservé`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.status(204).end();
  }),
);

studentsRouter.post(
  '/:id/transfer',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const { newClassId, previousClassName, yearName } = (req.body ?? {}) as {
      newClassId?: string;
      previousClassName?: string;
      yearName?: string;
    };
    assert(typeof newClassId === 'string' && newClassId, 400, 'La nouvelle classe est obligatoire.');

    const db = getDb();
    const student = db.students.find((item) => item.id === req.params.id);
    assert(student, 404, 'Élève introuvable.');
    assert(
      db.classes.some((schoolClass) => schoolClass.id === newClassId),
      400,
      'Classe de destination introuvable.',
    );

    const previousClass = db.classes.find((schoolClass) => schoolClass.id === student.classId);
    const activeYear = db.academicYears.find((year) => year.isActive);
    student.history.push({
      academicYear: yearName || activeYear?.name || '—',
      className: previousClassName || previousClass?.name || '—',
      average: null,
      decision: 'Transfert de classe',
    });
    student.classId = newClassId;

    logActivity(db, {
      type: 'student',
      title: 'Changement de classe',
      description: `${student.firstName} ${student.lastName} a été transféré(e) vers une nouvelle classe`,
      actor: currentUser(res).name,
    });
    await saveDb(db);
    res.json(student);
  }),
);

studentsRouter.get(
  '/:id/finance',
  requirePermission('finance.view'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    assert(db.students.some((item) => item.id === req.params.id), 404, 'Élève introuvable.');
    res.json(buildStudentAccount(db, req.params.id, typeof req.query.academicYearId === 'string' ? req.query.academicYearId : undefined));
  }),
);

studentsRouter.post(
  '/:id/re-enroll',
  requirePermission('students.manage'),
  asyncHandler(async (req, res) => {
    const input = (req.body ?? {}) as EnrollmentFinanceOptions & {
      academicYearId?: string;
      classId?: string;
    };
    assert(typeof input.academicYearId === 'string' && input.academicYearId, 400, 'L’année scolaire est obligatoire.');
    const db = getDb();
    const result = runTransaction(db, (draft) => {
      const student = draft.students.find((item) => item.id === req.params.id);
      assert(student, 404, 'Élève introuvable.');
      const year = draft.academicYears.find((item) => item.id === input.academicYearId);
      assert(year, 404, 'Année scolaire introuvable.');
      const previousClass = draft.classes.find((item) => item.id === student.classId);
      const nextClassId = input.classId ?? student.classId;
      if (nextClassId) {
        const nextClass = draft.classes.find((item) => item.id === nextClassId);
        assert(nextClass, 400, 'Classe de destination introuvable.');
        assert(nextClass.active !== false, 400, 'Cette classe est inactive : sélectionnez une classe active.');
        const level = draft.levels.find((item) => item.id === nextClass.levelId);
        assert(level && level.active !== false, 400, 'Le niveau de cette classe est désactivé pour l’établissement.');
      }

      student.history.push({
        academicYear: year.name,
        className: previousClass?.name ?? '—',
        average: null,
        decision: 'Réinscription',
      });
      student.classId = nextClassId ?? null;
      student.status = 'actif';
      if (!student.enrollmentDate) student.enrollmentDate = todayIso();

      const finances = applyEnrollmentFinances(draft, student, year.id, currentUser(res).name, {
        enrollmentKind: 'reinscription',
        initialPayment: input.initialPayment,
        discounts: input.discounts,
        plan: input.plan,
        overridePolicyReason: input.overridePolicyReason,
      });
      logActivity(draft, {
        type: 'student',
        title: 'Réinscription',
        description: `${student.firstName} ${student.lastName} réinscrit(e) en ${year.name} — ${finances.invoices} facture(s) générée(s) (réinscription et scolarité)`,
        actor: currentUser(res).name,
      });
      return { student, finances };
    });
    await saveDb(db);
    res.json({
      student: result.student,
      fees: result.finances.fees,
      invoices: result.finances.invoices,
      enrollment: result.finances,
    });
  }),
);
