import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Briefcase,
  Building2,
  ClipboardCheck,
  Coins,
  FileSpreadsheet,
  HeartHandshake,
  Landmark,
  Receipt,
  Repeat,
  Scale,
  Target,
  Wallet,
} from 'lucide-react';
import { apiRequest, can } from '../lib/api';
import type {
  AccountingAccount,
  AgingBucketSummary,
  BankAccount,
  BankTransaction,
  CurrencyPeriodRateItem,
  CurrencyRateItem,
  DonationItem,
  EnabledModulesMap,
  FinancialStatementsPayload,
  FiscalPeriodItem,
  FixedAssetItem,
  Invoice,
  JournalEntry,
  LoanItem,
  PermissionMap,
  ProductItem,
  Project,
  ProjectBudgetItem,
  ProjectProfitabilityRow,
  RecurringInvoiceItem,
  SearchFocusHint,
  SepaBatch,
  TaxRateItem,
  ThirdParty,
} from '../types/erp';
import { ConfirmDeleteModal } from './Modal';
import { FeatureGuide } from './FeatureGuide';
import { FinanceAccountingSection } from './finance/FinanceAccountingSection';
import { FinanceBankReconciliation } from './finance/FinanceBankReconciliation';
import { FinanceBudgetsTab } from './finance/FinanceBudgetsTab';
import { FinanceDonationsLoansTab } from './finance/FinanceDonationsLoansTab';
import { FinanceExpenseApprovalsTab } from './finance/FinanceExpenseApprovalsTab';
import { FinanceFixedAssetsTab } from './finance/FinanceFixedAssetsTab';
import { FinanceGeneralLedgerReport } from './finance/FinanceGeneralLedgerReport';
import { FinanceInvoicesSection } from './finance/FinanceInvoicesSection';
import { FinanceProjectAccountingSection } from './finance/FinanceProjectAccountingSection';
import { FinanceRecurringInvoicesTab } from './finance/FinanceRecurringInvoicesTab';
import { FinanceTaxComplianceTab } from './finance/FinanceTaxComplianceTab';
import { FinanceTaxCurrencySection } from './finance/FinanceTaxCurrencySection';
import { FinanceTreasurySection } from './finance/FinanceTreasurySection';

interface BillingViewProps {
  permissions: PermissionMap;
  enabledModules: EnabledModulesMap;
  focusHint?: SearchFocusHint | null;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface MarginStats {
  revenue_ht: number;
  credit_notes_ht: number;
  purchases_ht: number;
  vat_collected: number;
  vat_deductible: number;
}

type BillingTab =
  | 'customer_invoices'
  | 'recurring_invoices'
  | 'supplier_bills'
  | 'project_accounting'
  | 'treasury'
  | 'bank_reconciliation'
  | 'general_ledger'
  | 'accounting'
  | 'budgets'
  | 'expense_approvals'
  | 'fixed_assets'
  | 'tax_compliance'
  | 'tax_fx'
  | 'donations_loans';

const BILLING_TAB_GUIDES: Record<BillingTab, { title: string; description: string }> = {
  customer_invoices: {
    title: 'Customer Invoices & Accounts Receivable',
    description: 'Create, validate, and track customer invoices, credit notes, incoming payments, and overdue AR aging buckets.',
  },
  recurring_invoices: {
    title: 'Recurring Invoices & Schedules',
    description: 'Configure billing templates, frequencies, and auto-generation rules for repeat customer subscriptions and retainers.',
  },
  supplier_bills: {
    title: 'Supplier Bills & Accounts Payable',
    description: 'Log vendor bills, verify line taxes, schedule outgoing payments, and monitor AP aging balances.',
  },
  project_accounting: {
    title: 'Project Accounting & Job Costing',
    description: 'Compare project revenue against billable labor and supplier costs to track margins and budget burn per engagement.',
  },
  treasury: {
    title: 'Treasury Accounts & SEPA Batches',
    description: 'Monitor cash balances across bank accounts, record treasury transfers, and prepare SEPA payment batches.',
  },
  bank_reconciliation: {
    title: 'Bank Reconciliation',
    description: 'Match imported bank statement lines against open invoices, vendor bills, and posted treasury entries.',
  },
  general_ledger: {
    title: 'General Ledger Report',
    description: 'Inspect trial balance lines, posted journal entries, and account-level debit/credit movements with PDF export.',
  },
  accounting: {
    title: 'GL, Financial Statements & Periods',
    description: 'Manage your chart of accounts, view automated P&L and Balance Sheet statements, and lock closed fiscal periods.',
  },
  budgets: {
    title: 'Department & Project Budgets',
    description: 'Set approved budget caps across departments or projects and compare planned allocations against actual spend.',
  },
  expense_approvals: {
    title: 'Expense Approvals Queue',
    description: 'Review, approve, or reimburse employee expense claims before posting them into the general ledger.',
  },
  fixed_assets: {
    title: 'Fixed Assets & Depreciation',
    description: 'Track capitalized equipment, acquisition dates, useful life schedules, and cumulative depreciation entries.',
  },
  tax_compliance: {
    title: 'Tax Compliance & Filings',
    description: 'Generate VAT/sales tax summaries, verify configured tax codes, and track upcoming statutory filing deadlines.',
  },
  tax_fx: {
    title: 'Tax, Multi-Currency FX & Margins',
    description: 'Maintain tax rates, update currency exchange rates, and analyze net VAT collected versus deductible margins.',
  },
  donations_loans: {
    title: 'Grants, Donations & Loans',
    description: 'Track non-operating grants, charitable donations, and principal/repayment schedules for corporate loans.',
  },
};

const EMPTY_AGING: AgingBucketSummary = {
  ar: { current: 0, days_1_30: 0, days_31_60: 0, days_61_plus: 0, total: 0 },
  ap: { current: 0, days_1_30: 0, days_31_60: 0, days_61_plus: 0, total: 0 },
};

const EMPTY_STATEMENTS: FinancialStatementsPayload = {
  trialBalance: { rows: [], totalDebits: 0, totalCredits: 0, isBalanced: true },
  profitAndLoss: { revenueItems: [], expenseItems: [], totalRevenue: 0, totalExpenses: 0, netIncome: 0, netMarginPct: 0 },
  balanceSheet: {
    assetItems: [],
    liabilityItems: [],
    equityItems: [],
    totalAssets: 0,
    totalLiabilities: 0,
    totalEquity: 0,
    netIncome: 0,
    totalLiabilitiesAndEquity: 0,
    isBalanced: true,
  },
};

export function BillingView({ permissions, enabledModules, focusHint, onNotify }: BillingViewProps) {
  const [tab, setTab] = useState<BillingTab>('customer_invoices');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [thirdParties, setThirdParties] = useState<ThirdParty[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  const [sepaBatches, setSepaBatches] = useState<SepaBatch[]>([]);
  const [glAccounts, setGlAccounts] = useState<AccountingAccount[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [donations, setDonations] = useState<DonationItem[]>([]);
  const [loans, setLoans] = useState<LoanItem[]>([]);
  const [fiscalPeriods, setFiscalPeriods] = useState<FiscalPeriodItem[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyRateItem[]>([]);
  const [baseCurrency, setBaseCurrency] = useState<CurrencyRateItem | null>(null);
  const [periodRates, setPeriodRates] = useState<CurrencyPeriodRateItem[]>([]);
  const [taxRates, setTaxRates] = useState<TaxRateItem[]>([]);
  const [projectBudgets, setProjectBudgets] = useState<ProjectBudgetItem[]>([]);
  const [projectProfitability, setProjectProfitability] = useState<ProjectProfitabilityRow[]>([]);
  const [fixedAssets, setFixedAssets] = useState<FixedAssetItem[]>([]);
  const [recurringInvoices, setRecurringInvoices] = useState<RecurringInvoiceItem[]>([]);
  const [agingSummary, setAgingSummary] = useState<AgingBucketSummary>(EMPTY_AGING);
  const [financialStatements, setFinancialStatements] = useState<FinancialStatementsPayload>(EMPTY_STATEMENTS);
  const [marginStats, setMarginStats] = useState<MarginStats>({
    revenue_ht: 0,
    credit_notes_ht: 0,
    purchases_ht: 0,
    vat_collected: 0,
    vat_deductible: 0,
  });
  const [loading, setLoading] = useState(true);

  const [deleteTarget, setDeleteTarget] = useState<{
    url: string;
    title: string;
    itemLabel: string;
    warning?: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [reconRefreshTick, setReconRefreshTick] = useState(0);

  const canWrite = can(permissions, 'billing', 'write');
  const canValidate = can(permissions, 'billing', 'validate');
  const canRecordPay = can(permissions, 'billing', 'record_payment');
  const canDelete = can(permissions, 'billing', 'delete');
  const showAccounting = enabledModules.accounting !== false;

  async function loadBilling() {
    setLoading(true);
    try {
      const [invRes, bankRes, tpRes, prodRes, projRes, finRes] = await Promise.all([
        apiRequest<{ invoices: Invoice[] }>('/api/invoices'),
        apiRequest<{ accounts: BankAccount[]; transactions: BankTransaction[] }>('/api/bank-accounts'),
        apiRequest<{ thirdParties: ThirdParty[] }>('/api/third-parties'),
        apiRequest<{ products: ProductItem[] }>('/api/products'),
        apiRequest<{ projects: Project[] }>('/api/projects').catch(() => ({ projects: [] as Project[] })),
        apiRequest<{
          sepaBatches: SepaBatch[];
          accounts: AccountingAccount[];
          journalEntries: JournalEntry[];
          donations: DonationItem[];
          loans: LoanItem[];
          marginStats: MarginStats;
          fiscalPeriods: FiscalPeriodItem[];
          currencies: CurrencyRateItem[];
          baseCurrency?: CurrencyRateItem;
          periodRates?: CurrencyPeriodRateItem[];
          taxRates: TaxRateItem[];
          projectBudgets: ProjectBudgetItem[];
          projectProfitability: ProjectProfitabilityRow[];
          fixedAssets: FixedAssetItem[];
          recurringInvoices: RecurringInvoiceItem[];
          agingSummary: AgingBucketSummary;
          financialStatements: FinancialStatementsPayload;
        }>('/api/finance-extensions'),
      ]);
      setInvoices(invRes.invoices);
      setAccounts(bankRes.accounts);
      setTransactions(bankRes.transactions);
      setThirdParties(tpRes.thirdParties);
      setProducts(prodRes.products);
      setProjects(projRes.projects || []);
      setSepaBatches(finRes.sepaBatches);
      setGlAccounts(finRes.accounts);
      setJournalEntries(finRes.journalEntries);
      setDonations(finRes.donations);
      setLoans(finRes.loans);
      if (finRes.marginStats) setMarginStats(finRes.marginStats);
      setFiscalPeriods(finRes.fiscalPeriods || []);
      setCurrencies(finRes.currencies || []);
      if (finRes.baseCurrency) setBaseCurrency(finRes.baseCurrency);
      setPeriodRates(finRes.periodRates || []);
      setTaxRates(finRes.taxRates || []);
      setProjectBudgets(finRes.projectBudgets || []);
      setProjectProfitability(finRes.projectProfitability || []);
      setFixedAssets(finRes.fixedAssets || []);
      setRecurringInvoices(finRes.recurringInvoices || []);
      if (finRes.agingSummary) setAgingSummary(finRes.agingSummary);
      if (finRes.financialStatements) setFinancialStatements(finRes.financialStatements);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load billing data.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBilling();
  }, []);

  useEffect(() => {
    if (!focusHint?.subTab) return;
    if (
      focusHint.subTab === 'customer_invoices' ||
      focusHint.subTab === 'recurring_invoices' ||
      focusHint.subTab === 'supplier_bills' ||
      focusHint.subTab === 'project_accounting' ||
      focusHint.subTab === 'treasury' ||
      focusHint.subTab === 'bank_reconciliation' ||
      focusHint.subTab === 'general_ledger' ||
      focusHint.subTab === 'accounting' ||
      focusHint.subTab === 'budgets' ||
      focusHint.subTab === 'expense_approvals' ||
      focusHint.subTab === 'fixed_assets' ||
      focusHint.subTab === 'tax_compliance' ||
      focusHint.subTab === 'tax_fx'
    ) {
      setTab(focusHint.subTab);
    }
  }, [focusHint?.ts]);

  function promptDelete(url: string, title: string, itemLabel: string, warning?: string) {
    setDeleteError('');
    setDeleteTarget({ url, title, itemLabel, warning });
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await apiRequest(deleteTarget.url, { method: 'DELETE' });
      onNotify(`${deleteTarget.itemLabel} deleted.`);
      setDeleteTarget(null);
      setReconRefreshTick((t) => t + 1);
      await loadBilling();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete record.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Finance, Project Accounting &amp; Treasury
          </h1>
          <p className="text-sm text-zinc-500">
            AR/AP aging, project job costing &amp; P&amp;L, automated financial statements, fiscal locks, bank reconciliation, fixed assets, tax codes, and multi-currency FX.
          </p>
        </div>
      </div>

      {/* Finance & Accounting Navigation Cards */}
      <nav aria-label="Finance and accounting sections" className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7 gap-2.5">
        {(
          [
            {
              key: 'customer_invoices',
              label: 'Invoices & AR',
              subtitle: 'Receivables & aging',
              count: invoices.filter((i) => i.invoice_type === 'customer').length,
              Icon: Receipt,
            },
            {
              key: 'recurring_invoices',
              label: 'Recurring Invoices',
              subtitle: 'Cycles & templates',
              count: recurringInvoices.length,
              Icon: Repeat,
            },
            {
              key: 'supplier_bills',
              label: 'Supplier Bills & AP',
              subtitle: 'Vendor payables',
              count: invoices.filter((i) => i.invoice_type === 'supplier').length,
              Icon: Wallet,
            },
            {
              key: 'project_accounting',
              label: 'Project Accounting',
              subtitle: 'Job costing & P&L',
              count: projectProfitability.length,
              Icon: Briefcase,
            },
            {
              key: 'treasury',
              label: 'Treasury & SEPA',
              subtitle: 'Bank & ISO batches',
              count: accounts.length,
              Icon: Landmark,
            },
            ...(showAccounting
              ? [
                  {
                    key: 'bank_reconciliation' as const,
                    label: 'Bank Reconciliation',
                    subtitle: 'Match statements',
                    Icon: ArrowLeftRight,
                  },
                  {
                    key: 'general_ledger' as const,
                    label: 'General Ledger',
                    subtitle: 'Journal & lines',
                    Icon: FileSpreadsheet,
                  },
                  {
                    key: 'accounting' as const,
                    label: 'GL & Statements',
                    subtitle: 'COA, P&L & locks',
                    Icon: BookOpen,
                  },
                ]
              : []),
            {
              key: 'budgets',
              label: 'Budgets',
              subtitle: 'Plan vs actual',
              Icon: Target,
            },
            {
              key: 'expense_approvals',
              label: 'Expense Approvals',
              subtitle: 'Claim sign-off',
              Icon: ClipboardCheck,
            },
            {
              key: 'fixed_assets',
              label: 'Fixed Assets',
              subtitle: 'Asset depreciation',
              count: fixedAssets.length,
              Icon: Building2,
            },
            {
              key: 'tax_compliance',
              label: 'Tax Compliance',
              subtitle: 'VAT schedules',
              Icon: Scale,
            },
            {
              key: 'tax_fx',
              label: 'Tax, FX & Margins',
              subtitle: 'Rates & currencies',
              Icon: Coins,
            },
            {
              key: 'donations_loans',
              label: 'Grants & Loans',
              subtitle: 'Funding & credit',
              count: donations.length + loans.length,
              Icon: HeartHandshake,
            },
          ] as Array<{
            key: BillingTab;
            label: string;
            subtitle: string;
            count?: number;
            Icon: typeof Receipt;
          }>
        ).map(({ key, label, subtitle, count, Icon }) => {
          const isActive = tab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              aria-pressed={isActive}
              className={`group text-left p-3 rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 ${
                isActive
                  ? 'border-orange-600 dark:border-orange-500 bg-orange-50/70 dark:bg-orange-950/30 ring-1 ring-orange-600/20'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive
                      ? 'text-orange-700 dark:text-orange-400'
                      : 'text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-200'
                  }`}
                />
                {typeof count === 'number' && (
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      isActive
                        ? 'font-semibold text-orange-700 dark:text-orange-400'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </div>
              <div
                className={`mt-2 text-xs font-semibold leading-snug ${
                  isActive
                    ? 'text-orange-900 dark:text-orange-200'
                    : 'text-zinc-900 dark:text-zinc-100'
                }`}
              >
                {label}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400 truncate">
                {subtitle}
              </div>
            </button>
          );
        })}
      </nav>

      <FeatureGuide
        title={BILLING_TAB_GUIDES[tab].title}
        description={BILLING_TAB_GUIDES[tab].description}
      />

      {loading ? (
        <div className="p-8 text-center text-sm text-zinc-500">Loading finance &amp; project accounting workspace...</div>
      ) : tab === 'customer_invoices' || tab === 'supplier_bills' ? (
        <FinanceInvoicesSection
          mode={tab === 'customer_invoices' ? 'customer' : 'supplier'}
          invoices={invoices}
          recurringInvoices={recurringInvoices}
          agingSummary={agingSummary}
          bankAccounts={accounts}
          thirdParties={thirdParties}
          products={products}
          projects={projects}
          currencies={currencies}
          periodRates={periodRates}
          baseCurrencyCode={baseCurrency?.code || 'USD'}
          taxRates={taxRates}
          canWrite={canWrite}
          canValidate={canValidate}
          canRecordPay={canRecordPay}
          canDelete={canDelete}
          onReload={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : tab === 'recurring_invoices' ? (
        <FinanceRecurringInvoicesTab
          thirdParties={thirdParties}
          products={products}
          projects={projects}
          currencies={currencies}
          periodRates={periodRates}
          baseCurrencyCode={baseCurrency?.code || 'USD'}
          taxRates={taxRates}
          canWrite={canWrite}
          canValidate={canValidate}
          canDelete={canDelete}
          refreshTick={reconRefreshTick}
          onReloadBilling={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : tab === 'project_accounting' ? (
        <FinanceProjectAccountingSection
          profitability={projectProfitability}
          budgets={projectBudgets}
          projects={projects}
          canWrite={canWrite}
          canDelete={canDelete}
          onReload={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : tab === 'treasury' ? (
        <FinanceTreasurySection
          accounts={accounts}
          transactions={transactions}
          sepaBatches={sepaBatches}
          canWrite={canWrite}
          canRecordPay={canRecordPay}
          canDelete={canDelete}
          onReload={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : tab === 'bank_reconciliation' ? (
        <FinanceBankReconciliation
          canWrite={canWrite}
          canRecordPay={canRecordPay}
          canDelete={canDelete}
          refreshTick={reconRefreshTick}
          onReload={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : tab === 'general_ledger' ? (
        <FinanceGeneralLedgerReport
          canWrite={canWrite}
          onReload={loadBilling}
          onNotify={onNotify}
        />
      ) : tab === 'accounting' ? (
        <FinanceAccountingSection
          accounts={glAccounts}
          journalEntries={journalEntries}
          fiscalPeriods={fiscalPeriods}
          fixedAssets={fixedAssets}
          financialStatements={financialStatements}
          projects={projects}
          currencies={currencies}
          periodRates={periodRates}
          baseCurrencyCode={baseCurrency?.code || 'USD'}
          canWrite={canWrite}
          canValidate={canValidate}
          canDelete={canDelete}
          onReload={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : tab === 'budgets' ? (
        <FinanceBudgetsTab
          canWrite={canWrite}
          canDelete={canDelete}
          refreshTick={reconRefreshTick}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : tab === 'expense_approvals' ? (
        <FinanceExpenseApprovalsTab
          canWrite={canWrite}
          canValidate={canValidate}
          canDelete={canDelete}
          periodRates={periodRates}
          baseCurrencyCode={baseCurrency?.code || 'USD'}
          refreshTick={reconRefreshTick}
          onReload={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : tab === 'fixed_assets' ? (
        <FinanceFixedAssetsTab
          fixedAssets={fixedAssets}
          fiscalPeriods={fiscalPeriods}
          canWrite={canWrite}
          canDelete={canDelete}
          onReload={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : tab === 'tax_compliance' ? (
        <FinanceTaxComplianceTab onNotify={onNotify} />
      ) : tab === 'tax_fx' ? (
        <FinanceTaxCurrencySection
          currencies={currencies}
          fiscalPeriods={fiscalPeriods}
          taxRates={taxRates}
          marginStats={marginStats}
          canWrite={canWrite}
          canValidate={canValidate}
          canDelete={canDelete}
          refreshTick={reconRefreshTick}
          onReload={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      ) : (
        <FinanceDonationsLoansTab
          donations={donations}
          loans={loans}
          canWrite={canWrite}
          canRecordPay={canRecordPay}
          canDelete={canDelete}
          onReload={loadBilling}
          onNotify={onNotify}
          onPromptDelete={promptDelete}
        />
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title={deleteTarget?.title || 'Delete Record'}
        itemLabel={deleteTarget?.itemLabel || ''}
        warning={deleteTarget?.warning}
        error={deleteError}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
