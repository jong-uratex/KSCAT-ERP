import crypto from 'node:crypto';
import type { AppEnv, DbClient } from './db_adapter.ts';
import { DEFAULT_ROLES } from './rbac.ts';

export interface OptionalModuleDefinition {
  module_key: string;
  name: string;
  category: string;
  description: string;
  enabled: number;
  locked: number;
}

export const DEFAULT_OPTIONAL_MODULES: Array<Omit<OptionalModuleDefinition, 'enabled'> & { enabled: boolean }> = [
  { module_key: 'crm', name: 'Third Parties & Contacts', category: 'CRM & Directory', description: 'Customers, prospects, suppliers, contacts, and social/dialing links.', enabled: true, locked: 0 },
  { module_key: 'members', name: 'Members & Foundations', category: 'CRM & Directory', description: 'Association memberships, subscriptions, and renewal tracking.', enabled: true, locked: 0 },
  { module_key: 'partnerships', name: 'Partnerships', category: 'CRM & Directory', description: 'Partner agreements, co-selling tracking, and commission terms.', enabled: true, locked: 0 },
  { module_key: 'products', name: 'Products, Stock & Barcodes', category: 'Supply Chain', description: 'Catalog, warehouses, barcodes, lots/serials, and product variants.', enabled: true, locked: 0 },
  { module_key: 'manufacturing', name: 'Manufacturing (BOM, MO & Workstations)', category: 'Supply Chain', description: 'Workstations, bills of materials, and production orders.', enabled: true, locked: 0 },
  { module_key: 'sales', name: 'Sales, Opportunities & Contracts', category: 'Commerce', description: 'Leads/opportunities, proposals with online signing, orders, shipments, contracts, and interventions.', enabled: true, locked: 0 },
  { module_key: 'purchasing', name: 'Purchasing, RFQs & Incoterms', category: 'Commerce', description: 'Supplier pricing requests, purchase orders, receptions, and INCOTERMS.', enabled: true, locked: 0 },
  { module_key: 'pos', name: 'Point of Sale (TakePOS)', category: 'Commerce', description: 'Retail checkout register with barcode lookup and instant payment.', enabled: true, locked: 0 },
  { module_key: 'billing', name: 'Billing, Credit Notes & Banking', category: 'Finance', description: 'Customer/supplier invoices, credit notes, bank accounts, and SEPA batches.', enabled: true, locked: 0 },
  { module_key: 'accounting', name: 'Accounting, Loans, Donations & Margins', category: 'Finance', description: 'Chart of accounts, balanced journal ledger, donations, loans, and margin reports.', enabled: true, locked: 0 },
  { module_key: 'support', name: 'Tickets & Knowledge Base', category: 'Service & Collaboration', description: 'Customer support desk and searchable knowledge management articles.', enabled: true, locked: 0 },
  { module_key: 'projects', name: 'Projects & Tasks', category: 'Service & Collaboration', description: 'Project budgets, tasks, and billable time tracking.', enabled: true, locked: 0 },
  { module_key: 'collaboration', name: 'Calendar (iCal/vCal), Events & Surveys', category: 'Service & Collaboration', description: 'Shared agenda with .ics/.vcs import/export, event organization, and surveys.', enabled: true, locked: 0 },
  { module_key: 'hr', name: 'Human Resources (HR)', category: 'People', description: 'Staff directory, leave requests, expense reports, recruitment, and timesheets.', enabled: true, locked: 0 },
  { module_key: 'edm', name: 'Electronic Document Management (EDM)', category: 'Workspace Tools', description: 'Structured file/document registry with version and folder organization.', enabled: true, locked: 0 },
  { module_key: 'tools', name: 'Bookmarks, Data Import/Export, Mass Mail & RSS', category: 'Workspace Tools', description: 'Shared bookmarks, CSV import/export, mass emailing, email collector, and RSS.', enabled: true, locked: 0 },
  { module_key: 'ai_assistant', name: 'AI Support Assistant', category: 'Workspace Tools', description: 'Server-side Gemini AI assistance for summaries, proposals, and ticket drafts.', enabled: true, locked: 0 },
  { module_key: 'admin', name: 'Security, RBAC & Audit', category: 'Administration', description: 'Core access control, MFA, optional modules, integrations, and audit log.', enabled: true, locked: 1 },
];

export const SCHEMA_SQL = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    permissions_json TEXT NOT NULL,
    require_mfa INTEGER NOT NULL DEFAULT 0,
    is_system INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role_id INTEGER NOT NULL REFERENCES roles(id),
    is_active INTEGER NOT NULL DEFAULT 1,
    mfa_enabled INTEGER NOT NULL DEFAULT 0,
    mfa_secret TEXT,
    mfa_pending_secret TEXT,
    mfa_last_step INTEGER,
    recovery_codes_json TEXT NOT NULL DEFAULT '[]',
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    last_login_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ip_address TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS security_policy (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    max_failed_attempts INTEGER NOT NULL DEFAULT 5,
    lockout_minutes INTEGER NOT NULL DEFAULT 15,
    session_ttl_hours INTEGER NOT NULL DEFAULT 12,
    enforce_mfa_global INTEGER NOT NULL DEFAULT 0,
    min_password_length INTEGER NOT NULL DEFAULT 10,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    user_email TEXT NOT NULL DEFAULT 'system',
    action TEXT NOT NULL,
    module TEXT NOT NULL,
    entity_ref TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '',
    changes_json TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL DEFAULT '',
    severity TEXT NOT NULL DEFAULT 'info',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS modules_config (
    module_key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    locked INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS third_parties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    party_type TEXT NOT NULL CHECK (party_type IN ('customer', 'prospect', 'supplier', 'customer_supplier')),
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    tax_id TEXT NOT NULL DEFAULT '',
    payment_terms TEXT NOT NULL DEFAULT 'Net 30',
    credit_limit REAL NOT NULL DEFAULT 25000,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    notes TEXT NOT NULL DEFAULT '',
    social_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id) ON DELETE CASCADE,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    job_title TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    is_primary INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    organization TEXT NOT NULL DEFAULT '',
    member_type TEXT NOT NULL DEFAULT 'Individual' CHECK (member_type IN ('Individual', 'Corporate', 'Foundation Patron', 'Student')),
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    subscription_fee REAL NOT NULL DEFAULT 150,
    start_date TEXT NOT NULL,
    expiry_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'expired', 'resiliated')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS partnerships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    partner_tier TEXT NOT NULL DEFAULT 'Silver' CHECK (partner_tier IN ('Referral', 'Silver', 'Gold', 'Strategic')),
    commission_pct REAL NOT NULL DEFAULT 10,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'paused', 'closed')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS warehouses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    product_type TEXT NOT NULL CHECK (product_type IN ('product', 'service')),
    category TEXT NOT NULL DEFAULT 'General',
    description TEXT NOT NULL DEFAULT '',
    cost_price REAL NOT NULL DEFAULT 0,
    sell_price REAL NOT NULL DEFAULT 0,
    tax_rate REAL NOT NULL DEFAULT 20,
    min_stock INTEGER NOT NULL DEFAULT 10,
    barcode TEXT NOT NULL DEFAULT '',
    on_sale INTEGER NOT NULL DEFAULT 1,
    on_purchase INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS stock_levels (
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    quantity INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (product_id, warehouse_id)
  );

  CREATE TABLE IF NOT EXISTS stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('in', 'out', 'transfer', 'adjustment')),
    quantity_delta INTEGER NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    doc_ref TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS product_lots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
    lot_number TEXT NOT NULL,
    serial_number TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 0,
    manufacture_date TEXT NOT NULL DEFAULT '',
    expiry_date TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'quarantine', 'consumed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS product_variants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    sku_suffix TEXT NOT NULL,
    attribute_name TEXT NOT NULL,
    attribute_value TEXT NOT NULL,
    price_delta REAL NOT NULL DEFAULT 0,
    stock_qty INTEGER NOT NULL DEFAULT 0,
    barcode TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS workstations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    hourly_cost REAL NOT NULL DEFAULT 65,
    capacity_per_day INTEGER NOT NULL DEFAULT 8,
    status TEXT NOT NULL DEFAULT 'operational' CHECK (status IN ('operational', 'maintenance', 'offline')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS boms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    workstation_id INTEGER REFERENCES workstations(id),
    label TEXT NOT NULL,
    output_qty INTEGER NOT NULL DEFAULT 1,
    components_json TEXT NOT NULL DEFAULT '[]',
    estimated_minutes INTEGER NOT NULL DEFAULT 60,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS manufacturing_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    bom_id INTEGER NOT NULL REFERENCES boms(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
    workstation_id INTEGER REFERENCES workstations(id),
    qty_planned INTEGER NOT NULL DEFAULT 1,
    qty_produced INTEGER NOT NULL DEFAULT 0,
    scheduled_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'validated', 'in_progress', 'produced', 'cancelled')),
    notes TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS opportunities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    title TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT 'qualification' CHECK (stage IN ('qualification', 'proposition', 'negotiation', 'won', 'lost')),
    probability INTEGER NOT NULL DEFAULT 25,
    amount REAL NOT NULL DEFAULT 0,
    close_date TEXT NOT NULL,
    owner_name TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    title TEXT NOT NULL,
    issue_date TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'validated', 'signed', 'declined', 'billed')),
    lines_json TEXT NOT NULL DEFAULT '[]',
    subtotal_ht REAL NOT NULL DEFAULT 0,
    tax_total REAL NOT NULL DEFAULT 0,
    total_ttc REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    signed_by TEXT NOT NULL DEFAULT '',
    signed_at TEXT NOT NULL DEFAULT '',
    signature_name TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sales_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    proposal_ref TEXT NOT NULL DEFAULT '',
    order_date TEXT NOT NULL,
    delivery_date TEXT NOT NULL,
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
    incoterm TEXT NOT NULL DEFAULT 'EXW',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'validated', 'shipped', 'billed', 'cancelled')),
    lines_json TEXT NOT NULL DEFAULT '[]',
    subtotal_ht REAL NOT NULL DEFAULT 0,
    tax_total REAL NOT NULL DEFAULT 0,
    total_ttc REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS shipments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    sales_order_id INTEGER NOT NULL REFERENCES sales_orders(id),
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
    carrier TEXT NOT NULL DEFAULT 'DHL Express',
    tracking_number TEXT NOT NULL DEFAULT '',
    ship_date TEXT NOT NULL,
    weight_kg REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'packed', 'in_transit', 'delivered')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contracts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    title TEXT NOT NULL,
    billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'quarterly', 'annual')),
    recurring_amount REAL NOT NULL DEFAULT 0,
    start_date TEXT NOT NULL,
    next_billing_date TEXT NOT NULL,
    end_date TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'suspended', 'closed')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS interventions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    title TEXT NOT NULL,
    technician_name TEXT NOT NULL DEFAULT '',
    scheduled_date TEXT NOT NULL,
    duration_hours REAL NOT NULL DEFAULT 2,
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'completed', 'billed')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS supplier_rfqs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    title TEXT NOT NULL,
    request_date TEXT NOT NULL,
    deadline_date TEXT NOT NULL,
    incoterm TEXT NOT NULL DEFAULT 'CIF',
    lines_json TEXT NOT NULL DEFAULT '[]',
    estimated_total REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'quoted', 'accepted', 'declined')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS purchase_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    order_date TEXT NOT NULL,
    expected_date TEXT NOT NULL,
    warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
    incoterm TEXT NOT NULL DEFAULT 'FOB',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ordered', 'received', 'billed', 'cancelled')),
    lines_json TEXT NOT NULL DEFAULT '[]',
    subtotal_ht REAL NOT NULL DEFAULT 0,
    tax_total REAL NOT NULL DEFAULT 0,
    total_ttc REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    invoice_type TEXT NOT NULL CHECK (invoice_type IN ('customer', 'supplier')),
    invoice_kind TEXT NOT NULL DEFAULT 'standard' CHECK (invoice_kind IN ('standard', 'credit_note')),
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    project_id INTEGER,
    currency TEXT NOT NULL DEFAULT 'USD',
    exchange_rate REAL NOT NULL DEFAULT 1,
    source_ref TEXT NOT NULL DEFAULT '',
    issue_date TEXT NOT NULL,
    due_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'validated', 'partial', 'paid', 'cancelled')),
    lines_json TEXT NOT NULL DEFAULT '[]',
    subtotal_ht REAL NOT NULL DEFAULT 0,
    tax_total REAL NOT NULL DEFAULT 0,
    total_ttc REAL NOT NULL DEFAULT 0,
    amount_paid REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS bank_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    bank_name TEXT NOT NULL DEFAULT '',
    account_number TEXT NOT NULL DEFAULT '',
    currency TEXT NOT NULL DEFAULT 'USD',
    balance REAL NOT NULL DEFAULT 0,
    account_type TEXT NOT NULL DEFAULT 'checking' CHECK (account_type IN ('checking', 'savings', 'cash')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS bank_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
    tx_date TEXT NOT NULL,
    label TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Operations',
    amount REAL NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
    invoice_ref TEXT NOT NULL DEFAULT '',
    reconciled INTEGER NOT NULL DEFAULT 0,
    reconciled_at TEXT NOT NULL DEFAULT '',
    statement_ref TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sepa_batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    batch_type TEXT NOT NULL CHECK (batch_type IN ('direct_debit', 'credit_transfer')),
    bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id),
    execution_date TEXT NOT NULL,
    total_amount REAL NOT NULL DEFAULT 0,
    items_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared', 'transmitted', 'settled')),
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS bank_statements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
    statement_name TEXT NOT NULL,
    statement_date TEXT NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    opening_balance REAL NOT NULL DEFAULT 0,
    closing_balance REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'csv')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'reconciled')),
    notes TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS bank_statement_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    statement_id INTEGER NOT NULL REFERENCES bank_statements(id) ON DELETE CASCADE,
    tx_date TEXT NOT NULL,
    description TEXT NOT NULL,
    reference TEXT NOT NULL DEFAULT '',
    direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
    amount REAL NOT NULL,
    running_balance REAL,
    match_status TEXT NOT NULL DEFAULT 'unmatched' CHECK (match_status IN ('unmatched', 'matched', 'ignored')),
    matched_journal_entry_id INTEGER REFERENCES journal_entries(id) ON DELETE SET NULL,
    matched_journal_ref TEXT NOT NULL DEFAULT '',
    matched_at TEXT NOT NULL DEFAULT '',
    matched_by TEXT NOT NULL DEFAULT '',
    match_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS accounting_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    account_class TEXT NOT NULL CHECK (account_class IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
    balance REAL NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS journal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    entry_date TEXT NOT NULL,
    journal_code TEXT NOT NULL DEFAULT 'GEN',
    description TEXT NOT NULL,
    debit_account_code TEXT NOT NULL,
    credit_account_code TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    exchange_rate REAL NOT NULL DEFAULT 1,
    original_amount REAL NOT NULL DEFAULT 0,
    source_ref TEXT NOT NULL DEFAULT '',
    project_id INTEGER,
    is_reversal INTEGER NOT NULL DEFAULT 0,
    reversed_entry_ref TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS fiscal_periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    closed_by TEXT NOT NULL DEFAULT '',
    closed_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS currencies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    symbol TEXT NOT NULL DEFAULT '$',
    exchange_rate REAL NOT NULL DEFAULT 1,
    is_base INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS currency_period_rates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    currency_code TEXT NOT NULL,
    fiscal_period_id INTEGER REFERENCES fiscal_periods(id) ON DELETE CASCADE,
    period_code TEXT NOT NULL DEFAULT '',
    effective_from TEXT NOT NULL,
    effective_to TEXT NOT NULL,
    exchange_rate REAL NOT NULL,
    closing_rate REAL NOT NULL DEFAULT 0,
    rate_source TEXT NOT NULL DEFAULT 'manual',
    notes TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(currency_code, effective_from, effective_to)
  );

  CREATE TABLE IF NOT EXISTS tax_rates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    rate REAL NOT NULL DEFAULT 0,
    tax_type TEXT NOT NULL DEFAULT 'both' CHECK (tax_type IN ('sales', 'purchase', 'both')),
    applies_to TEXT NOT NULL DEFAULT 'Standard Goods & Services',
    is_active INTEGER NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS project_budgets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    cost_code TEXT NOT NULL DEFAULT 'GEN-01',
    category TEXT NOT NULL DEFAULT 'Services & Labor',
    description TEXT NOT NULL DEFAULT '',
    planned_budget REAL NOT NULL DEFAULT 0,
    committed_amount REAL NOT NULL DEFAULT 0,
    hourly_cost_rate REAL NOT NULL DEFAULT 65,
    hourly_bill_rate REAL NOT NULL DEFAULT 145,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS fiscal_budgets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    fiscal_period_id INTEGER NOT NULL REFERENCES fiscal_periods(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Operating Expenses',
    department TEXT NOT NULL DEFAULT 'General',
    account_code TEXT NOT NULL DEFAULT '',
    planned_amount REAL NOT NULL DEFAULT 0,
    warning_threshold_pct REAL NOT NULL DEFAULT 85,
    critical_threshold_pct REAL NOT NULL DEFAULT 100,
    spend_source TEXT NOT NULL DEFAULT 'auto' CHECK (spend_source IN ('auto', 'gl_account', 'supplier_bills', 'payroll', 'bank_debits', 'expenses', 'manual')),
    manual_actual_amount REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS fixed_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Machinery & Equipment',
    acquisition_date TEXT NOT NULL,
    purchase_cost REAL NOT NULL DEFAULT 0,
    salvage_value REAL NOT NULL DEFAULT 0,
    useful_life_months INTEGER NOT NULL DEFAULT 60,
    depreciation_method TEXT NOT NULL DEFAULT 'straight_line' CHECK (depreciation_method IN ('straight_line', 'declining_balance')),
    accumulated_depreciation REAL NOT NULL DEFAULT 0,
    last_depreciation_date TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT 'Chicago HQ',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'fully_depreciated', 'disposed')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS recurring_invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    invoice_type TEXT NOT NULL DEFAULT 'customer' CHECK (invoice_type IN ('customer', 'supplier')),
    third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
    project_id INTEGER,
    title TEXT NOT NULL,
    frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('weekly', 'biweekly', 'monthly', 'quarterly', 'semi_annual', 'annual')),
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    next_run_date TEXT NOT NULL,
    due_days INTEGER NOT NULL DEFAULT 30,
    currency TEXT NOT NULL DEFAULT 'USD',
    lines_json TEXT NOT NULL DEFAULT '[]',
    subtotal_ht REAL NOT NULL DEFAULT 0,
    tax_total REAL NOT NULL DEFAULT 0,
    total_ttc REAL NOT NULL DEFAULT 0,
    auto_schedule INTEGER NOT NULL DEFAULT 1,
    auto_validate INTEGER NOT NULL DEFAULT 0,
    max_occurrences INTEGER,
    occurrences_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended')),
    last_generated_ref TEXT NOT NULL DEFAULT '',
    last_run_at TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS recurring_invoice_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recurring_invoice_id INTEGER NOT NULL,
    recurring_ref TEXT NOT NULL,
    invoice_id INTEGER,
    invoice_ref TEXT NOT NULL DEFAULT '',
    scheduled_date TEXT NOT NULL,
    executed_at TEXT NOT NULL DEFAULT (datetime('now')),
    trigger_mode TEXT NOT NULL DEFAULT 'auto_schedule' CHECK (trigger_mode IN ('auto_schedule', 'manual')),
    invoice_status TEXT NOT NULL DEFAULT 'draft',
    amount_ttc REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    message TEXT NOT NULL DEFAULT '',
    executed_by TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS donations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    donor_name TEXT NOT NULL,
    donor_email TEXT NOT NULL DEFAULT '',
    amount REAL NOT NULL,
    donation_date TEXT NOT NULL,
    payment_mode TEXT NOT NULL DEFAULT 'Bank Transfer',
    status TEXT NOT NULL DEFAULT 'promised' CHECK (status IN ('promised', 'received', 'cancelled')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    lender_name TEXT NOT NULL,
    principal_amount REAL NOT NULL,
    remaining_principal REAL NOT NULL,
    interest_rate REAL NOT NULL DEFAULT 4.5,
    term_months INTEGER NOT NULL DEFAULT 36,
    start_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paid_off')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    third_party_id INTEGER REFERENCES third_parties(id),
    subject TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Technical Support',
    severity TEXT NOT NULL DEFAULT 'normal' CHECK (severity IN ('low', 'normal', 'high', 'critical')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_customer', 'closed')),
    assignee_name TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    replies_json TEXT NOT NULL DEFAULT '[]',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS kb_articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Operations',
    content TEXT NOT NULL,
    is_public INTEGER NOT NULL DEFAULT 1,
    views INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    third_party_id INTEGER REFERENCES third_parties(id),
    start_date TEXT NOT NULL,
    due_date TEXT NOT NULL,
    budget_amount REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'on_hold', 'completed')),
    progress INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    ref TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    assignee_name TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'review', 'done')),
    estimated_hours REAL NOT NULL DEFAULT 0,
    logged_hours REAL NOT NULL DEFAULT 0,
    progress INTEGER NOT NULL DEFAULT 0,
    due_date TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS agenda_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    event_type TEXT NOT NULL DEFAULT 'meeting' CHECK (event_type IN ('meeting', 'call', 'deadline', 'intervention', 'holiday')),
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    organizer TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS org_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    event_date TEXT NOT NULL,
    venue TEXT NOT NULL DEFAULT '',
    capacity INTEGER NOT NULL DEFAULT 100,
    registered_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'full', 'completed')),
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS surveys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    question TEXT NOT NULL,
    options_json TEXT NOT NULL DEFAULT '[]',
    votes_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS event_guest_forms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    org_event_id INTEGER REFERENCES org_events(id) ON DELETE SET NULL,
    event_name TEXT NOT NULL,
    event_date_display TEXT NOT NULL,
    event_start_date TEXT NOT NULL DEFAULT '',
    event_end_date TEXT NOT NULL DEFAULT '',
    venue TEXT NOT NULL DEFAULT '',
    sheet_title TEXT NOT NULL DEFAULT 'CLIENT INFORMATION SHEET',
    company_subtitle TEXT NOT NULL DEFAULT 'KS CROSS ASIA TECHNOLOGIES INC.',
    show_logo INTEGER NOT NULL DEFAULT 1,
    title_color TEXT NOT NULL DEFAULT '#EAB308',
    date_color TEXT NOT NULL DEFAULT '#1D4ED8',
    fields_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS event_guest_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    form_id INTEGER NOT NULL REFERENCES event_guest_forms(id) ON DELETE CASCADE,
    submitted_date TEXT NOT NULL,
    company_name TEXT NOT NULL DEFAULT '',
    last_name TEXT NOT NULL DEFAULT '',
    first_name TEXT NOT NULL DEFAULT '',
    contact_no TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    position TEXT NOT NULL DEFAULT '',
    contact_person TEXT NOT NULL DEFAULT '',
    interest_notes TEXT NOT NULL DEFAULT '',
    responses_json TEXT NOT NULL DEFAULT '{}',
    lead_status TEXT NOT NULL DEFAULT 'new' CHECK (lead_status IN ('new', 'contacted', 'qualified', 'converted_crm', 'archived')),
    converted_party_id INTEGER REFERENCES third_parties(id) ON DELETE SET NULL,
    source TEXT NOT NULL DEFAULT 'staff_entry',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS crm_web_forms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    headline TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    submit_label TEXT NOT NULL DEFAULT 'Send Inquiry',
    success_message TEXT NOT NULL DEFAULT 'Thank you! Our team has received your inquiry and will follow up shortly.',
    redirect_url TEXT NOT NULL DEFAULT '',
    default_party_type TEXT NOT NULL DEFAULT 'prospect' CHECK (default_party_type IN ('prospect', 'customer', 'supplier', 'customer_supplier')),
    auto_create_crm INTEGER NOT NULL DEFAULT 1,
    accent_color TEXT NOT NULL DEFAULT '#C2410C',
    theme_mode TEXT NOT NULL DEFAULT 'light' CHECK (theme_mode IN ('light', 'dark', 'auto')),
    border_radius TEXT NOT NULL DEFAULT 'rounded' CHECK (border_radius IN ('sharp', 'rounded', 'soft')),
    allowed_origins TEXT NOT NULL DEFAULT '*',
    fields_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS crm_web_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    form_id INTEGER NOT NULL REFERENCES crm_web_forms(id) ON DELETE CASCADE,
    company_name TEXT NOT NULL DEFAULT '',
    contact_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    job_title TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    responses_json TEXT NOT NULL DEFAULT '{}',
    source_origin TEXT NOT NULL DEFAULT '',
    lead_status TEXT NOT NULL DEFAULT 'new' CHECK (lead_status IN ('new', 'reviewed', 'converted', 'archived')),
    third_party_id INTEGER REFERENCES third_parties(id) ON DELETE SET NULL,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    department TEXT NOT NULL DEFAULT 'Operations',
    job_title TEXT NOT NULL DEFAULT '',
    employment_type TEXT NOT NULL DEFAULT 'Full-Time',
    hire_date TEXT NOT NULL,
    annual_salary REAL NOT NULL DEFAULT 75000,
    leave_balance_days REAL NOT NULL DEFAULT 20,
    tax_id TEXT NOT NULL DEFAULT '',
    bank_account TEXT NOT NULL DEFAULT '',
    emergency_contact TEXT NOT NULL DEFAULT '',
    job_history_json TEXT NOT NULL DEFAULT '[]',
    tax_documents_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_leave', 'terminated')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS leave_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    leave_type TEXT NOT NULL DEFAULT 'Paid Time Off' CHECK (leave_type IN ('Paid Time Off', 'Sick Leave', 'Parental', 'Unpaid')),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    days REAL NOT NULL DEFAULT 1,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    reviewed_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS expense_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT 'Travel',
    expense_date TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    tax_amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    exchange_rate REAL NOT NULL DEFAULT 1,
    base_amount REAL NOT NULL DEFAULT 0,
    department TEXT NOT NULL DEFAULT 'Operations',
    department_head_email TEXT NOT NULL DEFAULT '',
    merchant TEXT NOT NULL DEFAULT '',
    receipt_ref TEXT NOT NULL DEFAULT '',
    project_id INTEGER,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft', 'submitted', 'approved', 'paid', 'rejected')),
    approved_by TEXT NOT NULL DEFAULT '',
    submitted_by_email TEXT NOT NULL DEFAULT '',
    submitted_at TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT NOT NULL DEFAULT '',
    reviewed_at TEXT NOT NULL DEFAULT '',
    decision_notes TEXT NOT NULL DEFAULT '',
    paid_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS workflow_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipient_email TEXT NOT NULL DEFAULT '',
    recipient_role TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL CHECK (event_type IN ('expense_submitted', 'expense_approved', 'expense_rejected', 'expense_paid')),
    entity_type TEXT NOT NULL DEFAULT 'expense_report',
    entity_id INTEGER NOT NULL DEFAULT 0,
    entity_ref TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS job_postings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT 'Engineering',
    location TEXT NOT NULL DEFAULT 'Remote / HQ',
    contract_type TEXT NOT NULL DEFAULT 'Full-Time',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'closed')),
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    stage TEXT NOT NULL DEFAULT 'applied' CHECK (stage IN ('applied', 'screening', 'interview', 'offer', 'hired', 'rejected')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS timesheets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    project_id INTEGER REFERENCES projects(id),
    work_date TEXT NOT NULL,
    hours REAL NOT NULL DEFAULT 8,
    task_label TEXT NOT NULL DEFAULT '',
    billable INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS attendance_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    work_date TEXT NOT NULL,
    clock_in TEXT NOT NULL DEFAULT '09:00',
    clock_out TEXT NOT NULL DEFAULT '',
    shift_name TEXT NOT NULL DEFAULT 'Day Shift (09:00–17:30)',
    regular_hours REAL NOT NULL DEFAULT 8,
    overtime_hours REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'late', 'remote', 'absent', 'approved')),
    notes TEXT NOT NULL DEFAULT '',
    approved_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS shift_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    shift_name TEXT NOT NULL DEFAULT 'Standard Day Shift',
    start_time TEXT NOT NULL DEFAULT '09:00',
    end_time TEXT NOT NULL DEFAULT '17:30',
    work_days TEXT NOT NULL DEFAULT 'Mon–Fri',
    location TEXT NOT NULL DEFAULT 'HQ / Hybrid',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS payroll_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    pay_period TEXT NOT NULL,
    pay_date TEXT NOT NULL,
    total_gross REAL NOT NULL DEFAULT 0,
    total_deductions REAL NOT NULL DEFAULT 0,
    total_net REAL NOT NULL DEFAULT 0,
    employee_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'processed' CHECK (status IN ('draft', 'processed', 'paid')),
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS payslips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    payroll_run_id INTEGER NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    pay_period TEXT NOT NULL,
    gross_pay REAL NOT NULL DEFAULT 0,
    tax_deduction REAL NOT NULL DEFAULT 0,
    social_deduction REAL NOT NULL DEFAULT 0,
    health_deduction REAL NOT NULL DEFAULT 0,
    other_deductions REAL NOT NULL DEFAULT 0,
    net_pay REAL NOT NULL DEFAULT 0,
    direct_deposit_ref TEXT NOT NULL DEFAULT '',
    payment_method TEXT NOT NULL DEFAULT 'Direct Deposit',
    status TEXT NOT NULL DEFAULT 'generated' CHECK (status IN ('generated', 'paid')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS benefit_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Health Insurance',
    employer_contribution REAL NOT NULL DEFAULT 0,
    employee_contribution REAL NOT NULL DEFAULT 0,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS benefit_enrollments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    plan_id INTEGER NOT NULL REFERENCES benefit_plans(id) ON DELETE CASCADE,
    coverage_tier TEXT NOT NULL DEFAULT 'Employee Only',
    enrollment_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'cancelled')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS onboarding_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    employee_id INTEGER REFERENCES employees(id) ON DELETE CASCADE,
    candidate_id INTEGER REFERENCES candidates(id) ON DELETE SET NULL,
    task_title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Identity & Tax Forms',
    due_date TEXT NOT NULL,
    assignee_name TEXT NOT NULL DEFAULT 'HR Operations',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS kpi_evaluations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    evaluator_name TEXT NOT NULL DEFAULT '',
    review_period TEXT NOT NULL,
    period_start TEXT NOT NULL DEFAULT '',
    period_end TEXT NOT NULL DEFAULT '',
    metrics_json TEXT NOT NULL DEFAULT '[]',
    overall_score REAL NOT NULL DEFAULT 0,
    rating_label TEXT NOT NULL DEFAULT 'Meets Expectations',
    strengths TEXT NOT NULL DEFAULT '',
    improvement_plan TEXT NOT NULL DEFAULT '',
    employee_comments TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'self_review', 'submitted', 'approved')),
    reviewed_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS hr_compliance_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Labor Law',
    jurisdiction TEXT NOT NULL DEFAULT 'Federal / State',
    due_date TEXT NOT NULL,
    owner_name TEXT NOT NULL DEFAULT 'HR Compliance',
    compliance_rate REAL NOT NULL DEFAULT 100,
    status TEXT NOT NULL DEFAULT 'compliant' CHECK (status IN ('compliant', 'due_soon', 'action_required')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS edm_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    folder TEXT NOT NULL DEFAULT 'General',
    mime_type TEXT NOT NULL DEFAULT 'text/plain',
    size_bytes INTEGER NOT NULL DEFAULT 0,
    tags TEXT NOT NULL DEFAULT '',
    content_text TEXT NOT NULL DEFAULT '',
    uploaded_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS bookmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'ERP Shortcuts',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS email_campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    subject TEXT NOT NULL,
    target_segment TEXT NOT NULL DEFAULT 'all_customers',
    body_text TEXT NOT NULL,
    recipient_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent')),
    sent_at TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS collected_emails (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    snippet TEXT NOT NULL,
    matched_party TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'unprocessed' CHECK (status IN ('unprocessed', 'converted_ticket', 'archived')),
    received_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS integrations_config (
    config_key TEXT PRIMARY KEY,
    config_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS system_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    app_name TEXT NOT NULL DEFAULT 'KSCAT-ERP',
    company_name TEXT NOT NULL DEFAULT 'KS Cross Asia Technologies Inc.',
    company_email TEXT NOT NULL DEFAULT 'info@kscat-erp.example',
    company_phone TEXT NOT NULL DEFAULT '+63 2 8555 0190',
    company_address TEXT NOT NULL DEFAULT 'BGC Corporate Center, Taguig, Metro Manila',
    tax_id TEXT NOT NULL DEFAULT 'TIN-009-482-110-000',
    default_currency TEXT NOT NULL DEFAULT 'USD',
    default_tax_rate REAL NOT NULL DEFAULT 12.0,
    default_payment_terms TEXT NOT NULL DEFAULT 'Net 30',
    default_incoterm TEXT NOT NULL DEFAULT 'FOB',
    fiscal_year_start INTEGER NOT NULL DEFAULT 1,
    date_format TEXT NOT NULL DEFAULT 'MMM d, yyyy',
    theme_preset TEXT NOT NULL DEFAULT 'terracotta',
    theme_accent TEXT NOT NULL DEFAULT '#c2410c',
    theme_surface TEXT NOT NULL DEFAULT 'zinc',
    theme_mode TEXT NOT NULL DEFAULT 'light',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;

async function ensureColumn(db: DbClient, table: string, column: string, definition: string): Promise<void> {
  const cols = (await db.prepare(`PRAGMA table_info(${table})`).all()) as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    (await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`));
  }
}

export async function ensureDefaults(db: DbClient): Promise<void> {
  const roleCountRow = (await db.prepare('SELECT COUNT(*) as cnt FROM roles').get()) as { cnt: number };
  if (roleCountRow.cnt === 0) {
    const insertRole = db.prepare(
      `INSERT INTO roles (slug, name, description, permissions_json, require_mfa, is_system)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const r of DEFAULT_ROLES) {
      (await insertRole.run(
        r.slug,
        r.name,
        r.description,
        JSON.stringify(r.permissions),
        r.requireMfa ? 1 : 0,
        r.isSystem ? 1 : 0
      ));
    }
  } else {
    // Keep super_admin aligned with newly introduced permission modules
    const superDef = DEFAULT_ROLES.find((r) => r.slug === 'super_admin');
    if (superDef) {
      const existingSuper = (await db
        .prepare("SELECT id, permissions_json FROM roles WHERE slug = 'super_admin'")
        .get()) as { id: number; permissions_json: string } | undefined;
      if (existingSuper) {
        try {
          const parsed = JSON.parse(existingSuper.permissions_json) as Record<string, string[]>;
          if (!parsed.manufacturing || !parsed.pos || !parsed.hr || !parsed.tools || !parsed.support) {
            (await db.prepare('UPDATE roles SET permissions_json = ? WHERE id = ?').run(
              JSON.stringify(superDef.permissions),
              existingSuper.id
            ));
          }
        } catch {
          (await db.prepare('UPDATE roles SET permissions_json = ? WHERE id = ?').run(
            JSON.stringify(superDef.permissions),
            existingSuper.id
          ));
        }
      }
    }
  }

  const policyRow = (await db.prepare('SELECT id FROM security_policy WHERE id = 1').get());
  if (!policyRow) {
    (await db.prepare(
      `INSERT INTO security_policy (id, max_failed_attempts, lockout_minutes, session_ttl_hours, enforce_mfa_global, min_password_length)
       VALUES (1, 5, 15, 12, 0, 10)`
    ).run());
  }

  const sysSettingsRow = (await db.prepare('SELECT id FROM system_settings WHERE id = 1').get());
  if (!sysSettingsRow) {
    (await db.prepare(
      `INSERT INTO system_settings (id, app_name, company_name) VALUES (1, 'KSCAT-ERP', 'KS Cross Asia Technologies Inc.')`
    ).run());
  }

  const insertMod = db.prepare(
    `INSERT OR IGNORE INTO modules_config (module_key, name, category, description, enabled, locked)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const m of DEFAULT_OPTIONAL_MODULES) {
    (await insertMod.run(m.module_key, m.name, m.category, m.description, m.enabled ? 1 : 0, m.locked));
  }

  const acctCount = (await db.prepare('SELECT COUNT(*) as cnt FROM accounting_accounts').get()) as { cnt: number };
  if (acctCount.cnt === 0) {
    const insAcct = db.prepare(
      `INSERT INTO accounting_accounts (code, label, account_class, balance) VALUES (?, ?, ?, ?)`
    );
    (await insAcct.run('1010', 'Operating Cash & Checking', 'asset', 366370.8));
    (await insAcct.run('1200', 'Accounts Receivable', 'asset', 9292.0));
    (await insAcct.run('1400', 'Merchandise Inventory', 'asset', 26840.0));
    (await insAcct.run('2000', 'Accounts Payable', 'liability', 8448.0));
    (await insAcct.run('2200', 'VAT / Sales Tax Payable', 'liability', 2196.8));
    (await insAcct.run('2500', 'Long-Term Debt & Loans', 'liability', 42000.0));
    (await insAcct.run('3000', 'Retained Earnings & Capital', 'equity', 348414.0));
    (await insAcct.run('4000', 'Hardware & Product Sales', 'revenue', 18024.0));
    (await insAcct.run('4100', 'SaaS & Commissioning Services', 'revenue', 8260.0));
    (await insAcct.run('4500', 'Foundation Donations & Grants', 'revenue', 3500.0));
    (await insAcct.run('5000', 'Cost of Goods Sold', 'expense', 7040.0));
    (await insAcct.run('6100', 'Facilities & Warehouse Lease', 'expense', 6800.0));
    (await insAcct.run('6200', 'Payroll & Benefits', 'expense', 14500.0));
  }

  const defaultIntegrations: Record<string, Record<string, unknown>> = {
    ldap: {
      enabled: false,
      host: 'ldaps://directory.corp.internal',
      port: 636,
      baseDn: 'dc=kscat,dc=corp',
      bindDn: 'cn=erp-sync,ou=services,dc=kscat,dc=corp',
      hasBindSecret: false,
      userFilter: '(uid={{username}})',
    },
    click_to_dial: {
      enabled: true,
      scheme: 'tel:',
      providerName: 'System Softphone / SIP',
      prefix: '',
    },
    payment_gateways: {
      stripe: { enabled: true, mode: 'live_env', webhookPath: '/api/webhooks/stripe', envVarHint: 'STRIPE_SECRET_KEY' },
      paypal: { enabled: true, mode: 'rest_v2', clientId: 'sandbox-kscat-merchant', envVarHint: 'PAYPAL_CLIENT_SECRET' },
      paybox: { enabled: false, siteId: '1999888', rank: '32', hmacConfigured: false },
    },
    social: {
      linkedin: 'https://www.linkedin.com',
      x: 'https://x.com',
      github: 'https://github.com/Dolibarr/dolibarr',
    },
    rss: {
      feeds: [
        { id: 'dolibarr-releases', label: 'Dolibarr ERP GitHub Releases', url: 'https://github.com/Dolibarr/dolibarr/releases.atom' },
      ],
    },
    email_collector: {
      enabled: true,
      imapHost: 'imap.kscat-erp.example',
      imapPort: 993,
      mailbox: 'INBOX/Support',
      autoCreateTicket: true,
    },
  };

  const insInt = db.prepare(`INSERT OR IGNORE INTO integrations_config (config_key, config_json) VALUES (?, ?)`);
  for (const [k, v] of Object.entries(defaultIntegrations)) {
    (await insInt.run(k, JSON.stringify(v)));
  }
}

export async function getEnabledModulesMap(db: DbClient): Promise<Record<string, boolean>> {
  const rows = (await db.prepare('SELECT module_key, enabled FROM modules_config').all()) as Array<{
    module_key: string;
    enabled: number;
  }>;
  const map: Record<string, boolean> = {};
  for (const r of rows) {
    map[r.module_key] = r.enabled === 1;
  }
  return map;
}

export async function seedExtendedBusinessData(db: DbClient, actorEmail: string): Promise<void> {
  const oppCount = (await db.prepare('SELECT COUNT(*) as cnt FROM opportunities').get()) as { cnt: number };
  if (oppCount.cnt > 0) return;

  const parties = (await db.prepare('SELECT id, name, party_type FROM third_parties ORDER BY id ASC').all()) as Array<{
    id: number;
    name: string;
    party_type: string;
  }>;
  const products = (await db.prepare('SELECT id, ref, name, sell_price FROM products ORDER BY id ASC').all()) as Array<{
    id: number;
    ref: string;
    name: string;
    sell_price: number;
  }>;
  const warehouses = (await db.prepare('SELECT id, name FROM warehouses ORDER BY id ASC').all()) as Array<{
    id: number;
    name: string;
  }>;
  const salesOrders = (await db.prepare('SELECT id, ref, warehouse_id FROM sales_orders ORDER BY id ASC').all()) as Array<{
    id: number;
    ref: string;
    warehouse_id: number;
  }>;
  const banks = (await db.prepare('SELECT id FROM bank_accounts ORDER BY id ASC').all()) as Array<{ id: number }>;
  const projects = (await db.prepare('SELECT id FROM projects ORDER BY id ASC').all()) as Array<{ id: number }>;

  if (parties.length === 0 || products.length === 0 || warehouses.length === 0) return;

  const p1 = parties[0].id;
  const p2 = (parties[1] ?? parties[0]).id;
  const p3 = (parties[2] ?? parties[0]).id;
  const sup = (parties.find((p) => p.party_type === 'supplier') ?? parties[0]).id;
  const w1 = warehouses[0].id;
  const w2 = (warehouses[1] ?? warehouses[0]).id;
  const pr1 = products[0].id;
  const pr2 = (products[1] ?? products[0]).id;
  const pr3 = (products[2] ?? products[0]).id;
  const pr4 = (products[3] ?? products[0]).id;
  const b1 = banks[0]?.id ?? 1;
  const pj1 = projects[0]?.id ?? null;

  (await db.exec('BEGIN'));
  try {
    // Barcodes on existing products
    (await db.prepare(`UPDATE products SET barcode = '3760024810014' WHERE id = ? AND barcode = ''`).run(pr1));
    (await db.prepare(`UPDATE products SET barcode = '3760024810021' WHERE id = ? AND barcode = ''`).run(pr2));
    (await db.prepare(`UPDATE products SET barcode = '3760024810038' WHERE id = ? AND barcode = ''`).run(pr3));
    (await db.prepare(`UPDATE products SET barcode = '3760024810045' WHERE id = ? AND barcode = ''`).run(pr4));

    // Members & Partnerships
    (await db.prepare(
      `INSERT INTO members (ref, full_name, organization, member_type, email, phone, subscription_fee, start_date, expiry_date, status, notes)
       VALUES
       ('MEM2611-0001', 'Elena Vance', 'Open Industrial Alliance', 'Foundation Patron', 'e.vance@oia-foundation.example', '+1 (312) 555-0181', 450, '2026-01-15', '2027-01-15', 'active', 'Annual sustaining patron member.'),
       ('MEM2611-0002', 'Tomasz Kowalczyk', 'Northwind Manufacturing Co.', 'Corporate', 't.kowalczyk@northwind-mfg.example', '+1 (312) 555-0192', 250, '2026-03-01', '2027-03-01', 'active', 'Corporate technical council delegate.')`
    ).run());

    (await db.prepare(
      `INSERT INTO partnerships (ref, third_party_id, partner_tier, commission_pct, start_date, end_date, status, notes)
       VALUES
       ('PTN2611-0001', ?, 'Gold', 12.5, '2026-01-01', '2027-12-31', 'active', 'DACH regional value-added reseller agreement.'),
       ('PTN2611-0002', ?, 'Silver', 8.0, '2026-06-01', '2027-06-01', 'active', 'Cold-chain telemetry referral partnership.')`
    ).run(p2, p3));

    // Lots & Variants
    (await db.prepare(
      `INSERT INTO product_lots (product_id, warehouse_id, lot_number, serial_number, quantity, manufacture_date, expiry_date, status)
       VALUES
       (?, ?, 'LOT-GW26-A1', 'SN-X4-88201..88242', 42, '2026-09-10', '', 'available'),
       (?, ?, 'LOT-TP26-C9', 'SN-PT-4410..4432', 22, '2026-10-05', '2028-10-05', 'available')`
    ).run(pr1, w1, pr4, w1));

    (await db.prepare(
      `INSERT INTO product_variants (product_id, sku_suffix, attribute_name, attribute_value, price_delta, stock_qty, barcode)
       VALUES
       (?, 'LTE-EU', 'Modem Region', 'EU Multi-Band LTE', 35, 12, '3760024810019'),
       (?, 'POE-24V', 'Power Input', '24V PoE+ Industrial', 20, 18, '3760024810028')`
    ).run(pr1, pr2));

    // Workstations, BOMs & Manufacturing Orders
    const ws1 = Number(
      (await db.prepare(
        `INSERT INTO workstations (ref, name, location, hourly_cost, capacity_per_day, status)
         VALUES ('WS-ASM-01', 'Electronics Final Assembly Bay A', 'Chicago Plant Floor 2', 85, 8, 'operational')`
      ).run()).lastInsertRowid
    );
    const ws2 = Number(
      (await db.prepare(
        `INSERT INTO workstations (ref, name, location, hourly_cost, capacity_per_day, status)
         VALUES ('WS-CAL-02', 'Sensor Calibration & Burn-In Rig', 'Chicago QA Lab', 72, 10, 'operational')`
      ).run()).lastInsertRowid
    );

    const bom1 = Number(
      (await db.prepare(
        `INSERT INTO boms (ref, product_id, workstation_id, label, output_qty, components_json, estimated_minutes, status)
         VALUES ('BOM-X4-STD', ?, ?, 'Standard Edge Gateway X4 Assembly', 1, ?, 45, 'active')`
      ).run(
        pr1,
        ws1,
        JSON.stringify([
          { productId: pr2, ref: 'PRD-1002', name: 'Optical Flow Conveyor Sensor', qty: 1 },
          { productId: pr3, ref: 'PRD-1003', name: '48V Redundant Power Module', qty: 1 },
        ])
      )).lastInsertRowid
    );

    (await db.prepare(
      `INSERT INTO manufacturing_orders (ref, bom_id, product_id, warehouse_id, workstation_id, qty_planned, qty_produced, scheduled_date, status, notes, created_by)
       VALUES ('MO2611-0001', ?, ?, ?, ?, 4, 0, '2026-11-28', 'validated', 'Q4 fulfillment batch for Northwind expansion.', ?)`
    ).run(bom1, pr1, w1, ws1, actorEmail));

    // Opportunities, Shipments, Contracts, Interventions, Supplier RFQs
    (await db.prepare(
      `INSERT INTO opportunities (ref, third_party_id, title, stage, probability, amount, close_date, owner_name, notes)
       VALUES
       ('OPP2611-0001', ?, 'Cold-Chain Fleet Telemetry Phase 2', 'negotiation', 75, 28400, '2026-12-15', 'Sales Desk', 'Final technical review scheduled.'),
       ('OPP2611-0002', ?, 'Automated Pallet Line Sensors (6x Warehouses)', 'proposition', 55, 42000, '2027-01-10', 'Sales Desk', 'Proposal PR2611-0003 submitted.')`
    ).run(p3, p2));

    if (salesOrders[0]) {
      (await db.prepare(
        `INSERT INTO shipments (ref, sales_order_id, warehouse_id, carrier, tracking_number, ship_date, weight_kg, status, notes)
         VALUES ('SH2611-0001', ?, ?, 'DHL Freight', 'DHL-8841209341', '2026-11-08', 18.4, 'delivered', 'Signed at Chicago receiving dock.')`
      ).run(salesOrders[0].id, salesOrders[0].warehouse_id));
    }

    (await db.prepare(
      `INSERT INTO contracts (ref, third_party_id, title, billing_cycle, recurring_amount, start_date, next_billing_date, status, notes)
       VALUES
       ('CTR2611-0001', ?, '24/7 Industrial Telemetry SLA & Cloud Retention', 'monthly', 960, '2026-06-01', '2026-12-01', 'active', 'Auto-renews annually with 30-day notice.'),
       ('CTR2611-0002', ?, 'Munich Depot Priority Hardware Replacement', 'quarterly', 2400, '2026-10-01', '2027-01-01', 'active', 'Covers 4-hour European courier dispatch.')`
    ).run(p1, p2));

    (await db.prepare(
      `INSERT INTO interventions (ref, third_party_id, title, technician_name, scheduled_date, duration_hours, status, notes)
       VALUES ('INT2611-0001', ?, 'Line-4 Optical Calibration & Firmware Patch', 'Marcus Chen', '2026-11-29', 4.5, 'planned', 'Bring spare PT1000 calibration harness.')`
    ).run(p1));

    (await db.prepare(
      `INSERT INTO supplier_rfqs (ref, third_party_id, title, request_date, deadline_date, incoterm, lines_json, estimated_total, status, notes)
       VALUES ('RFQ2611-0001', ?, 'Q1 Enclosure & 48V PSU Volume Quote', '2026-11-18', '2026-12-02', 'DDP', ?, 9200, 'open', 'Requesting tiered pricing for 100+ units.')`
    ).run(
      sup,
      JSON.stringify([{ productId: pr3, ref: 'PRD-1003', label: '48V Redundant Power Module', qty: 100, unitPrice: 72, discountPct: 0, taxRate: 20 }])
    ));

    // SEPA, Journal Entries, Donations, Loans
    (await db.prepare(
      `INSERT INTO sepa_batches (ref, batch_type, bank_account_id, execution_date, total_amount, items_json, status, created_by)
       VALUES ('SEPA2611-0001', 'credit_transfer', ?, '2026-11-30', 8448.0, ?, 'prepared', ?)`
    ).run(
      b1,
      JSON.stringify([{ partyName: 'Kestrel Precision Components', iban: 'DE89370400440532013000', invoiceRef: 'SI2611-0001', amount: 8448.0 }]),
      actorEmail
    ));

    (await db.prepare(
      `INSERT INTO journal_entries (ref, entry_date, journal_code, description, debit_account_code, credit_account_code, amount, source_ref, created_by)
       VALUES
       ('JRN2611-0001', '2026-11-12', 'SAL', 'Customer Invoice IN2611-0001 Revenue Recognition', '1200', '4000', 7364.0, 'IN2611-0001', ?),
       ('JRN2611-0002', '2026-11-14', 'BNK', 'Customer Settlement IN2611-0001', '1010', '1200', 8836.8, 'IN2611-0001', ?),
       ('JRN2611-0003', '2026-11-14', 'PUR', 'Supplier Bill SI2611-0001 Inventory Intake', '1400', '2000', 7040.0, 'SI2611-0001', ?)`
    ).run(actorEmail, actorEmail, actorEmail));

    (await db.prepare(
      `INSERT INTO donations (ref, donor_name, donor_email, amount, donation_date, payment_mode, status, notes)
       VALUES ('DON2611-0001', 'Open Industrial Alliance', 'grants@oia-foundation.example', 3500, '2026-11-04', 'SEPA Transfer', 'received', 'Annual open-hardware calibration grant.')`
    ).run());

    (await db.prepare(
      `INSERT INTO loans (ref, label, lender_name, principal_amount, remaining_principal, interest_rate, term_months, start_date, status)
       VALUES ('LN2611-0001', 'CNC & Calibration Lab Equipment Facility', 'Silicon Valley Commercial Bank', 60000, 42000, 4.25, 48, '2025-07-01', 'active')`
    ).run());

    // Tickets & KB
    (await db.prepare(
      `INSERT INTO tickets (ref, third_party_id, subject, category, severity, status, assignee_name, message, replies_json, created_by)
       VALUES
       ('TCK2611-0001', ?, 'LTE failover delay on Edge Gateway #4', 'Hardware', 'high', 'in_progress', 'Field Engineering', 'Unit took 45 seconds to switch from Ethernet to secondary LTE SIM during maintenance window.', ?, ?),
       ('TCK2611-0002', ?, 'Request additional API webhook token for Munich depot', 'Cloud Telemetry', 'normal', 'open', 'Platform Ops', 'Please issue read-only webhook credentials for Bavarian warehouse WMS integration.', '[]', ?)`
    ).run(
      p1,
      JSON.stringify([{ author: 'Field Engineering', date: '2026-11-22', text: 'Recommended updating cellular keepalive interval to 10s in Gateway firmware v4.2.' }]),
      actorEmail,
      p2,
      actorEmail
    ));

    (await db.prepare(
      `INSERT INTO kb_articles (ref, title, category, content, is_public, views)
       VALUES
       ('KB-101', 'Configuring Fast LTE Failover on Edge Gateway X4', 'Hardware', 'Set WAN Health Probe Interval to 5s and Failure Threshold to 2 packets in the Gateway Console under Network > Failover.', 1, 148),
       ('KB-102', 'SEPA ISO 20022 Export & Bank Reconciliation Checklist', 'Finance', 'Validate supplier IBANs under Third Parties, batch open bills under Billing > SEPA, and export the pain.001 XML package for treasury upload.', 1, 92)`
    ).run());

    // Collaboration: Agenda Events, Org Events, Surveys
    (await db.prepare(
      `INSERT INTO agenda_events (uid, title, event_type, start_at, end_at, location, organizer, description)
       VALUES
       ('meridian-evt-101@erp', 'Q4 Supply Chain & Inventory Review', 'meeting', '2026-11-27T10:00:00', '2026-11-27T11:30:00', 'HQ Boardroom / Meet', 'Operations Lead', 'Review low-stock triggers for PSU-48V and Cold-Chain Probes.'),
       ('meridian-evt-102@erp', 'Line-4 Field Calibration Window', 'intervention', '2026-11-29T09:00:00', '2026-11-29T13:30:00', 'Chicago Plant', 'Marcus Chen', 'On-site optical calibration.')`
    ).run());

    (await db.prepare(
      `INSERT INTO org_events (ref, title, event_date, venue, capacity, registered_count, status, description)
       VALUES ('EVT2611-0001', 'Industrial Telemetry & Dolibarr Automation Summit', '2026-12-12', 'Chicago Merchandise Mart', 120, 64, 'open', 'Customer showcase and live hardware workshop.')`
    ).run());

    (await db.prepare(
      `INSERT INTO surveys (ref, title, question, options_json, votes_json, status)
       VALUES ('SRV2611-0001', 'Q1 Customer Portal Priorities', 'Which self-service portal capability should ship first in Q1?', ?, ?, 'open')`
    ).run(
      JSON.stringify(['Online Invoice PDF + Stripe Pay', 'Live Shipment Tracking Map', 'RMA & Warranty Claim Form']),
      JSON.stringify({ 'Online Invoice PDF + Stripe Pay': 14, 'Live Shipment Tracking Map': 9, 'RMA & Warranty Claim Form': 6 })
    ));

    // HR: Employees, Leave, Expenses, Recruitment, Timesheets
    const emp1 = Number(
      (await db.prepare(
        `INSERT INTO employees (ref, full_name, email, phone, department, job_title, hire_date, annual_salary, leave_balance_days, status)
         VALUES ('EMP-001', 'Marcus Chen', 'm.chen@meridian-erp.example', '+1 (312) 555-0133', 'Field Engineering', 'Lead Commissioning Engineer', '2024-03-15', 108000, 18.5, 'active')`
      ).run()).lastInsertRowid
    );
    const emp2 = Number(
      (await db.prepare(
        `INSERT INTO employees (ref, full_name, email, phone, department, job_title, hire_date, annual_salary, leave_balance_days, status)
         VALUES ('EMP-002', 'Sofia Alvarez', 's.alvarez@meridian-erp.example', '+1 (312) 555-0155', 'Finance & Accounting', 'Senior Controller', '2023-09-01', 118000, 21, 'active')`
      ).run()).lastInsertRowid
    );

    (await db.prepare(
      `INSERT INTO leave_requests (ref, employee_id, leave_type, start_date, end_date, days, reason, status, reviewed_by)
       VALUES ('LVR2611-0001', ?, 'Paid Time Off', '2026-12-22', '2026-12-24', 3, 'Holiday travel', 'pending', '')`
    ).run(emp1));

    (await db.prepare(
      `INSERT INTO expense_reports (ref, employee_id, category, expense_date, amount, tax_amount, description, status, approved_by)
       VALUES ('EXP2611-0001', ?, 'Travel & Lodging', '2026-11-16', 482.5, 48.25, 'Customer commissioning visit — Northwind Line-4', 'submitted', '')`
    ).run(emp1));

    const job1 = Number(
      (await db.prepare(
        `INSERT INTO job_postings (ref, title, department, location, contract_type, status, description)
         VALUES ('JOB2611-0001', 'Embedded Firmware & IIoT Engineer', 'Engineering', 'Chicago / Hybrid', 'Full-Time', 'open', 'Maintain Edge Gateway X4 RTOS drivers and MQTT telemetry pipelines.')`
      ).run()).lastInsertRowid
    );

    (await db.prepare(
      `INSERT INTO candidates (job_id, full_name, email, phone, stage, notes)
       VALUES
       (?, 'Priya Nair', 'priya.nair@example.com', '+1 (312) 555-0177', 'interview', 'Strong STM32 and industrial Modbus experience.'),
       (?, 'Daniel Brooks', 'd.brooks@example.com', '+1 (415) 555-0112', 'screening', 'Background in embedded Linux telemetry.')`
    ).run(job1, job1));

    (await db.prepare(
      `INSERT INTO timesheets (employee_id, project_id, work_date, hours, task_label, billable)
       VALUES
       (?, ?, '2026-11-21', 7.5, 'Conveyor B optical sensor calibration', 1),
       (?, NULL, '2026-11-21', 8.0, 'November SEPA batch & VAT reconciliation', 0)`
    ).run(emp1, pj1, emp2));

    // EDM, Bookmarks, Mass Email, Collected Emails
    (await db.prepare(
      `INSERT INTO edm_documents (ref, title, folder, mime_type, size_bytes, tags, content_text, uploaded_by)
       VALUES
       ('DOC2611-0001', 'ISO-9001 Warehouse Receiving SOP v3.2', 'Operations/SOP', 'text/markdown', 2480, 'sop,warehouse,iso9001', 'Verify lot serial range against PO before booking inbound stock movement.', ?),
       ('DOC2611-0002', 'SEPA Creditor Identifier Mandate Template', 'Finance/Compliance', 'text/plain', 1640, 'sepa,banking,compliance', 'Standard Core Direct Debit mandate notice for European B2B accounts.', ?)`
    ).run(actorEmail, actorEmail));

    (await db.prepare(
      `INSERT INTO bookmarks (title, url, category, created_by)
       VALUES
       ('Dolibarr ERP Official Repository', 'https://github.com/Dolibarr/dolibarr', 'Reference', ?),
       ('European Payments Council SEPA Guidelines', 'https://www.europeanpaymentscouncil.eu', 'Finance', ?)`
    ).run(actorEmail, actorEmail));

    (await db.prepare(
      `INSERT INTO email_campaigns (ref, subject, target_segment, body_text, recipient_count, status, sent_at, created_by)
       VALUES ('CMP2611-0001', 'Q4 Cold-Chain Calibration Window & Firmware v4.2', 'all_customers', 'Dear partner, schedule your annual PT1000 calibration slot and Edge Gateway firmware upgrade before December 15.', 3, 'sent', '2026-11-15T14:20:00Z', ?)`
    ).run(actorEmail));

    (await db.prepare(
      `INSERT INTO collected_emails (sender_email, subject, snippet, matched_party, status)
       VALUES
       ('n.okafor@helios-coldchain.example', 'Re: Oakland Pilot Proposal PR2611-0002', 'We reviewed the probe lead times and would like to confirm online signing next Tuesday.', 'Helios Cold-Chain Systems', 'unprocessed'),
       ('l.weber@vespera-logistics.example', 'Munich WMS Webhook IP Whitelist Request', 'Can your platform team share the outbound IP CIDR for Bavarian fulfillment notifications?', 'Vespera Logistics GmbH', 'unprocessed')`
    ).run());

    (await db.exec('COMMIT'));
  } catch (err) {
    (await db.exec('ROLLBACK'));
    throw err;
  }

  await seedHrExtendedData(db, actorEmail);
  await seedFinanceExtendedData(db, actorEmail);
}

export async function seedFinanceExtendedData(db: DbClient, actorEmail: string): Promise<void> {
  const fpCount = (await db.prepare('SELECT COUNT(*) as cnt FROM fiscal_periods').get()) as { cnt: number };
  if (fpCount.cnt > 0) return;

  await db
    .prepare(
      `INSERT OR IGNORE INTO accounting_accounts (code, label, account_class, balance)
       VALUES
       ('1500', 'Fixed Assets & Calibration Equipment', 'asset', 64000.0),
       ('1290', 'Accumulated Depreciation', 'asset', -10400.0),
       ('3010', 'Fixed Asset Capital Reserve', 'equity', 64000.0),
       ('6300', 'Depreciation & Amortization Expense', 'expense', 10400.0)`
    )
    .run();

  await db
    .prepare(
      `INSERT OR IGNORE INTO fiscal_periods (code, name, start_date, end_date, status, closed_by, closed_at)
       VALUES
       ('FY2026-Q3', 'FY2026 Q3 Consolidated Period', '2026-07-01', '2026-09-30', 'closed', ?, '2026-10-05T18:00:00Z'),
       ('FY2026-10', 'October 2026 Monthly Close', '2026-10-01', '2026-10-31', 'closed', ?, '2026-11-04T17:30:00Z'),
       ('FY2026-11', 'November 2026 Operating Period', '2026-11-01', '2026-11-30', 'open', '', ''),
       ('FY2026-12', 'December 2026 Closing Period', '2026-12-01', '2026-12-31', 'open', '', '')`
    )
    .run(actorEmail, actorEmail);

  await db
    .prepare(
      `INSERT OR IGNORE INTO currencies (code, name, symbol, exchange_rate, is_base)
       VALUES
       ('USD', 'US Dollar (Base)', '$', 1.0, 1),
       ('EUR', 'Euro', '€', 0.92, 0),
       ('PHP', 'Philippine Peso', '₱', 58.2, 0),
       ('GBP', 'British Pound', '£', 0.79, 0),
       ('JPY', 'Japanese Yen', '¥', 152.5, 0)`
    )
    .run();

  await db
    .prepare(
      `INSERT OR IGNORE INTO tax_rates (code, name, rate, tax_type, applies_to, is_active, notes)
       VALUES
       ('VAT-20', 'Standard VAT / Sales Tax (20%)', 20.0, 'both', 'Hardware, Commissioning & B2B Services', 1, 'Primary commercial rate on invoices and supplier bills.'),
       ('VAT-12', 'Regional Standard VAT (12%)', 12.0, 'both', 'APAC Domestic Supply & Maintenance', 1, 'Standard regional VAT schedule.'),
       ('VAT-5', 'Reduced Calibration Rate (5%)', 5.0, 'sales', 'Educational & Grant Hardware', 1, 'Qualifying open-alliance telemetry deliveries.'),
       ('WHT-2', 'Withholding Tax Services (2%)', 2.0, 'purchase', 'Subcontractor & Consulting Fees', 1, 'Deductible contractor withholding tax.'),
       ('ZERO-0', 'Zero-Rated Export (0%)', 0.0, 'both', 'Cross-Border Exempt Exports', 1, 'Zero-rated international shipments.')`
    )
    .run();

  const firstProjects = (await db
    .prepare('SELECT id, ref FROM projects ORDER BY id ASC LIMIT 2')
    .all()) as Array<{ id: number; ref: string }>;

  if (firstProjects[0]) {
    await db
      .prepare(`UPDATE invoices SET project_id = ? WHERE ref = 'IN2611-0001' AND project_id IS NULL`)
      .run(firstProjects[0].id);
    await db
      .prepare(`UPDATE journal_entries SET project_id = ? WHERE ref IN ('JRN2611-0001', 'JRN2611-0003') AND project_id IS NULL`)
      .run(firstProjects[0].id);

    const pbCnt = (await db.prepare('SELECT COUNT(*) as cnt FROM project_budgets').get()) as { cnt: number };
    if (pbCnt.cnt === 0) {
      await db
        .prepare(
          `INSERT INTO project_budgets (project_id, cost_code, category, description, planned_budget, committed_amount, hourly_cost_rate, hourly_bill_rate)
           VALUES
           (?, 'MAT-100', 'Hardware & Materials', 'Edge Gateways X4 & Conveyor Sensors allocation', 8500, 7040, 68, 155),
           (?, 'LAB-200', 'Field Commissioning Labor', 'On-site telemetry installation & calibration hours', 6500, 2200, 68, 155),
           (?, 'TRV-300', 'Travel & Calibration Expenses', 'Field engineering lodging, airfare, and calibration consumables', 3500, 482.5, 68, 155)`
        )
        .run(firstProjects[0].id, firstProjects[0].id, firstProjects[0].id);
      if (firstProjects[1]) {
        await db
          .prepare(
            `INSERT INTO project_budgets (project_id, cost_code, category, description, planned_budget, committed_amount, hourly_cost_rate, hourly_bill_rate)
             VALUES
             (?, 'CLD-100', 'Cloud & EDI Engineering', 'Munich EU cloud tenant & RBAC webhook integration', 14000, 3200, 75, 165),
             (?, 'SUP-200', 'Depot Hardware Reserves', 'Priority spare telemetry modules', 10000, 0, 75, 165)`
          )
          .run(firstProjects[1].id, firstProjects[1].id);
      }
    }
  }

  await db
    .prepare(
      `UPDATE bank_transactions
       SET reconciled = 1, reconciled_at = '2026-11-15', statement_ref = 'STMT-2026-11-A'
       WHERE invoice_ref IN ('IN2611-0001', 'IN2611-0002') AND reconciled = 0`
    )
    .run();

  const faCnt = (await db.prepare('SELECT COUNT(*) as cnt FROM fixed_assets').get()) as { cnt: number };
  if (faCnt.cnt === 0) {
    await db
      .prepare(
        `INSERT INTO fixed_assets (ref, name, category, acquisition_date, purchase_cost, salvage_value, useful_life_months, depreciation_method, accumulated_depreciation, last_depreciation_date, location, status, notes)
         VALUES
         ('FA2611-0001', '5-Axis CNC Enclosure Milling Cell', 'Machinery & Production', '2025-07-01', 46000, 4000, 60, 'straight_line', 7700, '2026-10-31', 'Chicago Main Plant', 'active', 'Financed via LN2611-0001 equipment facility.'),
         ('FA2611-0002', 'Precision Thermal & Optical Calibration Bench', 'Lab & Testing Equipment', '2025-09-01', 18000, 1500, 48, 'straight_line', 2700, '2026-10-31', 'Chicago QA Lab', 'active', 'Used for PT1000 & Optical Sensor ISO certification.')`
      )
      .run();
  }

  const recCnt = (await db.prepare('SELECT COUNT(*) as cnt FROM recurring_invoices').get()) as { cnt: number };
  if (recCnt.cnt === 0) {
    const parties = (await db
      .prepare("SELECT id, name FROM third_parties WHERE party_type IN ('customer', 'customer_supplier') ORDER BY id ASC LIMIT 3")
      .all()) as Array<{ id: number; name: string }>;
    if (parties[0]) {
      const r1 = await db
        .prepare(
          `INSERT INTO recurring_invoices (ref, invoice_type, third_party_id, project_id, title, frequency, start_date, end_date, next_run_date, due_days, currency, lines_json, subtotal_ht, tax_total, total_ttc, auto_schedule, auto_validate, max_occurrences, occurrences_count, status, last_generated_ref, last_run_at, notes, created_by)
           VALUES (?, 'customer', ?, ?, '24/7 Industrial Telemetry SLA & Cloud Retention', 'monthly', '2026-10-01', '', '2026-11-28', 30, 'USD', ?, 960.0, 192.0, 1152.0, 1, 1, NULL, 2, 'active', 'IN2611-0001', '2026-10-28T09:00:00Z', 'Auto-billed monthly per enterprise SLA contract.', ?)`
        )
        .run(
          'REC2611-0001',
          parties[0].id,
          firstProjects[0]?.id ?? null,
          JSON.stringify([{ productId: null, ref: 'SRV-2002', label: 'Annual Telemetry Cloud License (Monthly SLA)', qty: 1, unitPrice: 960, discountPct: 0, taxRate: 20 }]),
          actorEmail
        );
      await db
        .prepare(
          `INSERT INTO recurring_invoice_runs (recurring_invoice_id, recurring_ref, invoice_id, invoice_ref, scheduled_date, executed_at, trigger_mode, invoice_status, amount_ttc, currency, message, executed_by)
           VALUES (?, 'REC2611-0001', NULL, 'IN2611-0001', '2026-10-28', '2026-10-28 09:00:00', 'auto_schedule', 'validated', 1152.0, 'USD', 'Auto-generated and validated monthly SLA billing.', ?)`
        )
        .run(Number(r1.lastInsertRowid), actorEmail);
    }
    if (parties[1]) {
      await db
        .prepare(
          `INSERT INTO recurring_invoices (ref, invoice_type, third_party_id, project_id, title, frequency, start_date, end_date, next_run_date, due_days, currency, lines_json, subtotal_ht, tax_total, total_ttc, auto_schedule, auto_validate, max_occurrences, occurrences_count, status, last_generated_ref, notes, created_by)
           VALUES (?, 'customer', ?, ?, 'Munich Depot Priority Hardware SLA', 'quarterly', '2026-10-01', '2027-12-31', '2027-01-01', 45, 'EUR', ?, 2400.0, 480.0, 2880.0, 1, 0, 8, 0, 'active', '', 'Quarterly recurring hardware support retainer.', ?)`
        )
        .run(
          'REC2611-0002',
          parties[1].id,
          firstProjects[1]?.id ?? null,
          JSON.stringify([{ productId: null, ref: 'SRV-2001', label: 'Munich Priority Hardware Support Retainer', qty: 1, unitPrice: 2400, discountPct: 0, taxRate: 20 }]),
          actorEmail
        );
    }
    if (parties[2]) {
      await db
        .prepare(
          `INSERT INTO recurring_invoices (ref, invoice_type, third_party_id, project_id, title, frequency, start_date, end_date, next_run_date, due_days, currency, lines_json, subtotal_ht, tax_total, total_ttc, auto_schedule, auto_validate, max_occurrences, occurrences_count, status, last_generated_ref, notes, created_by)
           VALUES (?, 'customer', ?, ?, 'Bi-Weekly Sensor Calibration & Managed Alerts', 'biweekly', '2026-11-01', '', '2026-11-25', 15, 'USD', ?, 750.0, 150.0, 900.0, 1, 0, NULL, 1, 'active', '', 'Bi-weekly managed monitoring retainer ready for scheduler run.', ?)`
        )
        .run(
          'REC2611-0003',
          parties[2].id,
          null,
          JSON.stringify([{ productId: null, ref: 'SRV-2003', label: 'Managed Calibration & Alert Telemetry Pack', qty: 3, unitPrice: 250, discountPct: 0, taxRate: 20 }]),
          actorEmail
        );
    }
  }

  await seedBankReconciliationData(db, actorEmail);
  await seedFiscalBudgetsData(db, actorEmail);
  await seedCurrencyPeriodRatesData(db, actorEmail);
  await seedExpenseWorkflowData(db, actorEmail);
}

export async function seedExpenseWorkflowData(db: DbClient, actorEmail: string): Promise<void> {
  const emps = (await db
    .prepare('SELECT id, ref, full_name, email, department, job_title FROM employees ORDER BY id ASC')
    .all()) as Array<{
    id: number;
    ref: string;
    full_name: string;
    email: string;
    department: string;
    job_title: string;
  }>;
  if (emps.length === 0) return;

  const emp1 = emps[0];
  const emp2 = emps[1] ?? emps[0];
  const headEmail =
    (await db
      .prepare("SELECT email FROM users WHERE is_active = 1 ORDER BY id ASC LIMIT 1")
      .get()) as { email: string } | undefined;
  const fallbackHead = headEmail?.email || actorEmail || emp2.email;

  await db
    .prepare(
      `UPDATE expense_reports
       SET currency = COALESCE(NULLIF(currency, ''), 'USD'),
           exchange_rate = CASE WHEN exchange_rate <= 0 THEN 1 ELSE exchange_rate END,
           base_amount = CASE WHEN base_amount <= 0 THEN ROUND(amount / (CASE WHEN exchange_rate > 0 THEN exchange_rate ELSE 1 END), 2) ELSE base_amount END,
           department = CASE WHEN department IN ('', 'Operations') THEN COALESCE(NULLIF((SELECT department FROM employees e WHERE e.id = expense_reports.employee_id), ''), 'Field Engineering') ELSE department END,
           department_head_email = CASE WHEN department_head_email = '' THEN ? ELSE department_head_email END,
           merchant = CASE WHEN merchant = '' AND ref = 'EXP2611-0001' THEN 'United Airlines / Marriott Industrial' ELSE merchant END,
           receipt_ref = CASE WHEN receipt_ref = '' AND ref = 'EXP2611-0001' THEN 'RCPT-88412' ELSE receipt_ref END,
           submitted_by_email = CASE WHEN submitted_by_email = '' THEN COALESCE((SELECT email FROM employees e WHERE e.id = expense_reports.employee_id), '') ELSE submitted_by_email END,
           submitted_at = CASE WHEN submitted_at = '' AND status != 'draft' THEN '2026-11-16T15:30:00Z' ELSE submitted_at END`
    )
    .run(fallbackHead);

  const expCount = (await db.prepare('SELECT COUNT(*) as cnt FROM expense_reports').get()) as { cnt: number };
  if (expCount.cnt <= 1) {
    const firstProj = (await db.prepare('SELECT id FROM projects ORDER BY id ASC LIMIT 1').get()) as
      | { id: number }
      | undefined;

    await db
      .prepare(
        `INSERT OR IGNORE INTO expense_reports
         (ref, employee_id, category, expense_date, amount, tax_amount, currency, exchange_rate, base_amount, department, department_head_email, merchant, receipt_ref, project_id, description, status, approved_by, submitted_by_email, submitted_at, reviewed_by, reviewed_at, decision_notes, paid_at)
         VALUES
         ('EXP2611-0002', ?, 'Travel & Lodging', '2026-11-12', 368.0, 58.88, 'EUR', 0.92, 400.0, ?, ?, 'Deutsche Bahn & NH Munich Airport', 'RCPT-90214', ?, 'Munich depot EDI audit on-site engineering visit.', 'approved', ?, ?, '2026-11-12T18:10:00Z', ?, '2026-11-13T09:15:00Z', 'Approved per Munich audit travel policy.', ''),
         ('EXP2611-0003', ?, 'Software & Cloud Tools', '2026-11-14', 149.0, 0.0, 'USD', 1.0, 149.0, ?, ?, 'CloudTrace SaaS Billing', 'RCPT-90401', NULL, 'Ad-hoc diagnostic seat upgrade for field bench.', 'rejected', ?, ?, '2026-11-14T11:20:00Z', ?, '2026-11-15T10:05:00Z', 'Duplicate SaaS seat charge; please route through central procurement PO.', ''),
         ('EXP2611-0004', ?, 'Field Supplies & Calibration', '2026-11-10', 215.4, 21.54, 'USD', 1.0, 215.4, ?, ?, 'McMaster-Carr Industrial Supply', 'RCPT-88109', ?, 'PT1000 calibration probe thermal paste & shielded leads.', 'paid', ?, ?, '2026-11-10T14:40:00Z', ?, '2026-11-11T08:50:00Z', 'Approved and reimbursed via November payroll AP run.', '2026-11-18T11:00:00Z')`
      )
      .run(
        emp2.id,
        emp2.department,
        fallbackHead,
        firstProj?.id ?? null,
        fallbackHead,
        emp2.email,
        fallbackHead,
        emp1.id,
        emp1.department,
        fallbackHead,
        fallbackHead,
        emp1.email,
        fallbackHead,
        emp2.id,
        emp2.department,
        fallbackHead,
        firstProj?.id ?? null,
        fallbackHead,
        emp2.email,
        fallbackHead
      );
  }

  const notifCnt = (await db.prepare('SELECT COUNT(*) as cnt FROM workflow_notifications').get()) as { cnt: number };
  if (notifCnt.cnt === 0) {
    const seededRows = (await db
      .prepare('SELECT id, ref, employee_id, amount, currency, base_amount, department, department_head_email, submitted_by_email, status, decision_notes FROM expense_reports ORDER BY id ASC')
      .all()) as Array<{
      id: number;
      ref: string;
      employee_id: number;
      amount: number;
      currency: string;
      base_amount: number;
      department: string;
      department_head_email: string;
      submitted_by_email: string;
      status: string;
      decision_notes: string;
    }>;

    const insNotif = db.prepare(
      `INSERT INTO workflow_notifications (recipient_email, recipient_role, event_type, entity_type, entity_id, entity_ref, title, message, is_read, created_by)
       VALUES (?, ?, ?, 'expense_report', ?, ?, ?, ?, ?, ?)`
    );

    for (const row of seededRows) {
      const baseAmt = row.base_amount > 0 ? row.base_amount : row.amount;
      if (row.status === 'submitted') {
        await insNotif.run(
          row.department_head_email || fallbackHead,
          'department_head',
          'expense_submitted',
          row.id,
          row.ref,
          `Expense ${row.ref} awaiting ${row.department} review`,
          `${row.submitted_by_email || 'Employee'} submitted ${row.currency} ${row.amount.toFixed(2)} ($${baseAmt.toFixed(2)} base) for department head approval.`,
          0,
          row.submitted_by_email || actorEmail
        );
      } else if (row.status === 'approved') {
        await insNotif.run(
          row.submitted_by_email || emp2.email,
          'employee',
          'expense_approved',
          row.id,
          row.ref,
          `Expense ${row.ref} approved`,
          `Your ${row.department} expense claim (${row.currency} ${row.amount.toFixed(2)}) was approved for reimbursement.`,
          0,
          fallbackHead
        );
      } else if (row.status === 'rejected') {
        await insNotif.run(
          row.submitted_by_email || emp1.email,
          'employee',
          'expense_rejected',
          row.id,
          row.ref,
          `Expense ${row.ref} rejected`,
          `Reason: ${row.decision_notes || 'Please review policy requirements and resubmit.'}`,
          0,
          fallbackHead
        );
      } else if (row.status === 'paid') {
        await insNotif.run(
          row.submitted_by_email || emp2.email,
          'employee',
          'expense_paid',
          row.id,
          row.ref,
          `Expense ${row.ref} reimbursed`,
          `Settlement completed for ${row.currency} ${row.amount.toFixed(2)} ($${baseAmt.toFixed(2)}).`,
          1,
          fallbackHead
        );
      }
    }
  }
}

export async function seedCurrencyPeriodRatesData(db: DbClient, actorEmail: string): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO accounting_accounts (code, label, account_class, balance)
       VALUES
       ('4300', 'Realized & Unrealized FX Gain', 'revenue', 0.0),
       ('6350', 'Realized & Unrealized FX Loss', 'expense', 0.0)`
    )
    .run();

  const existingCnt = (await db.prepare('SELECT COUNT(*) as cnt FROM currency_period_rates').get()) as { cnt: number };
  if (existingCnt.cnt > 0) return;

  const periods = (await db
    .prepare('SELECT id, code, start_date, end_date FROM fiscal_periods ORDER BY start_date ASC')
    .all()) as Array<{ id: number; code: string; start_date: string; end_date: string }>;
  if (periods.length === 0) return;

  const periodRatesByCode: Record<
    string,
    Array<{ currency: string; rate: number; closing: number; source: string; notes: string }>
  > = {
    'FY2026-Q3': [
      { currency: 'EUR', rate: 0.91, closing: 0.912, source: 'ecb', notes: 'Q3 consolidated average reference rate' },
      { currency: 'PHP', rate: 56.8, closing: 57.1, source: 'bsp', notes: 'Q3 BSP weighted reference rate' },
      { currency: 'GBP', rate: 0.78, closing: 0.782, source: 'fed', notes: 'Q3 Bank of England / Fed cross rate' },
      { currency: 'JPY', rate: 149.2, closing: 150.1, source: 'fed', notes: 'Q3 BOJ settlement average' },
    ],
    'FY2026-10': [
      { currency: 'EUR', rate: 0.915, closing: 0.918, source: 'ecb', notes: 'October monthly close average rate' },
      { currency: 'PHP', rate: 57.4, closing: 57.8, source: 'bsp', notes: 'October BSP monthly reference rate' },
      { currency: 'GBP', rate: 0.785, closing: 0.788, source: 'fed', notes: 'October monthly treasury rate' },
      { currency: 'JPY', rate: 151.0, closing: 151.8, source: 'fed', notes: 'October monthly settlement rate' },
    ],
    'FY2026-11': [
      { currency: 'EUR', rate: 0.92, closing: 0.925, source: 'ecb', notes: 'November operating period rate (ECB fixing)' },
      { currency: 'PHP', rate: 58.2, closing: 58.5, source: 'bsp', notes: 'November BSP daily average' },
      { currency: 'GBP', rate: 0.79, closing: 0.793, source: 'fed', notes: 'November corporate treasury desk rate' },
      { currency: 'JPY', rate: 152.5, closing: 153.2, source: 'fed', notes: 'November Tokyo benchmark rate' },
    ],
    'FY2026-12': [
      { currency: 'EUR', rate: 0.93, closing: 0.93, source: 'manual', notes: 'December year-end budget & close forecast rate' },
      { currency: 'PHP', rate: 58.75, closing: 58.75, source: 'manual', notes: 'December year-end treasury rate' },
      { currency: 'GBP', rate: 0.792, closing: 0.792, source: 'manual', notes: 'December year-end treasury rate' },
      { currency: 'JPY', rate: 153.4, closing: 153.4, source: 'manual', notes: 'December year-end treasury rate' },
    ],
  };

  const ins = db.prepare(
    `INSERT OR IGNORE INTO currency_period_rates
     (currency_code, fiscal_period_id, period_code, effective_from, effective_to, exchange_rate, closing_rate, rate_source, notes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const fp of periods) {
    const entries = periodRatesByCode[fp.code];
    if (!entries) continue;
    for (const entry of entries) {
      await ins.run(
        entry.currency,
        fp.id,
        fp.code,
        fp.start_date,
        fp.end_date,
        entry.rate,
        entry.closing,
        entry.source,
        entry.notes,
        actorEmail
      );
    }
  }
}

export async function seedFiscalBudgetsData(db: DbClient, actorEmail: string): Promise<void> {
  const bCnt = (await db.prepare('SELECT COUNT(*) as cnt FROM fiscal_budgets').get()) as { cnt: number };
  if (bCnt.cnt > 0) return;

  const periods = (await db
    .prepare('SELECT id, code FROM fiscal_periods')
    .all()) as Array<{ id: number; code: string }>;
  const nov = periods.find((p) => p.code === 'FY2026-11') ?? periods[0];
  const dec = periods.find((p) => p.code === 'FY2026-12') ?? nov;
  if (!nov) return;

  const ins = db.prepare(
    `INSERT INTO fiscal_budgets (ref, fiscal_period_id, name, category, department, account_code, planned_amount, warning_threshold_pct, critical_threshold_pct, spend_source, manual_actual_amount, notes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  await ins.run(
    'BUD2611-0001',
    nov.id,
    'Direct Inventory & Component Purchases',
    'Cost of Goods Sold',
    'Procurement',
    '5000',
    8000,
    85,
    100,
    'auto',
    0,
    'Monthly supplier procurement ceiling for telemetry hardware replenishment.',
    actorEmail
  );
  await ins.run(
    'BUD2611-0002',
    nov.id,
    'Facilities & Warehouse Lease',
    'Facilities',
    'Operations',
    '6100',
    6500,
    85,
    100,
    'auto',
    0,
    'Chicago distribution center lease and facility overhead budget.',
    actorEmail
  );
  await ins.run(
    'BUD2611-0003',
    nov.id,
    'Payroll & Employee Benefits',
    'Payroll & Benefits',
    'Human Resources',
    '6200',
    22000,
    85,
    100,
    'auto',
    0,
    'Monthly gross payroll and statutory benefit allocation.',
    actorEmail
  );
  await ins.run(
    'BUD2611-0004',
    nov.id,
    'Equipment Depreciation Reserve',
    'Depreciation & Amortization',
    'Finance',
    '6300',
    1500,
    85,
    100,
    'auto',
    0,
    'Monthly scheduled depreciation accrual on plant and calibration assets.',
    actorEmail
  );
  if (dec) {
    await ins.run(
      'BUD2612-0001',
      dec.id,
      'December Facilities & Year-End Logistics',
      'Facilities',
      'Operations',
      '6100',
      9000,
      85,
      100,
      'auto',
      0,
      'Planned December facility operations and holiday dispatch capacity.',
      actorEmail
    );
  }
}

export async function seedBankReconciliationData(db: DbClient, actorEmail: string): Promise<void> {
  const stmtCnt = (await db.prepare('SELECT COUNT(*) as cnt FROM bank_statements').get()) as { cnt: number };
  if (stmtCnt.cnt > 0) return;

  const opsBank = (await db
    .prepare("SELECT id, currency FROM bank_accounts ORDER BY CASE WHEN ref = 'BNK-OPS' THEN 0 ELSE 1 END, id ASC LIMIT 1")
    .get()) as { id: number; currency: string } | undefined;
  if (!opsBank) return;

  const matchedJe = (await db
    .prepare("SELECT id, ref, amount FROM journal_entries WHERE ref = 'JRN2611-0002' LIMIT 1")
    .get()) as { id: number; ref: string; amount: number } | undefined;

  const info = await db
    .prepare(
      `INSERT INTO bank_statements (ref, bank_account_id, statement_name, statement_date, period_start, period_end, opening_balance, closing_balance, currency, source_type, status, notes, created_by)
       VALUES ('BST2611-0001', ?, 'November 2026 Operating Statement', '2026-11-30', '2026-11-01', '2026-11-30', 142729.0, 148920.8, ?, 'csv', 'in_progress', 'Corporate Checking monthly bank statement extract.', ?)`
    )
    .run(opsBank.id, opsBank.currency || 'USD', actorEmail);

  const statementId = Number(info.lastInsertRowid);
  await db
    .prepare(
      `INSERT INTO bank_statement_lines (statement_id, tx_date, description, reference, direction, amount, running_balance, match_status, matched_journal_entry_id, matched_journal_ref, matched_at, matched_by, match_note)
       VALUES
       (?, '2026-11-01', 'ACH DEBIT CHICAGO DISTRIBUTION WAREHOUSE LEASE', 'LEASE-NOV26', 'debit', 6800.0, 135929.0, 'unmatched', NULL, '', '', '', ''),
       (?, '2026-11-14', 'WIRE INVOICE IN2611-0001 NORTHWIND MFG CO', 'IN2611-0001', 'credit', 8836.8, 144765.8, ?, ?, ?, ?, ?, ?),
       (?, '2026-11-18', 'MONTHLY TREASURY WIRE & SERVICE CHARGE', 'FEE-2611-18', 'debit', 45.0, 144720.8, 'unmatched', NULL, '', '', '', ''),
       (?, '2026-11-22', 'INBOUND WIRE VESPERA LOGISTICS DEPOSIT', 'VESPERA-DEP', 'credit', 4200.0, 148920.8, 'unmatched', NULL, '', '', '', '')`
    )
    .run(
      statementId,
      statementId,
      matchedJe ? 'matched' : 'unmatched',
      matchedJe ? matchedJe.id : null,
      matchedJe ? matchedJe.ref : '',
      matchedJe ? '2026-11-15T09:30:00Z' : '',
      matchedJe ? actorEmail : '',
      matchedJe ? 'Auto-verified against customer settlement entry' : '',
      statementId,
      statementId
    );
}

export async function seedHrExtendedData(db: DbClient, actorEmail: string): Promise<void> {
  const kpiCount = (await db.prepare('SELECT COUNT(*) as cnt FROM kpi_evaluations').get()) as { cnt: number };
  if (kpiCount.cnt > 0) return;

  const employees = (await db
    .prepare('SELECT id, ref, full_name, email, department, job_title, annual_salary, tax_id FROM employees ORDER BY id ASC')
    .all()) as Array<{
    id: number;
    ref: string;
    full_name: string;
    email: string;
    department: string;
    job_title: string;
    annual_salary: number;
    tax_id: string;
  }>;
  if (employees.length === 0) return;

  const candidates = (await db.prepare('SELECT id, full_name FROM candidates ORDER BY id ASC').all()) as Array<{
    id: number;
    full_name: string;
  }>;

  const emp1 = employees[0];
  const emp2 = employees[1] ?? employees[0];

  // Enrich employee directory rows with self-service metadata, job history & tax docs
  if (!emp1.tax_id) {
    await db
      .prepare(
        `UPDATE employees
         SET tax_id = ?, bank_account = ?, emergency_contact = ?, employment_type = ?, job_history_json = ?, tax_documents_json = ?
         WHERE id = ?`
      )
      .run(
        'TIN-US-884-2190',
        'Chase Checking •••• 6190',
        'Elena Chen · +1 (312) 555-0188 (Spouse)',
        'Full-Time',
        JSON.stringify([
          { role: 'Field Commissioning Engineer', department: 'Field Engineering', startDate: '2024-03-15', endDate: '2025-06-30', notes: 'Chicago & Midwest plant automation rollouts.' },
          { role: 'Lead Commissioning Engineer', department: 'Field Engineering', startDate: '2025-07-01', endDate: 'Present', notes: 'Promoted to lead industrial telemetry deployments.' },
        ]),
        JSON.stringify([
          { title: 'W-2 Wage & Tax Statement (2025)', year: '2025', formType: 'W-2', status: 'Verified', uploadedAt: '2026-01-24' },
          { title: 'Form W-4 Employee Withholding Certificate', year: '2026', formType: 'W-4', status: 'On File', uploadedAt: '2026-01-10' },
        ]),
        emp1.id
      );
  }

  if (emp2.id !== emp1.id && !emp2.tax_id) {
    await db
      .prepare(
        `UPDATE employees
         SET tax_id = ?, bank_account = ?, emergency_contact = ?, employment_type = ?, job_history_json = ?, tax_documents_json = ?
         WHERE id = ?`
      )
      .run(
        'TIN-US-773-9041',
        'Citibank Savings •••• 3412',
        'Carlos Alvarez · +1 (312) 555-0164 (Brother)',
        'Full-Time',
        JSON.stringify([
          { role: 'Financial Controller', department: 'Finance & Accounting', startDate: '2023-09-01', endDate: '2025-03-31', notes: 'AP/AR automation and SEPA cash management.' },
          { role: 'Senior Controller', department: 'Finance & Accounting', startDate: '2025-04-01', endDate: 'Present', notes: 'Oversees statutory tax compliance & monthly close.' },
        ]),
        JSON.stringify([
          { title: 'W-2 Wage & Tax Statement (2025)', year: '2025', formType: 'W-2', status: 'Verified', uploadedAt: '2026-01-24' },
          { title: 'Form I-9 Employment Eligibility Verification', year: '2023', formType: 'I-9', status: 'Verified', uploadedAt: '2023-09-01' },
        ]),
        emp2.id
      );
  }

  // Shift Schedules
  const shiftCount = (await db.prepare('SELECT COUNT(*) as cnt FROM shift_schedules').get()) as { cnt: number };
  if (shiftCount.cnt === 0) {
    await db
      .prepare(
        `INSERT INTO shift_schedules (ref, employee_id, shift_name, start_time, end_time, work_days, location, status)
         VALUES
         ('SHF2611-0001', ?, 'Field Operations Early Shift', '07:30', '16:00', 'Mon–Fri', 'Chicago Plant & Client Sites', 'active'),
         ('SHF2611-0002', ?, 'Corporate Finance Core Shift', '09:00', '17:30', 'Mon–Fri', 'HQ / Hybrid', 'active')`
      )
      .run(emp1.id, emp2.id);
  }

  // Attendance Logs
  const attCount = (await db.prepare('SELECT COUNT(*) as cnt FROM attendance_logs').get()) as { cnt: number };
  if (attCount.cnt === 0) {
    await db
      .prepare(
        `INSERT INTO attendance_logs (employee_id, work_date, clock_in, clock_out, shift_name, regular_hours, overtime_hours, status, notes, approved_by)
         VALUES
         (?, '2026-11-24', '07:28', '18:00', 'Field Operations Early Shift', 8.0, 2.5, 'approved', 'Line-4 PLC sensor cutover overtime.', ?),
         (?, '2026-11-25', '07:31', '16:15', 'Field Operations Early Shift', 8.0, 0.25, 'present', 'Standard commissioning shift.', ''),
         (?, '2026-11-24', '08:56', '17:35', 'Corporate Finance Core Shift', 8.0, 0, 'remote', 'Monthly close & SEPA batch prep.', ''),
         (?, '2026-11-25', '09:18', '17:45', 'Corporate Finance Core Shift', 8.0, 0, 'late', 'Commuter rail delay; worked full 8h.', '')`
      )
      .run(emp1.id, actorEmail, emp1.id, emp2.id, emp2.id);
  }

  // Benefit Plans & Enrollments
  const planCount = (await db.prepare('SELECT COUNT(*) as cnt FROM benefit_plans').get()) as { cnt: number };
  let plan1Id = 1;
  let plan2Id = 2;
  if (planCount.cnt === 0) {
    plan1Id = Number(
      (
        await db
          .prepare(
            `INSERT INTO benefit_plans (ref, name, provider, category, employer_contribution, employee_contribution, description, status)
             VALUES ('BEN-HLT-01', 'Comprehensive PPO Health & Dental', 'BlueCross Shield', 'Health Insurance', 480, 140, 'Zero-deductible in-network medical, dental & vision plan.', 'active')`
          )
          .run()
      ).lastInsertRowid
    );
    plan2Id = Number(
      (
        await db
          .prepare(
            `INSERT INTO benefit_plans (ref, name, provider, category, employer_contribution, employee_contribution, description, status)
             VALUES ('BEN-RET-02', '401(k) Corporate Match (5%)', 'Fidelity Workplace', 'Retirement / 401k', 350, 250, 'Dollar-for-dollar match up to 5% of gross base salary.', 'active')`
          )
          .run()
      ).lastInsertRowid
    );
    await db
      .prepare(
        `INSERT INTO benefit_enrollments (employee_id, plan_id, coverage_tier, enrollment_date, status, notes)
         VALUES
         (?, ?, 'Employee + Spouse', '2026-01-01', 'active', '2026 open enrollment confirmed.'),
         (?, ?, 'Employee Only', '2026-01-01', 'active', '5% salary deferral active.')`
      )
      .run(emp1.id, plan1Id, emp2.id, plan2Id);
  }

  // Payroll Runs & Payslips
  const payrollCount = (await db.prepare('SELECT COUNT(*) as cnt FROM payroll_runs').get()) as { cnt: number };
  if (payrollCount.cnt === 0) {
    const gross1 = Number((emp1.annual_salary / 12 + 194.71).toFixed(2));
    const tax1 = Number((gross1 * 0.15).toFixed(2));
    const soc1 = Number((gross1 * 0.045).toFixed(2));
    const hlth1 = 140;
    const net1 = Number((gross1 - tax1 - soc1 - hlth1).toFixed(2));

    const gross2 = Number((emp2.annual_salary / 12).toFixed(2));
    const tax2 = Number((gross2 * 0.15).toFixed(2));
    const soc2 = Number((gross2 * 0.045).toFixed(2));
    const hlth2 = 250;
    const net2 = Number((gross2 - tax2 - soc2 - hlth2).toFixed(2));

    const runId = Number(
      (
        await db
          .prepare(
            `INSERT INTO payroll_runs (ref, pay_period, pay_date, total_gross, total_deductions, total_net, employee_count, status, created_by)
             VALUES ('PAY2611-0001', '2026-11', '2026-11-30', ?, ?, ?, 2, 'paid', ?)`
          )
          .run(
            Number((gross1 + gross2).toFixed(2)),
            Number((tax1 + soc1 + hlth1 + tax2 + soc2 + hlth2).toFixed(2)),
            Number((net1 + net2).toFixed(2)),
            actorEmail
          )
      ).lastInsertRowid
    );

    await db
      .prepare(
        `INSERT INTO payslips (ref, payroll_run_id, employee_id, pay_period, gross_pay, tax_deduction, social_deduction, health_deduction, other_deductions, net_pay, direct_deposit_ref, payment_method, status)
         VALUES
         ('SLP2611-0001', ?, ?, '2026-11', ?, ?, ?, ?, 0, ?, 'ACH-6190-1126', 'Direct Deposit', 'paid'),
         ('SLP2611-0002', ?, ?, '2026-11', ?, ?, ?, ?, 0, ?, 'ACH-3412-1126', 'Direct Deposit', 'paid')`
      )
      .run(runId, emp1.id, gross1, tax1, soc1, hlth1, net1, runId, emp2.id, gross2, tax2, soc2, hlth2, net2);
  }

  // Digital Onboarding Checklists
  const onbCount = (await db.prepare('SELECT COUNT(*) as cnt FROM onboarding_tasks').get()) as { cnt: number };
  if (onbCount.cnt === 0) {
    const cand1 = candidates[0]?.id ?? null;
    await db
      .prepare(
        `INSERT INTO onboarding_tasks (ref, employee_id, candidate_id, task_title, category, due_date, assignee_name, status, notes)
         VALUES
         ('ONB2611-0001', ?, ?, 'E-Sign Employment Offer, NDA & IP Assignment', 'Contract & NDA', '2026-12-01', 'People Operations', 'completed', 'Signed digitally prior to start date.'),
         ('ONB2611-0002', ?, ?, 'Collect Tax W-4, I-9 & Direct Deposit Routing', 'Identity & Tax Forms', '2026-12-03', 'Payroll Desk', 'in_progress', 'Awaiting voided check confirmation.'),
         ('ONB2611-0003', ?, NULL, 'Issue Hardware Laptop, Badge & TOTP MFA Key', 'IT Provisioning', '2026-12-05', 'Platform IT', 'pending', 'Provisioned in Security RBAC matrix.'),
         ('ONB2611-0004', ?, NULL, 'Complete Workplace Safety & Compliance Orientation', 'Orientation & Training', '2026-12-08', 'Operations Lead', 'pending', 'Mandatory before plant floor access.')`
      )
      .run(emp1.id, cand1, emp1.id, cand1, emp2.id, emp1.id);
  }

  // KPI Evaluations
  await db
    .prepare(
      `INSERT INTO kpi_evaluations (ref, employee_id, evaluator_name, review_period, period_start, period_end, metrics_json, overall_score, rating_label, strengths, improvement_plan, employee_comments, status, reviewed_by)
       VALUES
       ('KPI2611-0001', ?, 'Operations Director', '2026-Q4', '2026-10-01', '2026-12-31', ?, 92.5, 'Exceeds Expectations',
        'Zero unplanned downtime during Northwind Line-4 telemetry cutover; mentored two junior field technicians.',
        'Document standardized Modbus calibration runbook for EMEA depots by Q1.',
        'Appreciate support on spare PT1000 calibration kits.', 'approved', ?),
       ('KPI2611-0002', ?, 'Chief Financial Officer', '2026-Q4', '2026-10-01', '2026-12-31', ?, 86.0, 'Meets Expectations',
        'Closed October & November SEPA reconciliation 2 days ahead of schedule with 100% VAT audit accuracy.',
        'Automate recurring supplier bill matching rules inside Treasury.',
        '', 'submitted', '')`
    )
    .run(
      emp1.id,
      JSON.stringify([
        { id: 'm1', kpiName: 'On-Time Commissioning Rate', category: 'Delivery', weightPct: 35, targetValue: '95%', actualValue: '98.5%', unit: '%', score: 96 },
        { id: 'm2', kpiName: 'First-Visit Calibration Accuracy', category: 'Quality', weightPct: 30, targetValue: '96%', actualValue: '97%', unit: '%', score: 92 },
        { id: 'm3', kpiName: 'Client UAT Satisfaction (CSAT)', category: 'Customer', weightPct: 20, targetValue: '4.6/5', actualValue: '4.9/5', unit: 'pts', score: 94 },
        { id: 'm4', kpiName: 'Field Safety & SOP Compliance', category: 'Compliance', weightPct: 15, targetValue: '100%', actualValue: '100%', unit: '%', score: 85 },
      ]),
      actorEmail,
      emp2.id,
      JSON.stringify([
        { id: 'm1', kpiName: 'Month-End Close Cycle Time', category: 'Efficiency', weightPct: 40, targetValue: '5 days', actualValue: '3 days', unit: 'days', score: 92 },
        { id: 'm2', kpiName: 'SEPA & Tax Filing Accuracy', category: 'Compliance', weightPct: 35, targetValue: '100%', actualValue: '99.4%', unit: '%', score: 84 },
        { id: 'm3', kpiName: 'Overdue AR Follow-Up SLA', category: 'Finance', weightPct: 25, targetValue: '90%', actualValue: '86%', unit: '%', score: 79 },
      ])
    );

  // HR Compliance Records
  const compCount = (await db.prepare('SELECT COUNT(*) as cnt FROM hr_compliance_records').get()) as { cnt: number };
  if (compCount.cnt === 0) {
    await db
      .prepare(
        `INSERT INTO hr_compliance_records (ref, title, category, jurisdiction, due_date, owner_name, compliance_rate, status, notes)
         VALUES
         ('CMP2611-0001', 'Q4 Federal & State Payroll Tax Withholding Audit', 'Tax Filing', 'Federal / IL', '2026-12-15', 'Sofia Alvarez', 100, 'compliant', 'Reconciled against November payroll run PAY2611-0001.'),
         ('CMP2611-0002', 'OSHA Warehouse & Field Electrical Safety Certification', 'Safety & OSHA', 'OSHA / US', '2026-12-20', 'Marcus Chen', 92, 'due_soon', '1 field contractor renewal pending certificate upload.'),
         ('CMP2611-0003', 'Minimum Wage, Overtime & Break Compliance Review', 'Labor Law', 'IL / CA / DE', '2026-12-31', 'HR Operations', 100, 'compliant', 'Overtime multiplier 1.5x verified across all shift logs.'),
         ('CMP2611-0004', 'Annual Employee Data Privacy & GDPR Policy Acknowledgment', 'Data Privacy', 'Global / EU', '2026-12-10', 'Security Admin', 88, 'action_required', 'Pending digital signature from 2 remote staff members.')`
      )
      .run();
  }
}

export async function seedSampleBusinessData(db: DbClient, actorEmail: string): Promise<void> {
  const existingParties = (await db.prepare('SELECT COUNT(*) as cnt FROM third_parties').get()) as { cnt: number };
  if (existingParties.cnt > 0) {
    (await seedExtendedBusinessData(db, actorEmail));
    return;
  }

  (await db.exec('BEGIN'));
  try {
    const insertParty = db.prepare(
      `INSERT INTO third_parties (ref, name, party_type, email, phone, website, address, city, country, tax_id, payment_terms, credit_limit, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const p1 = Number(
      (await insertParty.run(
        'CU2611-0001',
        'Northwind Manufacturing Co.',
        'customer',
        'ap@northwind-mfg.example',
        '+1 (312) 555-0142',
        'https://northwind-mfg.example',
        '440 Industrial Parkway',
        'Chicago',
        'United States',
        'US-EIN-84-21904',
        'Net 30',
        120000,
        'active',
        'Key enterprise manufacturing partner for automated assembly sensors.'
      )).lastInsertRowid
    );
    const p2 = Number(
      (await insertParty.run(
        'CU2611-0002',
        'Vespera Logistics GmbH',
        'customer',
        'finance@vespera-logistics.example',
        '+49 89 555 8120',
        'https://vespera-logistics.example',
        'Landsberger Strasse 110',
        'Munich',
        'Germany',
        'DE-298441029',
        'Net 45',
        95000,
        'active',
        'European warehouse distribution rollout across Bavaria.'
      )).lastInsertRowid
    );
    const p3 = Number(
      (await insertParty.run(
        'PR2611-0003',
        'Helios Cold-Chain Systems',
        'prospect',
        'procurement@helios-coldchain.example',
        '+1 (415) 555-0199',
        'https://helios-coldchain.example',
        '820 Harbor Blvd',
        'Oakland',
        'United States',
        'US-EIN-92-44012',
        'Net 30',
        50000,
        'active',
        'Evaluating Q1 telemetry controller package.'
      )).lastInsertRowid
    );
    const p4 = Number(
      (await insertParty.run(
        'SU2611-0004',
        'Kestrel Precision Components',
        'supplier',
        'orders@kestrel-components.example',
        '+1 (512) 555-0168',
        'https://kestrel-components.example',
        '2100 Silicon Ridge',
        'Austin',
        'United States',
        'US-EIN-75-30918',
        'Net 30',
        80000,
        'active',
        'Primary supplier for CNC enclosures and industrial power supplies.'
      )).lastInsertRowid
    );
    const p5 = Number(
      (await insertParty.run(
        'CS2611-0005',
        'Boreal Maritime Freight',
        'customer_supplier',
        'billing@boreal-freight.example',
        '+1 (206) 555-0115',
        'https://boreal-freight.example',
        '95 Pier Ave',
        'Seattle',
        'United States',
        'US-EIN-61-88320',
        'Net 15',
        75000,
        'active',
        'Both freight vendor and SaaS fleet monitoring customer.'
      )).lastInsertRowid
    );

    const insertContact = db.prepare(
      `INSERT INTO contacts (third_party_id, first_name, last_name, job_title, email, phone, is_primary)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    (await insertContact.run(p1, 'Claire', 'Hendricks', 'VP of Operations', 'c.hendricks@northwind-mfg.example', '+1 (312) 555-0144', 1));
    (await insertContact.run(p1, 'Marcus', 'Vogel', 'Accounts Payable Lead', 'm.vogel@northwind-mfg.example', '+1 (312) 555-0149', 0));
    (await insertContact.run(p2, 'Lukas', 'Weber', 'Head of Procurement', 'l.weber@vespera-logistics.example', '+49 89 555 8122', 1));
    (await insertContact.run(p3, 'Nadia', 'Okafor', 'Systems Architect', 'n.okafor@helios-coldchain.example', '+1 (415) 555-0190', 1));
    (await insertContact.run(p4, 'David', 'Kowalski', 'Wholesale Desk', 'd.kowalski@kestrel-components.example', '+1 (512) 555-0170', 1));
    (await insertContact.run(p5, 'Hannah', 'Lindqvist', 'Logistics Director', 'h.lindqvist@boreal-freight.example', '+1 (206) 555-0118', 1));

    const insertWh = db.prepare(`INSERT INTO warehouses (ref, name, location, status) VALUES (?, ?, ?, 'active')`);
    const w1 = Number((await insertWh.run('WH-MAIN', 'Main Distribution Center', 'Chicago, IL')).lastInsertRowid);
    const w2 = Number((await insertWh.run('WH-WEST', 'West Coast Hub', 'Oakland, CA')).lastInsertRowid);
    const w3 = Number((await insertWh.run('WH-EU', 'Munich Fulfillment Depot', 'Munich, DE')).lastInsertRowid);

    const insertProd = db.prepare(
      `INSERT INTO products (ref, name, product_type, category, description, cost_price, sell_price, tax_rate, min_stock, barcode, on_sale, on_purchase)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    const pr1 = Number((await insertProd.run('PRD-1001', 'Industrial IoT Edge Gateway X4', 'product', 'Hardware', 'DIN-rail ruggedized telemetry gateway with dual Ethernet & LTE.', 320, 640, 20, 15, '3760024810014', 1)).lastInsertRowid);
    const pr2 = Number((await insertProd.run('PRD-1002', 'Optical Flow Conveyor Sensor', 'product', 'Sensors', 'High-speed IP67 optical sensor unit for automated lines.', 110, 245, 20, 25, '3760024810021', 1)).lastInsertRowid);
    const pr3 = Number((await insertProd.run('PRD-1003', '48V Redundant Power Module', 'product', 'Power', '240W industrial PSU with hot-swap failover relay.', 75, 165, 20, 20, '3760024810038', 1)).lastInsertRowid);
    const pr4 = Number((await insertProd.run('PRD-1004', 'Thermal Probe Kit (3-Pack)', 'product', 'Sensors', 'Calibrated PT1000 stainless cold-chain temperature probes.', 48, 120, 20, 30, '3760024810045', 1)).lastInsertRowid);
    const pr5 = Number((await insertProd.run('SRV-2001', 'On-Site Commissioning & Calibration', 'service', 'Professional Services', 'Full-day field engineering deployment and sensor calibration.', 450, 1250, 20, 0, '', 0)).lastInsertRowid);
    const pr6 = Number((await insertProd.run('SRV-2002', 'Annual Telemetry Cloud License', 'service', 'Subscriptions', '12-month fleet monitoring, alerting, and API retention.', 180, 960, 20, 0, '', 0)).lastInsertRowid);

    const insertStock = db.prepare(`INSERT INTO stock_levels (product_id, warehouse_id, quantity) VALUES (?, ?, ?)`);
    (await insertStock.run(pr1, w1, 42));
    (await insertStock.run(pr1, w2, 18));
    (await insertStock.run(pr1, w3, 12));
    (await insertStock.run(pr2, w1, 64));
    (await insertStock.run(pr2, w2, 11));
    (await insertStock.run(pr3, w1, 14));
    (await insertStock.run(pr3, w2, 4));
    (await insertStock.run(pr4, w1, 22));
    (await insertStock.run(pr4, w3, 6));

    const insertMove = db.prepare(
      `INSERT INTO stock_movements (product_id, warehouse_id, movement_type, quantity_delta, reason, doc_ref, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    (await insertMove.run(pr1, w1, 'in', 50, 'Initial opening stock balance', 'OPEN-2026', actorEmail));
    (await insertMove.run(pr1, w1, 'out', -8, 'Fulfilled sales shipment SO2611-0001', 'SO2611-0001', actorEmail));
    (await insertMove.run(pr2, w1, 'in', 64, 'Supplier receipt from Kestrel Precision', 'PO2611-0001', actorEmail));
    (await insertMove.run(pr3, w1, 'out', -12, 'Field replacement batch', 'SO2611-0001', actorEmail));

    const insertProposal = db.prepare(
      `INSERT INTO proposals (ref, third_party_id, title, issue_date, valid_until, status, lines_json, subtotal_ht, tax_total, total_ttc, notes, signed_by, signed_at, signature_name, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    (await insertProposal.run(
      'PR2611-0001',
      p1,
      'Chicago Plant Line-4 Telemetry Upgrade',
      '2026-11-02',
      '2026-12-02',
      'signed',
      JSON.stringify([
        { productId: pr1, ref: 'PRD-1001', label: 'Industrial IoT Edge Gateway X4', qty: 8, unitPrice: 640, discountPct: 5, taxRate: 20 },
        { productId: pr5, ref: 'SRV-2001', label: 'On-Site Commissioning & Calibration', qty: 2, unitPrice: 1250, discountPct: 0, taxRate: 20 },
      ]),
      7364,
      1472.8,
      8836.8,
      'Includes 5% volume discount on Edge Gateways.',
      'c.hendricks@northwind-mfg.example',
      '2026-11-04T16:30:00Z',
      'Claire Hendricks',
      actorEmail
    ));
    (await insertProposal.run(
      'PR2611-0002',
      p3,
      'Oakland Cold-Chain Pilot Rollout',
      '2026-11-18',
      '2026-12-18',
      'validated',
      JSON.stringify([
        { productId: pr4, ref: 'PRD-1004', label: 'Thermal Probe Kit (3-Pack)', qty: 20, unitPrice: 120, discountPct: 0, taxRate: 20 },
        { productId: pr6, ref: 'SRV-2002', label: 'Annual Telemetry Cloud License', qty: 3, unitPrice: 960, discountPct: 0, taxRate: 20 },
      ]),
      5280,
      1056,
      6336,
      'Awaiting customer signature on SLA addendum.',
      '',
      '',
      '',
      actorEmail
    ));
    (await insertProposal.run(
      'PR2611-0003',
      p2,
      'Munich Hub Conveyor Sensor Expansion',
      '2026-11-21',
      '2026-12-21',
      'draft',
      JSON.stringify([
        { productId: pr2, ref: 'PRD-1002', label: 'Optical Flow Conveyor Sensor', qty: 30, unitPrice: 245, discountPct: 10, taxRate: 20 },
      ]),
      6615,
      1323,
      7938,
      'Draft quote pending logistics confirmation.',
      '',
      '',
      '',
      actorEmail
    ));

    const insertSO = db.prepare(
      `INSERT INTO sales_orders (ref, third_party_id, proposal_ref, order_date, delivery_date, warehouse_id, incoterm, status, lines_json, subtotal_ht, tax_total, total_ttc, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    (await insertSO.run(
      'SO2611-0001',
      p1,
      'PR2611-0001',
      '2026-11-05',
      '2026-11-12',
      w1,
      'DDP',
      'billed',
      JSON.stringify([
        { productId: pr1, ref: 'PRD-1001', label: 'Industrial IoT Edge Gateway X4', qty: 8, unitPrice: 640, discountPct: 5, taxRate: 20 },
        { productId: pr5, ref: 'SRV-2001', label: 'On-Site Commissioning & Calibration', qty: 2, unitPrice: 1250, discountPct: 0, taxRate: 20 },
      ]),
      7364,
      1472.8,
      8836.8,
      'Shipped and invoiced.',
      actorEmail
    ));
    (await insertSO.run(
      'SO2611-0002',
      p2,
      '',
      '2026-11-19',
      '2026-11-29',
      w3,
      'DAP',
      'validated',
      JSON.stringify([
        { productId: pr1, ref: 'PRD-1001', label: 'Industrial IoT Edge Gateway X4', qty: 5, unitPrice: 640, discountPct: 0, taxRate: 20 },
        { productId: pr6, ref: 'SRV-2002', label: 'Annual Telemetry Cloud License', qty: 5, unitPrice: 960, discountPct: 0, taxRate: 20 },
      ]),
      8000,
      1600,
      9600,
      'Ready for dispatch from Munich depot.',
      actorEmail
    ));

    const insertPO = db.prepare(
      `INSERT INTO purchase_orders (ref, third_party_id, order_date, expected_date, warehouse_id, incoterm, status, lines_json, subtotal_ht, tax_total, total_ttc, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    (await insertPO.run(
      'PO2611-0001',
      p4,
      '2026-11-04',
      '2026-11-14',
      w1,
      'FOB',
      'received',
      JSON.stringify([
        { productId: pr2, ref: 'PRD-1002', label: 'Optical Flow Conveyor Sensor', qty: 64, unitPrice: 110, discountPct: 0, taxRate: 20 },
      ]),
      7040,
      1408,
      8448,
      'Received in full at Main Distribution Center.',
      actorEmail
    ));
    (await insertPO.run(
      'PO2611-0002',
      p4,
      '2026-11-20',
      '2026-11-30',
      w1,
      'CIF',
      'ordered',
      JSON.stringify([
        { productId: pr3, ref: 'PRD-1003', label: '48V Redundant Power Module', qty: 40, unitPrice: 75, discountPct: 0, taxRate: 20 },
        { productId: pr4, ref: 'PRD-1004', label: 'Thermal Probe Kit (3-Pack)', qty: 35, unitPrice: 48, discountPct: 0, taxRate: 20 },
      ]),
      4680,
      936,
      5616,
      'Replenishment order for low-stock SKUs.',
      actorEmail
    ));

    const insertInv = db.prepare(
      `INSERT INTO invoices (ref, invoice_type, invoice_kind, third_party_id, source_ref, issue_date, due_date, status, lines_json, subtotal_ht, tax_total, total_ttc, amount_paid, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    (await insertInv.run(
      'IN2611-0001',
      'customer',
      'standard',
      p1,
      'SO2611-0001',
      '2026-11-12',
      '2026-12-12',
      'paid',
      JSON.stringify([
        { productId: pr1, ref: 'PRD-1001', label: 'Industrial IoT Edge Gateway X4', qty: 8, unitPrice: 640, discountPct: 5, taxRate: 20 },
        { productId: pr5, ref: 'SRV-2001', label: 'On-Site Commissioning & Calibration', qty: 2, unitPrice: 1250, discountPct: 0, taxRate: 20 },
      ]),
      7364,
      1472.8,
      8836.8,
      8836.8,
      'Paid via ACH wire.',
      actorEmail
    ));
    (await insertInv.run(
      'IN2611-0002',
      'customer',
      'standard',
      p5,
      '',
      '2026-10-15',
      '2026-10-30',
      'partial',
      JSON.stringify([
        { productId: pr6, ref: 'SRV-2002', label: 'Annual Telemetry Cloud License', qty: 6, unitPrice: 960, discountPct: 0, taxRate: 20 },
      ]),
      5760,
      1152,
      6912,
      3500,
      '50% deposit received; remaining balance overdue.',
      actorEmail
    ));
    (await insertInv.run(
      'IN2611-0003',
      'customer',
      'standard',
      p2,
      '',
      '2026-11-16',
      '2026-12-31',
      'validated',
      JSON.stringify([
        { productId: pr2, ref: 'PRD-1002', label: 'Optical Flow Conveyor Sensor', qty: 20, unitPrice: 245, discountPct: 0, taxRate: 20 },
      ]),
      4900,
      980,
      5880,
      0,
      'Awaiting Net 45 settlement.',
      actorEmail
    ));
    (await insertInv.run(
      'SI2611-0001',
      'supplier',
      'standard',
      p4,
      'PO2611-0001',
      '2026-11-14',
      '2026-12-14',
      'validated',
      JSON.stringify([
        { productId: pr2, ref: 'PRD-1002', label: 'Optical Flow Conveyor Sensor', qty: 64, unitPrice: 110, discountPct: 0, taxRate: 20 },
      ]),
      7040,
      1408,
      8448,
      0,
      'Supplier invoice verified against warehouse receipt.',
      actorEmail
    ));

    const insertBank = db.prepare(
      `INSERT INTO bank_accounts (ref, name, bank_name, account_number, currency, balance, account_type, status)
       VALUES (?, ?, ?, ?, 'USD', ?, ?, 'active')`
    );
    const b1 = Number((await insertBank.run('BNK-OPS', 'Corporate Operating Checking', 'JPMorgan Chase', '•••• 4821', 148920.8, 'checking')).lastInsertRowid);
    const b2 = Number((await insertBank.run('BNK-RES', 'Treasury Reserve Savings', 'Silicon Valley Commercial', '•••• 9014', 215000.0, 'savings')).lastInsertRowid);
    (await insertBank.run('CSH-HQ', 'Chicago HQ Petty Cash', 'Internal Cash Box', 'HQ-SAFE-01', 2450.0, 'cash'));

    const insertTx = db.prepare(
      `INSERT INTO bank_transactions (bank_account_id, tx_date, label, category, amount, direction, invoice_ref, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    (await insertTx.run(b1, '2026-11-14', 'Payment IN2611-0001 — Northwind Manufacturing Co.', 'Customer Payment', 8836.8, 'credit', 'IN2611-0001', actorEmail));
    (await insertTx.run(b1, '2026-10-20', 'Deposit IN2611-0002 — Boreal Maritime Freight', 'Customer Payment', 3500.0, 'credit', 'IN2611-0002', actorEmail));
    (await insertTx.run(b1, '2026-11-01', 'Warehouse Lease — Chicago Distribution Center', 'Facilities', 6800.0, 'debit', '', actorEmail));
    (await insertTx.run(b2, '2026-11-05', 'Quarterly Capital Allocation Transfer', 'Treasury Transfer', 25000.0, 'credit', '', actorEmail));

    const insertProj = db.prepare(
      `INSERT INTO projects (ref, title, third_party_id, start_date, due_date, budget_amount, status, progress, description, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const pj1 = Number(
      (await insertProj.run(
        'PJ2611-0001',
        'Northwind Line-4 Automation Rollout',
        p1,
        '2026-11-01',
        '2026-12-15',
        18500,
        'active',
        65,
        'End-to-end deployment of Edge Gateways and conveyor sensor telemetry.',
        actorEmail
      )).lastInsertRowid
    );
    const pj2 = Number(
      (await insertProj.run(
        'PJ2611-0002',
        'Vespera Munich Depot Integration',
        p2,
        '2026-11-10',
        '2027-01-20',
        24000,
        'active',
        30,
        'ERP EDI sync and regional warehouse telemetry onboarding.',
        actorEmail
      )).lastInsertRowid
    );

    const insertTask = db.prepare(
      `INSERT INTO tasks (project_id, ref, title, assignee_name, priority, status, estimated_hours, logged_hours, progress, due_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    (await insertTask.run(pj1, 'TSK-101', 'Rack-mount 8x Edge Gateways & VLAN config', 'Field Engineering Team', 'high', 'done', 16, 14.5, 100, '2026-11-14'));
    (await insertTask.run(pj1, 'TSK-102', 'Calibrate optical sensors on Conveyor B', 'Field Engineering Team', 'high', 'in_progress', 12, 7.5, 60, '2026-11-28'));
    (await insertTask.run(pj1, 'TSK-103', 'Client UAT sign-off & handover', 'Operations Lead', 'medium', 'todo', 8, 0, 0, '2026-12-10'));
    (await insertTask.run(pj2, 'TSK-201', 'Provision Munich EU cloud tenant & RBAC', 'Platform Ops', 'high', 'done', 10, 9.0, 100, '2026-11-18'));
    (await insertTask.run(pj2, 'TSK-202', 'Configure automated low-stock webhook alerts', 'Platform Ops', 'medium', 'in_progress', 14, 4.0, 30, '2026-12-08'));

    (await db.exec('COMMIT'));
  } catch (err) {
    (await db.exec('ROLLBACK'));
    throw err;
  }

  (await seedExtendedBusinessData(db, actorEmail));
  (await seedAdminAuditBaselineData(db, actorEmail));
  (await seedEventGuestFormsData(db, actorEmail));
  (await seedCrmWebFormsData(db, actorEmail));
}

export const DEFAULT_GUEST_FORM_FIELDS = [
  { id: 'fld_date', key: 'date', label: 'Date', type: 'date', required: true, placeholder: 'YYYY-MM-DD', tall: false },
  { id: 'fld_company', key: 'company_name', label: 'Company Name', type: 'text', required: true, placeholder: 'Company or organization name', tall: false },
  { id: 'fld_last_name', key: 'last_name', label: 'Last Name', type: 'text', required: true, placeholder: 'Family name / surname', tall: false },
  { id: 'fld_first_name', key: 'first_name', label: 'First Name', type: 'text', required: true, placeholder: 'Given name', tall: false },
  { id: 'fld_contact_no', key: 'contact_no', label: 'Contact no.', type: 'tel', required: false, placeholder: '+63 9XX XXX XXXX', tall: false },
  { id: 'fld_email', key: 'email', label: 'Email', type: 'email', required: false, placeholder: 'guest@company.com', tall: false },
  { id: 'fld_position', key: 'position', label: 'Position', type: 'text', required: false, placeholder: 'Job title / role', tall: false },
  { id: 'fld_contact_person', key: 'contact_person', label: 'Contact Person In KSCAT', type: 'text', required: false, placeholder: 'Attending KSCAT representative', tall: false },
  { id: 'fld_interest', key: 'interest_notes', label: 'Interest in Products / Discussion', type: 'textarea', required: false, placeholder: 'Products discussed, process equipment, automation needs, or follow-up notes', tall: true },
];

export async function seedEventGuestFormsData(db: DbClient, actorEmail: string): Promise<void> {
  const existing = (await db.prepare('SELECT COUNT(*) as cnt FROM event_guest_forms').get()) as { cnt: number };
  if (existing.cnt > 0) return;

  const actor = actorEmail && actorEmail !== 'system-upgrade' ? actorEmail : 'admin@kscat-erp.example';
  const orgEvt = (await db.prepare('SELECT id FROM org_events ORDER BY id ASC LIMIT 1').get()) as { id: number } | undefined;

  const wofexRes = await db
    .prepare(
      `INSERT INTO event_guest_forms
       (ref, slug, org_event_id, event_name, event_date_display, event_start_date, event_end_date, venue,
        sheet_title, company_subtitle, show_logo, title_color, date_color, fields_json, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'active', ?)`
    )
    .run(
      'EGF2611-0001',
      'wofex-manila-2025',
      null,
      'WOFEX MANILA',
      '6-9 AUGUST 2025',
      '2025-08-06',
      '2025-08-09',
      'SMX Convention Center & World Trade Center, Manila',
      'CLIENT INFORMATION SHEET',
      'KS CROSS ASIA TECHNOLOGIES INC.',
      '#EAB308',
      '#1D4ED8',
      JSON.stringify(DEFAULT_GUEST_FORM_FIELDS),
      actor
    );
  const wofexId = Number(wofexRes.lastInsertRowid);

  await db
    .prepare(
      `INSERT INTO event_guest_forms
       (ref, slug, org_event_id, event_name, event_date_display, event_start_date, event_end_date, venue,
        sheet_title, company_subtitle, show_logo, title_color, date_color, fields_json, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'active', ?)`
    )
    .run(
      'EGF2611-0002',
      'propak-telemetry-summit-2026',
      orgEvt?.id ?? null,
      'INDUSTRIAL TELEMETRY SUMMIT',
      '12-14 DECEMBER 2026',
      '2026-12-12',
      '2026-12-14',
      'Chicago Merchandise Mart',
      'CLIENT INFORMATION SHEET',
      'KS CROSS ASIA TECHNOLOGIES INC.',
      '#EAB308',
      '#1D4ED8',
      JSON.stringify(DEFAULT_GUEST_FORM_FIELDS),
      actor
    );

  const sampleSub1 = {
    date: '2025-08-07',
    company_name: 'Pacific Harvest Food Processing Corp.',
    last_name: 'Reyes',
    first_name: 'Clarissa',
    contact_no: '+63 917 555 0142',
    email: 'c.reyes@pacificharvest.ph',
    position: 'Plant Engineering Manager',
    contact_person: 'Iham',
    interest_notes: 'Interested in sanitary tank fabrication, CIP piping installation, and PLC HMI upgrade for bottling line 2.',
  };
  await db
    .prepare(
      `INSERT INTO event_guest_submissions
       (ref, form_id, submitted_date, company_name, last_name, first_name, contact_no, email, position, contact_person, interest_notes, responses_json, lead_status, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'qualified', 'staff_entry', ?)`
    )
    .run(
      'GST2611-0001',
      wofexId,
      sampleSub1.date,
      sampleSub1.company_name,
      sampleSub1.last_name,
      sampleSub1.first_name,
      sampleSub1.contact_no,
      sampleSub1.email,
      sampleSub1.position,
      sampleSub1.contact_person,
      sampleSub1.interest_notes,
      JSON.stringify(sampleSub1),
      actor
    );

  const sampleSub2 = {
    date: '2025-08-08',
    company_name: 'Metro Dairy & Beverage Industries',
    last_name: 'Villanueva',
    first_name: 'Mateo',
    contact_no: '+63 918 555 0188',
    email: 'mvillanueva@metrodairy.com.ph',
    position: 'Maintenance & Utilities Head',
    contact_person: 'Iham',
    interest_notes: 'Requesting quotation on Donaldson filtration elements and CinchSeal rotary shaft seals.',
  };
  await db
    .prepare(
      `INSERT INTO event_guest_submissions
       (ref, form_id, submitted_date, company_name, last_name, first_name, contact_no, email, position, contact_person, interest_notes, responses_json, lead_status, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 'public_kiosk', ?)`
    )
    .run(
      'GST2611-0002',
      wofexId,
      sampleSub2.date,
      sampleSub2.company_name,
      sampleSub2.last_name,
      sampleSub2.first_name,
      sampleSub2.contact_no,
      sampleSub2.email,
      sampleSub2.position,
      sampleSub2.contact_person,
      sampleSub2.interest_notes,
      JSON.stringify(sampleSub2),
      'kiosk-guest'
    );
}

export const DEFAULT_CRM_WEB_FORM_FIELDS = [
  {
    id: 'crm_fld_company',
    key: 'company_name',
    label: 'Company / Organization',
    type: 'text',
    required: true,
    placeholder: 'Acme Manufacturing Corp.',
    crmMapping: 'company_name',
  },
  {
    id: 'crm_fld_name',
    key: 'full_name',
    label: 'Full Name',
    type: 'text',
    required: true,
    placeholder: 'Jane Doe',
    crmMapping: 'full_name',
  },
  {
    id: 'crm_fld_email',
    key: 'email',
    label: 'Work Email',
    type: 'email',
    required: true,
    placeholder: 'jane@company.com',
    crmMapping: 'email',
  },
  {
    id: 'crm_fld_phone',
    key: 'phone',
    label: 'Phone Number',
    type: 'tel',
    required: false,
    placeholder: '+63 9XX XXX XXXX',
    crmMapping: 'phone',
  },
  {
    id: 'crm_fld_title',
    key: 'job_title',
    label: 'Role / Job Title',
    type: 'text',
    required: false,
    placeholder: 'Procurement Manager',
    crmMapping: 'job_title',
  },
  {
    id: 'crm_fld_interest',
    key: 'inquiry_type',
    label: 'Inquiry Topic',
    type: 'select',
    required: true,
    placeholder: 'Select a topic...',
    options: ['Product Quotation', 'Technical Consultation', 'Supplier Onboarding', 'Partnership Inquiry'],
    crmMapping: 'notes',
  },
  {
    id: 'crm_fld_notes',
    key: 'message',
    label: 'Project Requirements / Message',
    type: 'textarea',
    required: false,
    placeholder: 'Tell us about your timeline, volume, or technical specifications...',
    crmMapping: 'notes',
  },
];

export async function seedCrmWebFormsData(db: DbClient, actorEmail: string): Promise<void> {
  const existing = (await db.prepare('SELECT COUNT(*) as cnt FROM crm_web_forms').get()) as { cnt: number };
  if (existing.cnt > 0) return;

  const actor = actorEmail && actorEmail !== 'system-upgrade' ? actorEmail : 'admin@kscat-erp.example';
  const res = await db
    .prepare(
      `INSERT INTO crm_web_forms
       (ref, slug, name, headline, description, submit_label, success_message, redirect_url,
        default_party_type, auto_create_crm, accent_color, theme_mode, border_radius, allowed_origins, fields_json, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, '', 'prospect', 1, '#C2410C', 'light', 'rounded', '*', ?, 'active', ?)`
    )
    .run(
      'CFM2611-0001',
      'website-quote-request',
      'Website Contact & Quote Request',
      'Request a Commercial Quote',
      'Share your contact details and project requirements. Our engineering and sales team responds within one business day.',
      'Submit Inquiry',
      'Thank you! Your inquiry has been synced with our CRM team and a representative will reach out shortly.',
      JSON.stringify(DEFAULT_CRM_WEB_FORM_FIELDS),
      actor
    );
  const formId = Number(res.lastInsertRowid);

  const prospect = (await db
    .prepare(`SELECT id FROM third_parties WHERE party_type = 'prospect' ORDER BY id ASC LIMIT 1`)
    .get()) as { id: number } | undefined;

  await db
    .prepare(
      `INSERT INTO crm_web_submissions
       (ref, form_id, company_name, contact_name, email, phone, job_title, city, country, website, notes, responses_json, source_origin, lead_status, third_party_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      'WEB2611-0001',
      formId,
      'Visayas Cold Chain Logistics Inc.',
      'Ramon Alcantara',
      'r.alcantara@visayascoldchain.ph',
      '+63 917 812 4409',
      'Operations Director',
      'Cebu City',
      'Philippines',
      'https://visayascoldchain.ph',
      'Product Quotation — Stainless chilled-water buffer tanks and PLC temperature monitoring.',
      JSON.stringify({
        company_name: 'Visayas Cold Chain Logistics Inc.',
        full_name: 'Ramon Alcantara',
        email: 'r.alcantara@visayascoldchain.ph',
        phone: '+63 917 812 4409',
        job_title: 'Operations Director',
        inquiry_type: 'Product Quotation',
        message: 'Stainless chilled-water buffer tanks and PLC temperature monitoring for Cebu hub.',
      }),
      'https://www.kscat.com/contact',
      prospect ? 'converted' : 'new',
      prospect?.id ?? null
    );

  await db
    .prepare(
      `INSERT INTO crm_web_submissions
       (ref, form_id, company_name, contact_name, email, phone, job_title, city, country, website, notes, responses_json, source_origin, lead_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')`
    )
    .run(
      'WEB2611-0002',
      formId,
      'Bayanihan Agro-Industrial Co.',
      'Therese Mendoza',
      'tmendoza@bayanihanagro.com',
      '+63 922 610 9931',
      'Plant Procurement Lead',
      'Davao City',
      'Philippines',
      '',
      'Technical Consultation — Looking for sanitary piping layout review and Donaldson filter cartridges.',
      JSON.stringify({
        company_name: 'Bayanihan Agro-Industrial Co.',
        full_name: 'Therese Mendoza',
        email: 'tmendoza@bayanihanagro.com',
        phone: '+63 922 610 9931',
        job_title: 'Plant Procurement Lead',
        inquiry_type: 'Technical Consultation',
        message: 'Looking for sanitary piping layout review and Donaldson filter cartridges.',
      }),
      'https://portal.partner-site.com/rfq',
    );
}

export async function seedAdminAuditBaselineData(db: DbClient, actorEmail: string): Promise<void> {
  const existingConfigAudit = (await db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM audit_logs
       WHERE action IN ('UPDATE_SECURITY_POLICY', 'UPDATE_SYSTEM_SETTINGS', 'UPDATE_ROLE_PERMISSIONS')`
    )
    .get()) as { cnt: number };
  if (existingConfigAudit.cnt > 0) return;

  const actor = actorEmail && actorEmail !== 'system-upgrade' ? actorEmail : 'admin@kscat-erp.example';
  const entries: Array<{
    action: string;
    module: string;
    entityRef: string;
    details: string;
    severity: 'info' | 'warning' | 'critical';
    changes: Array<{ field: string; before: unknown; after: unknown }>;
  }> = [
    {
      action: 'UPDATE_SECURITY_POLICY',
      module: 'admin',
      entityRef: 'security_policy',
      details: 'Hardened brute-force lockout threshold and minimum password length policy.',
      severity: 'warning',
      changes: [
        { field: 'max_failed_attempts', before: 10, after: 5 },
        { field: 'lockout_minutes', before: 5, after: 15 },
        { field: 'min_password_length', before: 8, after: 10 },
      ],
    },
    {
      action: 'UPDATE_SYSTEM_SETTINGS',
      module: 'admin',
      entityRef: 'KSCAT-ERP',
      details: 'Configured organization identity, corporate TIN, default reporting currency (USD), and Net 30 payment terms.',
      severity: 'info',
      changes: [
        { field: 'company_name', before: '', after: 'KS Cross Asia Technologies Inc.' },
        { field: 'default_currency', before: 'EUR', after: 'USD' },
        { field: 'default_tax_rate', before: 0, after: 12 },
        { field: 'default_payment_terms', before: 'Due on Receipt', after: 'Net 30' },
      ],
    },
    {
      action: 'UPDATE_ROLE_PERMISSIONS',
      module: 'admin',
      entityRef: 'finance_manager',
      details: 'Configured Finance Manager RBAC matrix grants and enabled billing validation authority.',
      severity: 'warning',
      changes: [
        { field: 'billing.validate', before: false, after: true },
        { field: 'billing.record_payment', before: false, after: true },
        { field: 'audit.read', before: false, after: true },
      ],
    },
    {
      action: 'ENABLE_MODULE',
      module: 'admin',
      entityRef: 'accounting',
      details: 'Activated General Accounting & Double-Entry Ledger ERP module.',
      severity: 'info',
      changes: [{ field: 'enabled', before: 'disabled', after: 'enabled' }],
    },
    {
      action: 'UPDATE_INTEGRATION',
      module: 'admin',
      entityRef: 'ldap',
      details: 'Configured LDAPS directory endpoint (ldap.internal.corp:636) with read-only bind account.',
      severity: 'warning',
      changes: [
        { field: 'host', before: '', after: 'ldap.internal.corp' },
        { field: 'port', before: 389, after: 636 },
      ],
    },
  ];

  for (const item of entries) {
    await writeAuditLog(db, {
      userId: null,
      userEmail: actor,
      action: item.action,
      module: item.module,
      entityRef: item.entityRef,
      details: item.details,
      ipAddress: '127.0.0.1',
      severity: item.severity,
      changes: item.changes,
    });
  }
}

export interface AuditChangeDiff {
  field: string;
  before: unknown;
  after: unknown;
}

const SENSITIVE_AUDIT_FIELD_RE = /(password|secret|token|recovery|hash|apikey|api_key)/i;

export async function writeAuditLog(
  db: DbClient,
  params: {
    userId?: number | null;
    userEmail: string;
    action: string;
    module: string;
    entityRef?: string;
    details?: string;
    changes?: AuditChangeDiff[];
    ipAddress?: string;
    severity?: 'info' | 'warning' | 'critical';
  }
): Promise<void> {
  const safeChanges = Array.isArray(params.changes) && params.changes.length > 0
    ? params.changes.map((c) =>
        SENSITIVE_AUDIT_FIELD_RE.test(c.field)
          ? { field: c.field, before: '[redacted]', after: '[redacted]' }
          : c
      )
    : [];
  const changesJson = safeChanges.length > 0 ? JSON.stringify(safeChanges) : '';

  (await db.prepare(
    `INSERT INTO audit_logs (user_id, user_email, action, module, entity_ref, details, changes_json, ip_address, severity)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId ?? null,
    params.userEmail,
    params.action,
    params.module,
    params.entityRef ?? '',
    params.details ?? '',
    changesJson,
    params.ipAddress ?? '',
    params.severity ?? 'info'
  ));
}

export async function getChallengeSigningSecret(db: DbClient, env: AppEnv): Promise<string> {
  if (env.SESSION_SECRET && env.SESSION_SECRET.trim()) {
    return env.SESSION_SECRET.trim();
  }
  const existing = (await db
    .prepare("SELECT config_json FROM integrations_config WHERE config_key = '_internal_challenge_key'")
    .get()) as { config_json: string } | undefined;
  if (existing?.config_json) {
    try {
      const parsed = JSON.parse(existing.config_json) as { secret?: string };
      if (parsed.secret) return parsed.secret;
    } catch {
      // regenerate below
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  await db
    .prepare(`INSERT OR IGNORE INTO integrations_config (config_key, config_json) VALUES ('_internal_challenge_key', ?)`)
    .run(JSON.stringify({ secret: generated }));
  const saved = (await db
    .prepare("SELECT config_json FROM integrations_config WHERE config_key = '_internal_challenge_key'")
    .get()) as { config_json: string } | undefined;
  if (saved?.config_json) {
    try {
      const parsed = JSON.parse(saved.config_json) as { secret?: string };
      if (parsed.secret) return parsed.secret;
    } catch {
      // fall back
    }
  }
  return generated;
}

const initializedDbs = new WeakSet<object>();
let d1IsolateSchemaReady = false;

export async function initDatabase(db: DbClient): Promise<void> {
  if (initializedDbs.has(db)) {
    return;
  }
  if (db.dialect === 'd1' && d1IsolateSchemaReady) {
    initializedDbs.add(db);
    return;
  }

  if (db.dialect === 'sqlite') {
    await db.exec('PRAGMA journal_mode = WAL;');
  } else {
    // Fast probe on cold Cloudflare Worker isolates: skip full DDL if already initialized & upgraded
    try {
      const row = await db.prepare('SELECT id, theme_preset, theme_accent, theme_surface, theme_mode FROM system_settings WHERE id = 1').get();
      await db.prepare('SELECT invoice_kind, project_id, currency FROM invoices LIMIT 1').get();
      await db.prepare('SELECT reconciled FROM bank_transactions LIMIT 1').get();
      await db.prepare('SELECT project_id, currency, exchange_rate, original_amount FROM journal_entries LIMIT 1').get();
      await db.prepare('SELECT id FROM fixed_assets LIMIT 1').get();
      await db.prepare('SELECT tax_id FROM employees LIMIT 1').get();
      await db.prepare('SELECT id FROM kpi_evaluations LIMIT 1').get();
      await db.prepare('SELECT id FROM bank_statement_lines LIMIT 1').get();
      await db.prepare('SELECT id FROM fiscal_budgets LIMIT 1').get();
      await db.prepare('SELECT id FROM currency_period_rates LIMIT 1').get();
      await db.prepare('SELECT currency, base_amount, department, department_head_email, decision_notes FROM expense_reports LIMIT 1').get();
      await db.prepare('SELECT id FROM workflow_notifications LIMIT 1').get();
      await db.prepare('SELECT start_date, due_days, auto_schedule, auto_validate, occurrences_count FROM recurring_invoices LIMIT 1').get();
      await db.prepare('SELECT id FROM recurring_invoice_runs LIMIT 1').get();
      await db.prepare('SELECT changes_json FROM audit_logs LIMIT 1').get();
      await db.prepare('SELECT id FROM event_guest_forms LIMIT 1').get();
      await db.prepare('SELECT id FROM event_guest_submissions LIMIT 1').get();
      await db.prepare('SELECT id FROM crm_web_forms LIMIT 1').get();
      await db.prepare('SELECT id FROM crm_web_submissions LIMIT 1').get();
      if (row) {
        d1IsolateSchemaReady = true;
        initializedDbs.add(db);
        return;
      }
    } catch {
      // Fresh or unmigrated D1 database: run full DDL + defaults below
    }
  }

  await db.exec(SCHEMA_SQL);

  // Safe additive migrations for existing databases
  await ensureColumn(db, 'audit_logs', 'changes_json', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'users', 'phone', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'users', 'job_title', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'users', 'department', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'users', 'timezone', "TEXT NOT NULL DEFAULT 'Asia/Manila'");
  await ensureColumn(db, 'third_parties', 'social_json', "TEXT NOT NULL DEFAULT '{}'");
  await ensureColumn(db, 'products', 'barcode', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'proposals', 'signed_by', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'proposals', 'signed_at', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'proposals', 'signature_name', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'sales_orders', 'incoterm', "TEXT NOT NULL DEFAULT 'EXW'");
  await ensureColumn(db, 'purchase_orders', 'incoterm', "TEXT NOT NULL DEFAULT 'FOB'");
  await ensureColumn(db, 'invoices', 'invoice_kind', "TEXT NOT NULL DEFAULT 'standard'");
  await ensureColumn(db, 'invoices', 'project_id', 'INTEGER');
  await ensureColumn(db, 'invoices', 'currency', "TEXT NOT NULL DEFAULT 'USD'");
  await ensureColumn(db, 'invoices', 'exchange_rate', 'REAL NOT NULL DEFAULT 1');
  await ensureColumn(db, 'bank_transactions', 'reconciled', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(db, 'bank_transactions', 'reconciled_at', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'bank_transactions', 'statement_ref', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'journal_entries', 'project_id', 'INTEGER');
  await ensureColumn(db, 'journal_entries', 'currency', "TEXT NOT NULL DEFAULT 'USD'");
  await ensureColumn(db, 'journal_entries', 'exchange_rate', 'REAL NOT NULL DEFAULT 1');
  await ensureColumn(db, 'journal_entries', 'original_amount', 'REAL NOT NULL DEFAULT 0');
  await ensureColumn(db, 'journal_entries', 'is_reversal', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(db, 'journal_entries', 'reversed_entry_ref', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'employment_type', "TEXT NOT NULL DEFAULT 'Full-Time'");
  await ensureColumn(db, 'employees', 'tax_id', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'bank_account', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'emergency_contact', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'employees', 'job_history_json', "TEXT NOT NULL DEFAULT '[]'");
  await ensureColumn(db, 'employees', 'tax_documents_json', "TEXT NOT NULL DEFAULT '[]'");
  await ensureColumn(db, 'expense_reports', 'currency', "TEXT NOT NULL DEFAULT 'USD'");
  await ensureColumn(db, 'expense_reports', 'exchange_rate', 'REAL NOT NULL DEFAULT 1');
  await ensureColumn(db, 'expense_reports', 'base_amount', 'REAL NOT NULL DEFAULT 0');
  await ensureColumn(db, 'expense_reports', 'department', "TEXT NOT NULL DEFAULT 'Operations'");
  await ensureColumn(db, 'expense_reports', 'department_head_email', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'expense_reports', 'merchant', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'expense_reports', 'receipt_ref', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'expense_reports', 'project_id', 'INTEGER');
  await ensureColumn(db, 'expense_reports', 'submitted_by_email', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'expense_reports', 'submitted_at', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'expense_reports', 'reviewed_by', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'expense_reports', 'reviewed_at', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'expense_reports', 'decision_notes', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'expense_reports', 'paid_at', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'recurring_invoices', 'start_date', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'recurring_invoices', 'end_date', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'recurring_invoices', 'due_days', 'INTEGER NOT NULL DEFAULT 30');
  await ensureColumn(db, 'recurring_invoices', 'auto_schedule', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'recurring_invoices', 'auto_validate', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(db, 'recurring_invoices', 'max_occurrences', 'INTEGER');
  await ensureColumn(db, 'recurring_invoices', 'occurrences_count', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(db, 'recurring_invoices', 'last_run_at', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'recurring_invoices', 'subtotal_ht', 'REAL NOT NULL DEFAULT 0');
  await ensureColumn(db, 'recurring_invoices', 'tax_total', 'REAL NOT NULL DEFAULT 0');
  await ensureColumn(db, 'system_settings', 'theme_preset', "TEXT NOT NULL DEFAULT 'terracotta'");
  await ensureColumn(db, 'system_settings', 'theme_accent', "TEXT NOT NULL DEFAULT '#c2410c'");
  await ensureColumn(db, 'system_settings', 'theme_surface', "TEXT NOT NULL DEFAULT 'zinc'");
  await ensureColumn(db, 'system_settings', 'theme_mode', "TEXT NOT NULL DEFAULT 'light'");

  // Upgrade legacy recurring_invoices CHECK constraint if created with only (monthly, quarterly, annual)
  try {
    const recSchema = (await db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'recurring_invoices'")
      .get()) as { sql?: string } | undefined;
    if (recSchema?.sql && !recSchema.sql.includes("'weekly'")) {
      await db.exec('BEGIN');
      try {
        await db.exec(`
          CREATE TABLE recurring_invoices_v2 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ref TEXT NOT NULL UNIQUE,
            invoice_type TEXT NOT NULL DEFAULT 'customer' CHECK (invoice_type IN ('customer', 'supplier')),
            third_party_id INTEGER NOT NULL REFERENCES third_parties(id),
            project_id INTEGER,
            title TEXT NOT NULL,
            frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('weekly', 'biweekly', 'monthly', 'quarterly', 'semi_annual', 'annual')),
            start_date TEXT NOT NULL DEFAULT '',
            end_date TEXT NOT NULL DEFAULT '',
            next_run_date TEXT NOT NULL,
            due_days INTEGER NOT NULL DEFAULT 30,
            currency TEXT NOT NULL DEFAULT 'USD',
            lines_json TEXT NOT NULL DEFAULT '[]',
            subtotal_ht REAL NOT NULL DEFAULT 0,
            tax_total REAL NOT NULL DEFAULT 0,
            total_ttc REAL NOT NULL DEFAULT 0,
            auto_schedule INTEGER NOT NULL DEFAULT 1,
            auto_validate INTEGER NOT NULL DEFAULT 0,
            max_occurrences INTEGER,
            occurrences_count INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended')),
            last_generated_ref TEXT NOT NULL DEFAULT '',
            last_run_at TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            created_by TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          INSERT INTO recurring_invoices_v2 (
            id, ref, invoice_type, third_party_id, project_id, title, frequency,
            start_date, end_date, next_run_date, due_days, currency, lines_json,
            subtotal_ht, tax_total, total_ttc, auto_schedule, auto_validate,
            max_occurrences, occurrences_count, status, last_generated_ref, last_run_at, notes, created_by, created_at
          )
          SELECT
            id, ref, invoice_type, third_party_id, project_id, title, frequency,
            start_date, end_date, next_run_date, due_days, currency, lines_json,
            subtotal_ht, tax_total, total_ttc, auto_schedule, auto_validate,
            max_occurrences, occurrences_count, status, last_generated_ref, last_run_at, notes, created_by, created_at
          FROM recurring_invoices;
          DROP TABLE recurring_invoices;
          ALTER TABLE recurring_invoices_v2 RENAME TO recurring_invoices;
        `);
        await db.exec('COMMIT');
      } catch (migErr) {
        await db.exec('ROLLBACK');
        throw migErr;
      }
    }
  } catch {
    // Ignore if sqlite_master is unavailable in specific driver environments
  }

  await ensureDefaults(db);

  const preExistingParties = (await db.prepare('SELECT COUNT(*) as cnt FROM third_parties').get()) as { cnt: number };
  if (preExistingParties.cnt > 0) {
    await seedExtendedBusinessData(db, 'system-upgrade');
    await seedHrExtendedData(db, 'system-upgrade');
    await seedFinanceExtendedData(db, 'system-upgrade');
    await seedBankReconciliationData(db, 'system-upgrade');
    await seedFiscalBudgetsData(db, 'system-upgrade');
    await seedCurrencyPeriodRatesData(db, 'system-upgrade');
    await seedExpenseWorkflowData(db, 'system-upgrade');
    await seedAdminAuditBaselineData(db, 'system-upgrade');
    await seedEventGuestFormsData(db, 'system-upgrade');
    await seedCrmWebFormsData(db, 'system-upgrade');
  }

  if (db.dialect === 'd1') {
    d1IsolateSchemaReady = true;
  }
  initializedDbs.add(db);
}
