import type {
  ComputedInvoiceStatus,
  Discount,
  Expense,
  FeeCategory,
  FeeStructure,
  FinancialActivity,
  InstallmentPlan,
  InstallmentStatus,
  Invoice,
  Payment,
  PaymentAllocation,
  PaymentMethod,
  PaymentPolicy,
  Reminder,
  Student,
  StudentFee,
} from '@/types';
import { apiMutate, apiRequest, queryString } from '@/services/api';

export interface FinanceQuery {
  search?: string;
  academicYearId?: string;
  termId?: string;
  month?: string;
  classId?: string;
  levelId?: string;
  categoryId?: string;
  from?: string;
  to?: string;
  status?: string;
  studentId?: string;
  method?: string;
  category?: string;
  includeCancelled?: string;
}

export interface InvoiceRowModel {
  invoice: Invoice;
  studentName: string;
  matricule: string;
  className: string;
  levelId: string | null;
  paid: number;
  balance: number;
  status: ComputedInvoiceStatus;
  overdue: boolean;
}

export interface PaymentRowModel extends Payment {
  studentName: string;
  matricule: string;
  className: string;
  invoiceLabel: string;
  allocationsDetailed: Array<{ invoiceId: string; label: string; amount: number }>;
}

export interface StudentAccount {
  studentId: string;
  academicYearId: string | null;
  studentName: string;
  matricule: string;
  className: string;
  yearName: string;
  summary: {
    invoiced: number;
    discounts: number;
    paid: number;
    balance: number;
    overdue: number;
    nextDueDate: string | null;
    recoveryRate: number;
    byKind?: Record<'inscription' | 'reinscription' | 'scolarite' | 'autre', { invoiced: number; paid: number; balance: number }>;
  };
  invoices: InvoiceRowModel[];
  payments: PaymentRowModel[];
  receipts: PaymentRowModel[];
  discounts: Discount[];
  plans: InstallmentPlan[];
  installments: Array<{
    id: string;
    planId: string;
    planLabel: string;
    number: number;
    label: string;
    amount: number;
    dueDate: string;
    invoiceId: string;
    paid: number;
    balance: number;
    status: ComputedInvoiceStatus;
  }>;
  activities: FinancialActivity[];
}

export interface FinanceOverview {
  totals: {
    invoiced: number;
    discounts: number;
    paid: number;
    outstanding: number;
    overdue: number;
    recoveryRate: number;
    todayIncome: number;
    monthIncome: number;
    expenses: number;
    balance: number;
    invoiceCount: number;
    studentCount: number;
    receiptCount: number;
  };
  series: Array<{ key: string; label: string; recettes: number; depenses: number; solde: number }>;
  statusSplit: Array<{ status: ComputedInvoiceStatus; count: number; amount: number; balance: number }>;
  byCategory: Array<{ id: string; name: string; invoiced: number; paid: number; balance: number }>;
  byClass: Array<{ id: string; name: string; invoiced: number; paid: number; balance: number; rate: number }>;
  byMethod: Array<{ name: string; value: number }>;
  recentPayments: PaymentRowModel[];
  recentActivities: FinancialActivity[];
  expensesByCategory: Array<{ name: string; value: number }>;
  scope: {
    academicYearId: string | null;
    academicYearName: string;
    from: string;
    to: string;
    termId: string | null;
    month: string | null;
    classId: string | null;
    levelId: string | null;
    categoryId: string | null;
  };
}

export interface DebtRow extends InvoiceRowModel {
  daysLate: number;
  parentName: string;
  parentPhone: string;
  parentEmail: string;
}

export interface DebtResponse {
  rows: DebtRow[];
  total: number;
  overdueTotal: number;
  studentCount: number;
  buckets: Array<{ key: string; label: string; min: number; max: number; amount: number; count: number }>;
  reminders: Reminder[];
}

export interface InstallmentPlanRow extends Omit<InstallmentPlan, 'installments'> {
  studentName: string;
  paid: number;
  balance: number;
  installments: Array<{
    id: string;
    planId: string;
    studentId: string;
    academicYearId: string;
    number: number;
    label: string;
    amount: number;
    dueDate: string;
    invoiceId: string;
    paid: number;
    balance: number;
    status: ComputedInvoiceStatus;
  }>;
}

export interface CashSummary {
  todayIn: number;
  todayOut: number;
  totalIn: number;
  totalOut: number;
  balance: number;
  byMethod: Record<PaymentMethod, number>;
  recentPayments: PaymentRowModel[];
  recentExpenses: Expense[];
  outstanding: number;
}

export type FeeInput = Omit<FeeStructure, 'id' | 'createdAt'>;
export type ExpenseInput = Omit<Expense, 'id' | 'recordedBy' | 'methodLabel'>;
export type DiscountInput = Omit<Discount, 'id' | 'amount' | 'grantedBy' | 'createdAt'> & {
  applyToUnpaid?: boolean;
};
export type StudentFeeInput = Omit<
  StudentFee,
  'id' | 'studentId' | 'academicYearId' | 'createdAt' | 'updatedAt' | 'updatedBy'
>;

export interface PaymentInput {
  studentId: string;
  amount: number;
  method: PaymentMethod;
  methodLabel?: string;
  date: string;
  note: string;
  invoiceId?: string;
  allocations?: PaymentAllocation[];
  payerName?: string;
  transactionRef?: string;
  idempotencyKey?: string;
  feeKind?: 'inscription' | 'reinscription' | 'scolarite' | 'autre';
  overpaymentReason?: string;
}

export interface InvoiceInput {
  studentId: string;
  academicYearId: string;
  label: string;
  lines: Array<{ label: string; amount: number }>;
  dueDate: string;
  categoryId?: string | null;
  discountAmount?: number;
  lifecycle?: 'brouillon' | 'emise';
}

function query(params: FinanceQuery = {}): string {
  return queryString({ ...params });
}

// ---------------------------------------------------------------------------
// Tableau de bord et rapports
// ---------------------------------------------------------------------------

export const financeOverviewService = {
  overview: (params: FinanceQuery = {}) => apiRequest<FinanceOverview>(`/finance/dashboard${query(params)}`),
  reports: (params: FinanceQuery = {}) => apiRequest<FinanceOverview>(`/finance/reports${query(params)}`),
};

// ---------------------------------------------------------------------------
// Catégories
// ---------------------------------------------------------------------------

export const feeCategoriesService = {
  list: (includeInactive = false) =>
    apiRequest<FeeCategory[]>(`/finance/categories${queryString({ all: includeInactive ? 1 : undefined })}`),
  create: (input: { name: string; description?: string; defaultPeriodicity?: FeeCategory['defaultPeriodicity'] }) =>
    apiMutate<FeeCategory>('/finance/categories', { method: 'POST', body: JSON.stringify(input) }),
  update: (id: string, input: Partial<FeeCategory>) =>
    apiMutate<FeeCategory>(`/finance/categories/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  remove: async (id: string) => {
    await apiMutate<void>(`/finance/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

// ---------------------------------------------------------------------------
// Tarifs standards
// ---------------------------------------------------------------------------

export const feesService = {
  list: (filters: FinanceQuery = {}) => apiRequest<FeeStructure[]>(`/finance/fees${query(filters)}`),
  create: (input: FeeInput) =>
    apiMutate<FeeStructure>('/finance/fees', { method: 'POST', body: JSON.stringify(input) }),
  update: (id: string, input: Partial<FeeInput> & { applyToUnpaid?: boolean }) =>
    apiMutate<FeeStructure>(`/finance/fees/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  remove: async (id: string) => {
    await apiMutate<void>(`/finance/fees/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  generateInvoices: (academicYearId: string) =>
    apiMutate<{ students: number; fees: number; invoices: number }>('/finance/generate', {
      method: 'POST',
      body: JSON.stringify({ academicYearId }),
    }),
};

// ---------------------------------------------------------------------------
// Tarification individuelle
// ---------------------------------------------------------------------------

export const studentFeesService = {
  list: (filters: FinanceQuery = {}) =>
    apiRequest<StudentFee[]>(`/finance/student-fees${query(filters)}`),
  create: (
    input: StudentFeeInput & { studentId: string; academicYearId: string; generate?: boolean },
  ) =>
    apiMutate<{ fee: StudentFee; invoices: number }>('/finance/student-fees', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  update: (id: string, input: Partial<StudentFeeInput> & { applyToUnpaid?: boolean; reason?: string }) =>
    apiMutate<{ fee: StudentFee; invoices: number }>(
      `/finance/student-fees/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(input) },
    ),
  remove: async (id: string) => {
    await apiMutate<void>(`/finance/student-fees/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

// ---------------------------------------------------------------------------
// Factures
// ---------------------------------------------------------------------------

export const invoicesService = {
  list: (filters: FinanceQuery = {}) => apiRequest<InvoiceRowModel[]>(`/finance/invoices${query(filters)}`),
  open: (filters: FinanceQuery = {}) =>
    apiRequest<InvoiceRowModel[]>(`/finance/invoices/open${query(filters)}`),
  get: (id: string) =>
    apiRequest<InvoiceRowModel & { payments: PaymentRowModel[] }>(
      `/finance/invoices/${encodeURIComponent(id)}`,
    ),
  create: (input: InvoiceInput) =>
    apiMutate<InvoiceRowModel>('/finance/invoices', { method: 'POST', body: JSON.stringify(input) }),
  issue: (id: string) =>
    apiMutate<InvoiceRowModel>(`/finance/invoices/${encodeURIComponent(id)}/issue`, { method: 'PUT' }),
  cancel: (id: string, reason: string) =>
    apiMutate<InvoiceRowModel>(`/finance/invoices/${encodeURIComponent(id)}/cancel`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    }),
};

// ---------------------------------------------------------------------------
// Paiements et reçus
// ---------------------------------------------------------------------------

export const paymentsService = {
  list: (filters: FinanceQuery = {}) => apiRequest<PaymentRowModel[]>(`/finance/payments${query(filters)}`),
  find: (id: string) => apiRequest<PaymentRowModel>(`/finance/payments/${encodeURIComponent(id)}`),
  record: (input: PaymentInput) =>
    apiMutate<
      PaymentRowModel & {
        impact?: PaymentImpact;
        paidBefore?: number;
        remainingBalance?: number;
        totalDue?: number;
        yearName?: string;
      }
    >('/finance/payments', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  cancel: (id: string, reason: string) =>
    apiMutate<PaymentRowModel>(`/finance/payments/${encodeURIComponent(id)}/cancel`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    }),
};

export const receiptsService = {
  list: (filters: FinanceQuery = {}) => apiRequest<PaymentRowModel[]>(`/finance/receipts${query(filters)}`),
  get: (paymentId: string) =>
    apiRequest<{
      payment: PaymentRowModel;
      student: Record<string, unknown> | null;
      yearName: string;
      school: Record<string, unknown>;
      allocations: Array<{ invoiceId: string; label: string; amount: number }>;
      remainingBalance?: number;
      paidBefore?: number;
      totalDue?: number;
      cancelled?: boolean;
      cancelReason?: string;
    }>(`/finance/receipts/${encodeURIComponent(paymentId)}`),
};

// ---------------------------------------------------------------------------
// Dettes et relances
// ---------------------------------------------------------------------------

export const debtsService = {
  list: (filters: FinanceQuery = {}) => apiRequest<DebtResponse>(`/finance/debts${query(filters)}`),
};

export const remindersService = {
  list: (filters: FinanceQuery = {}) => apiRequest<Reminder[]>(`/finance/reminders${query(filters)}`),
  create: (input: {
    studentId: string;
    invoiceIds: string[];
    channel: Reminder['channel'];
    message: string;
    date?: string;
  }) => apiMutate<Reminder>('/finance/reminders', { method: 'POST', body: JSON.stringify(input) }),
};

// ---------------------------------------------------------------------------
// Échéanciers
// ---------------------------------------------------------------------------

export const installmentsService = {
  list: (filters: FinanceQuery = {}) =>
    apiRequest<{
      rows: InstallmentRowModel[];
      plans: InstallmentPlanRow[];
      studentCount: number;
      planIds: string[];
    }>(`/finance/installments${query(filters)}`),
  create: (input: {
    studentId: string;
    academicYearId: string;
    invoiceIds?: string[];
    count: number;
    firstDueDate: string;
    label?: string;
    note?: string;
  }) =>
    apiMutate<InstallmentPlan>('/finance/installments', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  cancel: (id: string, reason: string) =>
    apiMutate<InstallmentPlan>(`/finance/installments/${encodeURIComponent(id)}/cancel`, {
      method: 'PUT',
      body: JSON.stringify({ reason }),
    }),
  schedule: (
    studentId: string,
    input: {
      academicYearId?: string;
      label?: string;
      note?: string;
      installments: Array<{ amount: number; dueDate: string; label?: string }>;
    },
  ) =>
    apiMutate<{ plan: InstallmentPlan; rows: InstallmentRowModel[]; impact: PaymentImpact }>(
      `/finance/students/${encodeURIComponent(studentId)}/schedule`,
      { method: 'POST', body: JSON.stringify(input) },
    ),
  revise: (
    planId: string,
    input: {
      reason: string;
      label?: string;
      note?: string;
      installments: Array<{ amount: number; dueDate: string; label?: string }>;
    },
  ) =>
    apiMutate<{ plan: InstallmentPlan; rows: InstallmentRowModel[] }>(
      `/finance/installments/${encodeURIComponent(planId)}/revise`,
      { method: 'PUT', body: JSON.stringify(input) },
    ),
  defer: (installmentId: string, input: { dueDate: string; reason: string }) =>
    apiMutate<InstallmentRowModel>(
      `/finance/installments/${encodeURIComponent(installmentId)}/defer`,
      { method: 'PUT', body: JSON.stringify(input) },
    ),
};

// ---------------------------------------------------------------------------
// Réductions et bourses
// ---------------------------------------------------------------------------

export const discountsService = {
  list: (filters: FinanceQuery = {}) =>
    apiRequest<Discount[]>(`/finance/discounts${query(filters)}`),
  create: (input: DiscountInput) =>
    apiMutate<{ discount: Discount; invoices: number }>('/finance/discounts', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  remove: async (id: string) => {
    await apiMutate<void>(`/finance/discounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

export interface FamilyDiscountRule {
  id: string;
  academicYearId: string | null;
  fromChildRank: number;
  type: 'pourcentage' | 'montant';
  value: number;
  scope: 'scolarite' | 'toutes';
  categoryIds: string[];
  active: boolean;
  createdAt: string;
  createdBy: string;
}

export const familyDiscountRulesService = {
  list: (filters: FinanceQuery = {}) =>
    apiRequest<FamilyDiscountRule[]>(`/finance/family-discount-rules${query(filters)}`),
  create: (input: Partial<FamilyDiscountRule>) =>
    apiMutate<FamilyDiscountRule>('/finance/family-discount-rules', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  update: (id: string, input: Partial<FamilyDiscountRule>) =>
    apiMutate<FamilyDiscountRule>(`/finance/family-discount-rules/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  remove: async (id: string) => {
    await apiMutate<void>(`/finance/family-discount-rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

// ---------------------------------------------------------------------------
// Compte élève et journal
// ---------------------------------------------------------------------------

export const studentAccountService = {
  get: (studentId: string, academicYearId?: string) =>
    apiRequest<StudentAccount>(
      `/finance/students/${encodeURIComponent(studentId)}/account${queryString({ academicYearId })}`,
    ),
};

export const financeActivitiesService = {
  list: (filters: FinanceQuery & { type?: string; limit?: number } = {}) =>
    apiRequest<FinancialActivity[]>(`/finance/activities${queryString({ ...filters })}`),
};

// ---------------------------------------------------------------------------
// Dépenses
// ---------------------------------------------------------------------------

export const expensesService = {
  list: (filters: FinanceQuery = {}) => apiRequest<Expense[]>(`/finance/expenses${query(filters)}`),
  create: async (input: ExpenseInput & { methodLabel?: string }) => {
    await apiMutate<Expense>('/finance/expenses', { method: 'POST', body: JSON.stringify(input) });
  },
  update: async (id: string, input: Partial<ExpenseInput> & { methodLabel?: string }) => {
    await apiMutate<Expense>(`/finance/expenses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },
  remove: async (id: string) => {
    await apiMutate<void>(`/finance/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

// ---------------------------------------------------------------------------
// Caisse
// ---------------------------------------------------------------------------

export async function cashSummary(academicYearId?: string): Promise<CashSummary> {
  return apiRequest<CashSummary>(`/finance/cash-summary${queryString({ academicYearId })}`);
}

// ---------------------------------------------------------------------------
// Politiques de paiement, inscription, familles et rapports détaillés
// ---------------------------------------------------------------------------

export interface PaymentPolicyList {
  policies: PaymentPolicy[];
  resolved: PaymentPolicy | null;
}

export const paymentPoliciesService = {
  list: (params: { academicYearId?: string; classId?: string; levelId?: string } = {}) =>
    apiRequest<PaymentPolicyList>(`/finance/payment-policies${query(params)}`),
  save: (input: Partial<PaymentPolicy> & { academicYearId: string }) =>
    apiMutate<PaymentPolicy>('/finance/payment-policies', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  remove: async (id: string) => {
    await apiMutate<void>(`/finance/payment-policies/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

export interface EnrollmentPreview {
  classId: string;
  academicYearId: string;
  enrollmentKind?: 'inscription' | 'reinscription' | 'all';
  items: Array<{
    feeStructureId: string | null;
    categoryId: string;
    categoryName: string;
    label: string;
    feeKind?: 'inscription' | 'reinscription' | 'scolarite' | 'autre';
    periodicity: string;
    periods: number;
    gross: number;
    discount: number;
    net: number;
  }>;
  totals: { gross: number; discount: number; net: number };
  kindTotals?: Record<'inscription' | 'reinscription' | 'scolarite' | 'autre', number>;
  policy: PaymentPolicy | null;
  minInitialAmount: number;
  existingDiscounts: Discount[];
}

export const enrollmentPreviewService = {
  get: (params: {
    classId: string;
    academicYearId?: string;
    studentId?: string;
    enrollmentKind?: 'inscription' | 'reinscription' | 'all';
  }) =>
    apiRequest<EnrollmentPreview>(`/finance/enrollment-preview${query(params)}`),
};

export interface InstallmentRowModel {
  id: string;
  planId: string;
  planLabel: string;
  studentId: string;
  studentName: string;
  matricule: string;
  classId: string | null;
  className: string;
  academicYearId: string;
  number: number;
  label: string;
  amount: number;
  dueDate: string;
  originalDueDate?: string;
  invoiceId: string;
  paid: number;
  balance: number;
  status: InstallmentStatus;
  deferredAt?: string;
  deferredBy?: string;
  deferReason?: string;
}

export interface FamilyChildAccount {
  student: Student;
  className: string;
  account: StudentAccount;
}

export interface FamilyAccount {
  key: string;
  parentName: string;
  parentPhone: string;
  parentEmail: string;
  children: FamilyChildAccount[];
  totals: { invoiced: number; discounts: number; paid: number; balance: number; overdue: number };
}

export const familiesService = {
  list: (academicYearId?: string) =>
    apiRequest<FamilyAccount[]>(`/finance/families${queryString({ academicYearId })}`),
  account: (params: { studentId?: string; key?: string; academicYearId?: string }) =>
    apiRequest<FamilyAccount>(`/finance/families/account${queryString(params)}`),
  pay: (input: {
    familyKey?: string;
    studentIds?: string[];
    allocations?: Array<{ studentId: string; invoiceId: string; amount: number }>;
    amount?: number;
    method: PaymentMethod;
    methodLabel?: string;
    date?: string;
    note?: string;
    payerName?: string;
    transactionRef?: string;
    idempotencyKey?: string;
    overpaymentReason?: string;
  }) =>
    apiMutate<{
      operationId: string;
      payments: Payment[];
      summary: Array<{ studentId: string; studentName: string; amount: number; newBalance: number }>;
    }>('/finance/payments/family', { method: 'POST', body: JSON.stringify(input) }),
};

export interface PaymentImpact {
  amountReceived: number;
  totalPaid: number;
  newBalance: number;
  settledInstallments: Array<{ id: string; label: string; amount: number }>;
  partialInstallments: Array<{ id: string; label: string; amount: number; balance: number }>;
  remainingInstallments: Array<{ id: string; label: string; amount: number; balance: number }>;
}

export interface DetailedFinanceReport {
  generatedAt: string;
  scope: { academicYearId: string | null; from?: string; to?: string; classId?: string; levelId?: string };
  totals: { invoiced: number; discounts: number; collected: number; outstanding: number; overdue: number };
  byStudent: Array<{
    studentId: string;
    studentName: string;
    matricule: string;
    className: string;
    invoiced: number;
    discounts: number;
    paid: number;
    balance: number;
    overdue: number;
  }>;
  byClass: Array<{ className: string; invoiced: number; paid: number; balance: number; recoveryRate: number }>;
  byMethod: Array<{ name: string; count: number; amount: number }>;
  byCategory: Array<{ name: string; invoiced: number; paid: number; balance: number }>;
  paidInstallments: InstallmentRowModel[];
  unpaidInstallments: InstallmentRowModel[];
  overdueInstallments: InstallmentRowModel[];
  families: FamilyAccount[];
}

export const detailedReportsService = {
  get: (params: FinanceQuery = {}) =>
    apiRequest<DetailedFinanceReport>(`/finance/reports/detailed${query(params)}`),
};

/** Compatibilité : ancien type de ligne utilisé par la fiche élève. */
export type InvoiceRow = InvoiceRowModel;
export type PaymentRow = PaymentRowModel;
