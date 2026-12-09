import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, GraduationCap, UserRound, Users } from 'lucide-react';
import type { Gender, SchoolClass, Student, StudentStatus } from '@/types';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/hooks/useToast';
import { studentsService } from '@/services/students.service';
import { cn, isFutureDate, isIsoDate, todayIso } from '@/utils/format';

interface StudentFormModalProps {
  open: boolean;
  onClose: () => void;
  student: Student | null;
  classes: SchoolClass[];
  onSaved: () => void;
}

interface FormState {
  firstName: string;
  lastName: string;
  gender: Gender;
  birthDate: string;
  birthPlace: string;
  classId: string;
  status: StudentStatus;
  enrollmentDate: string;
  address: string;
  parentName: string;
  parentRelation: string;
  parentPhone: string;
  parentEmail: string;
  parentAddress: string;
  bloodType: string;
  allergies: string;
  notes: string;
}

const emptyForm: FormState = {
  firstName: '',
  lastName: '',
  gender: 'M',
  birthDate: '',
  birthPlace: '',
  classId: '',
  status: 'actif',
  enrollmentDate: todayIso(),
  address: '',
  parentName: '',
  parentRelation: 'Père',
  parentPhone: '',
  parentEmail: '',
  parentAddress: '',
  bloodType: 'Inconnu',
  allergies: '',
  notes: '',
};

const bloodTypes = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Inconnu'];

const steps = [
  {
    number: 1,
    title: 'Informations de l’élève',
    description: 'Identité, naissance et coordonnées.',
    icon: UserRound,
  },
  {
    number: 2,
    title: 'Parent ou responsable',
    description: 'La personne à contacter pour l’élève.',
    icon: Users,
  },
  {
    number: 3,
    title: 'Scolarité',
    description: 'Classe, statut et vérification finale.',
    icon: GraduationCap,
  },
];

export function StudentFormModal({ open, onClose, student, classes, onSaved }: StudentFormModalProps) {
  const toast = useToast();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(1);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setStep(1);
    if (student) {
      setForm({
        firstName: student.firstName,
        lastName: student.lastName,
        gender: student.gender,
        birthDate: student.birthDate,
        birthPlace: student.birthPlace,
        classId: student.classId ?? '',
        status: student.status,
        enrollmentDate: student.enrollmentDate,
        address: student.address,
        parentName: student.parentName,
        parentRelation: student.parentRelation,
        parentPhone: student.parentPhone,
        parentEmail: student.parentEmail,
        parentAddress: student.parentAddress,
        bloodType: student.bloodType,
        allergies: student.allergies,
        notes: student.notes,
      });
    } else {
      setForm(emptyForm);
    }
  }, [open, student]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  };

  const errorsFor = (target: number): Partial<Record<keyof FormState, string>> => {
    const next: Partial<Record<keyof FormState, string>> = {};
    if (target === 1) {
      if (!form.firstName.trim()) next.firstName = 'Le prénom est obligatoire.';
      if (!form.lastName.trim()) next.lastName = 'Le nom est obligatoire.';
      if (!form.birthDate) next.birthDate = 'La date de naissance est obligatoire.';
      else if (!isIsoDate(form.birthDate)) next.birthDate = 'Date de naissance invalide.';
      else if (isFutureDate(form.birthDate)) next.birthDate = 'La date de naissance ne peut pas être dans le futur.';
    }
    if (target === 2) {
      if (!form.parentName.trim()) next.parentName = 'Le nom du parent ou tuteur est obligatoire.';
      if (!form.parentPhone.trim()) next.parentPhone = 'Le téléphone du parent est obligatoire.';
      if (form.parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.parentEmail)) {
        next.parentEmail = 'Adresse e-mail invalide.';
      }
    }
    if (target === 3) {
      if (!form.classId) next.classId = 'Sélectionnez une classe.';
    }
    return next;
  };

  const validateStep = (target: number): boolean => {
    const next = errorsFor(target);
    setErrors((current) => ({ ...current, ...next }));
    return Object.keys(next).length === 0;
  };

  const validateAll = (): boolean => {
    const next = { ...errorsFor(1), ...errorsFor(2), ...errorsFor(3) };
    setErrors(next);
    if (Object.keys(next).length === 0) return true;
    if (next.firstName || next.lastName || next.birthDate) setStep(1);
    else if (next.parentName || next.parentPhone || next.parentEmail) setStep(2);
    else setStep(3);
    return false;
  };

  const goNext = () => {
    if (validateStep(step)) setStep((current) => Math.min(3, current + 1));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (step < 3) {
      goNext();
      return;
    }
    if (!validateAll()) return;
    setSaving(true);
    try {
      const payload = {
        ...form,
        classId: form.classId || null,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
      };
      if (student) {
        await studentsService.update(student.id, payload);
        toast.success('Le dossier de l’élève a été mis à jour.');
      } else {
        await studentsService.create(payload);
        toast.success('Nouvel élève inscrit avec succès.');
      }
      onSaved();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const selectedClass = classes.find((schoolClass) => schoolClass.id === form.classId);
  const fullName = `${form.firstName} ${form.lastName}`.trim() || 'Nouvel élève';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={student ? 'Modifier le dossier élève' : 'Inscrire un nouvel élève'}
      description={
        student
          ? `Matricule ${student.matricule} · avancez étape par étape pour vérifier les informations.`
          : 'Un parcours en trois étapes : l’élève, son responsable, puis sa scolarité.'
      }
      size="lg"
      footer={
        <>
          {step > 1 ? (
            <Button variant="ghost" icon={<ChevronLeft size={15} />} onClick={() => setStep((current) => current - 1)}>
              Précédent
            </Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              Annuler
            </Button>
          )}
          {step < 3 ? (
            <Button onClick={goNext}>
              Suivant <ChevronRight size={15} />
            </Button>
          ) : (
            <Button type="submit" form="student-form" loading={saving}>
              {student ? 'Enregistrer les modifications' : 'Inscrire l’élève'}
            </Button>
          )}
        </>
      }
    >
      <form id="student-form" onSubmit={handleSubmit} className="space-y-6" noValidate>
        <div>
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-500">
              Étape {step} sur 3
            </p>
            <Badge tone="royal">{steps[step - 1]?.title}</Badge>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {steps.map((item) => {
              const Icon = item.icon;
              const done = item.number < step;
              const active = item.number === step;
              return (
                <div
                  key={item.number}
                  className={cn(
                    'rounded-xl border p-2.5 transition-colors',
                    active
                      ? 'border-royal-300 bg-royal-50/60'
                      : done
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : 'border-line bg-slate-50/50',
                  )}
                >
                  <span
                    className={cn(
                      'mb-1.5 flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold',
                      active
                        ? 'bg-royal-600 text-white'
                        : done
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-500',
                    )}
                  >
                    {done ? <Check size={13} /> : <Icon size={13} />}
                  </span>
                  <p className="text-[11px] font-semibold leading-snug text-slate-700">{item.title}</p>
                </div>
              );
            })}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-royal-600 transition-all duration-200"
              style={{ width: `${(step / 3) * 100}%` }}
            />
          </div>
        </div>

        {step === 1 ? (
          <section className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-navy-900">Informations de l’élève</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Renseignez les champs marqués d’un astérisque. Vous pourrez revenir en arrière sans perdre la saisie.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Prénom"
                required
                value={form.firstName}
                onChange={(event) => set('firstName', event.target.value)}
                error={errors.firstName}
                placeholder="ex. Awa"
              />
              <Input
                label="Nom"
                required
                value={form.lastName}
                onChange={(event) => set('lastName', event.target.value)}
                error={errors.lastName}
                placeholder="ex. Diop"
              />
              <Select label="Sexe" value={form.gender} onChange={(event) => set('gender', event.target.value as Gender)}>
                <option value="M">Masculin</option>
                <option value="F">Féminin</option>
              </Select>
              <Input
                label="Date de naissance"
                type="date"
                required
                max={todayIso()}
                value={form.birthDate}
                onChange={(event) => set('birthDate', event.target.value)}
                error={errors.birthDate}
              />
              <Input
                label="Lieu de naissance"
                value={form.birthPlace}
                onChange={(event) => set('birthPlace', event.target.value)}
                placeholder="ex. Cotonou"
              />
              <Select
                label="Groupe sanguin"
                value={form.bloodType}
                onChange={(event) => set('bloodType', event.target.value)}
              >
                {bloodTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </Select>
              <Input
                label="Adresse de l’élève"
                value={form.address}
                onChange={(event) => set('address', event.target.value)}
                placeholder="ex. 12 rue des Écoles, Cotonou"
                fieldClassName="sm:col-span-2"
              />
              <Input
                label="Allergies / précautions"
                value={form.allergies}
                onChange={(event) => set('allergies', event.target.value)}
                placeholder="Aucune allergie connue"
                fieldClassName="sm:col-span-2"
              />
            </div>
          </section>
        ) : null}

        {step === 2 ? (
          <section className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-navy-900">Parent ou responsable</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Ces coordonnées servent aux convocations, aux reçus et aux appels de l’établissement.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Nom complet"
                required
                value={form.parentName}
                onChange={(event) => set('parentName', event.target.value)}
                error={errors.parentName}
                placeholder="ex. M. Koffi Adjovi"
              />
              <Select
                label="Lien avec l’élève"
                value={form.parentRelation}
                onChange={(event) => set('parentRelation', event.target.value)}
              >
                <option value="Père">Père</option>
                <option value="Mère">Mère</option>
                <option value="Tuteur">Tuteur</option>
              </Select>
              <Input
                label="Téléphone"
                type="tel"
                required
                value={form.parentPhone}
                onChange={(event) => set('parentPhone', event.target.value)}
                error={errors.parentPhone}
                placeholder="+229 97 00 00 00"
              />
              <Input
                label="E-mail"
                type="email"
                value={form.parentEmail}
                onChange={(event) => set('parentEmail', event.target.value)}
                error={errors.parentEmail}
                placeholder="parent@mail.com"
                hint="Facultatif, mais utile pour envoyer les informations."
              />
              <Input
                label="Adresse du parent"
                value={form.parentAddress}
                onChange={(event) => set('parentAddress', event.target.value)}
                fieldClassName="sm:col-span-2"
              />
            </div>
          </section>
        ) : null}

        {step === 3 ? (
          <section className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-navy-900">Scolarité</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                La classe détermine automatiquement l’année scolaire et le niveau. Le matricule est attribué par
                l’établissement.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Classe"
                required
                value={form.classId}
                onChange={(event) => set('classId', event.target.value)}
                error={errors.classId}
                fieldClassName="sm:col-span-2"
              >
                <option value="">Sélectionner une classe…</option>
                {classes.map((schoolClass) => (
                  <option key={schoolClass.id} value={schoolClass.id}>
                    {schoolClass.name}
                  </option>
                ))}
              </Select>
              <Select
                label="Statut de l’élève"
                value={form.status}
                onChange={(event) => set('status', event.target.value as StudentStatus)}
              >
                <option value="actif">Actif</option>
                <option value="inactif">Inactif</option>
                <option value="transfere">Transféré</option>
                <option value="diplome">Diplômé</option>
              </Select>
              <Input
                label="Date d’inscription"
                type="date"
                value={form.enrollmentDate}
                onChange={(event) => set('enrollmentDate', event.target.value)}
              />
              <div className="rounded-xl border border-line bg-slate-50/70 p-3.5 sm:col-span-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
                  Récapitulatif avant validation
                </p>
                <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-400">Élève</dt>
                    <dd className="font-medium text-slate-700">{fullName}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Classe</dt>
                    <dd className="font-medium text-slate-700">{selectedClass?.name ?? 'Non sélectionnée'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Responsable</dt>
                    <dd className="font-medium text-slate-700">{form.parentName || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Matricule</dt>
                    <dd className="font-medium text-slate-700">
                      {student?.matricule ?? 'Attribué après l’inscription'}
                    </dd>
                  </div>
                </dl>
              </div>
              <details className="rounded-xl border border-line bg-white p-3.5 sm:col-span-2">
                <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                  Informations complémentaires et observations
                </summary>
                <div className="mt-3">
                  <Textarea
                    label="Observations internes"
                    value={form.notes}
                    onChange={(event) => set('notes', event.target.value)}
                    placeholder="Informations utiles au suivi de l’élève…"
                  />
                </div>
              </details>
            </div>
          </section>
        ) : null}
      </form>
    </Modal>
  );
}
