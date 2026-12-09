import crypto from 'node:crypto';
import type { DbClient } from '../db_adapter.ts';
import { writeAuditLog } from '../db.ts';

/**
 * Operational / business tables in child-before-parent topological deletion order.
 */
export const BUSINESS_TABLES_DELETE_ORDER = [
  'workflow_notifications',
  'recurring_invoice_runs',
  'recurring_invoices',
  'bank_statement_lines',
  'bank_statements',
  'sepa_batches',
  'bank_transactions',
  'bank_accounts',
  'journal_entries',
  'fiscal_budgets',
  'currency_period_rates',
  'project_budgets',
  'fixed_assets',
  'donations',
  'loans',
  'shipments',
  'sales_orders',
  'proposals',
  'purchase_orders',
  'supplier_rfqs',
  'invoices',
  'opportunities',
  'contracts',
  'interventions',
  'partnerships',
  'event_guest_submissions',
  'event_guest_forms',
  'crm_web_submissions',
  'crm_web_forms',
  'contacts',
  'tickets',
  'kb_articles',
  'tasks',
  'timesheets',
  'projects',
  'agenda_events',
  'org_events',
  'surveys',
  'manufacturing_orders',
  'boms',
  'workstations',
  'stock_movements',
  'product_lots',
  'product_variants',
  'stock_levels',
  'products',
  'warehouses',
  'members',
  'third_parties',
  'payslips',
  'payroll_runs',
  'benefit_enrollments',
  'benefit_plans',
  'onboarding_tasks',
  'kpi_evaluations',
  'hr_compliance_records',
  'leave_requests',
  'expense_reports',
  'attendance_logs',
  'shift_schedules',
  'candidates',
  'job_postings',
  'employees',
  'edm_documents',
  'bookmarks',
  'email_campaigns',
  'collected_emails',
] as const;

const SYSTEM_CONFIG_TABLES = [
  'system_settings',
  'modules_config',
  'security_policy',
  'roles',
  'accounting_accounts',
  'fiscal_periods',
  'currencies',
  'tax_rates',
  'integrations_config',
] as const;

// Parent-before-child order for backup restore
const RESTORABLE_TABLES_INSERT_ORDER = [
  'system_settings',
  'modules_config',
  'security_policy',
  'accounting_accounts',
  'fiscal_periods',
  'currencies',
  'tax_rates',
  'integrations_config',
  ...[...BUSINESS_TABLES_DELETE_ORDER].reverse(),
] as const;

const RESTORABLE_TABLE_SET = new Set<string>(RESTORABLE_TABLES_INSERT_ORDER);

const VALID_IDENTIFIER_RE = /^[a-z_][a-z0-9_]*$/;

export interface DatabaseSummary {
  dialect: 'sqlite' | 'd1';
  counts: {
    thirdParties: number;
    contacts: number;
    products: number;
    warehouses: number;
    proposals: number;
    salesOrders: number;
    purchaseOrders: number;
    invoices: number;
    employees: number;
    projects: number;
    tickets: number;
    bankAccounts: number;
    journalEntries: number;
    users: number;
    auditLogs: number;
  };
  totalBusinessRecords: number;
}

async function safeCount(db: DbClient, table: string): Promise<number> {
  if (!VALID_IDENTIFIER_RE.test(table)) return 0;
  try {
    const row = (await db.prepare(`SELECT COUNT(*) AS cnt FROM "${table}"`).get()) as
      | { cnt: number }
      | undefined;
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

export async function getDatabaseSummary(db: DbClient): Promise<DatabaseSummary> {
  const [
    thirdParties,
    contacts,
    products,
    warehouses,
    proposals,
    salesOrders,
    purchaseOrders,
    invoices,
    employees,
    projects,
    tickets,
    bankAccounts,
    journalEntries,
    users,
    auditLogs,
  ] = await Promise.all([
    safeCount(db, 'third_parties'),
    safeCount(db, 'contacts'),
    safeCount(db, 'products'),
    safeCount(db, 'warehouses'),
    safeCount(db, 'proposals'),
    safeCount(db, 'sales_orders'),
    safeCount(db, 'purchase_orders'),
    safeCount(db, 'invoices'),
    safeCount(db, 'employees'),
    safeCount(db, 'projects'),
    safeCount(db, 'tickets'),
    safeCount(db, 'bank_accounts'),
    safeCount(db, 'journal_entries'),
    safeCount(db, 'users'),
    safeCount(db, 'audit_logs'),
  ]);

  const totalBusinessRecords =
    thirdParties +
    contacts +
    products +
    warehouses +
    proposals +
    salesOrders +
    purchaseOrders +
    invoices +
    employees +
    projects +
    tickets +
    bankAccounts +
    journalEntries;

  return {
    dialect: db.dialect,
    counts: {
      thirdParties,
      contacts,
      products,
      warehouses,
      proposals,
      salesOrders,
      purchaseOrders,
      invoices,
      employees,
      projects,
      tickets,
      bankAccounts,
      journalEntries,
      users,
      auditLogs,
    },
    totalBusinessRecords,
  };
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  if (typeof val === 'boolean') return val ? '1' : '0';
  const s = String(val).replace(/'/g, "''");
  return `'${s}'`;
}

export async function exportDatabaseBackup(db: DbClient): Promise<{
  jsonPayload: {
    format: 'kscat-erp-backup-v1';
    exportedAt: string;
    dialect: string;
    totalRows: number;
    tableCounts: Record<string, number>;
    checksumSha256: string;
    tables: Record<string, Array<Record<string, unknown>>>;
  };
  sqlDump: string;
}> {
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  const tableCounts: Record<string, number> = {};
  let totalRows = 0;

  const exportOrder = [...SYSTEM_CONFIG_TABLES, ...[...BUSINESS_TABLES_DELETE_ORDER].reverse()];

  for (const table of exportOrder) {
    if (!VALID_IDENTIFIER_RE.test(table)) continue;
    try {
      let rows = (await db.prepare(`SELECT * FROM "${table}"`).all()) as Array<Record<string, unknown>>;
      if (table === 'integrations_config') {
        rows = rows
          .filter((r) => r.config_key !== '_internal_challenge_key')
          .map((r) => {
            if (r.config_key === 'ldap' && typeof r.config_json === 'string') {
              try {
                const parsed = JSON.parse(r.config_json) as Record<string, unknown>;
                if ('bindPassword' in parsed) parsed.bindPassword = '';
                return { ...r, config_json: JSON.stringify(parsed) };
              } catch {
                return r;
              }
            }
            return r;
          });
      }
      tables[table] = rows;
      tableCounts[table] = rows.length;
      totalRows += rows.length;
    } catch {
      tables[table] = [];
      tableCounts[table] = 0;
    }
  }

  // Export sanitized user directory (excluding credentials, secrets, recovery codes, or session tokens)
  try {
    const safeUsers = (await db
      .prepare(
        `SELECT id, username, email, full_name, role_id, is_active, mfa_enabled, phone, job_title, department, timezone, last_login_at, created_at
         FROM users`
      )
      .all()) as Array<Record<string, unknown>>;
    tables.users_directory = safeUsers;
    tableCounts.users_directory = safeUsers.length;
    totalRows += safeUsers.length;
  } catch {
    tables.users_directory = [];
    tableCounts.users_directory = 0;
  }

  // Export audit logs
  try {
    const logs = (await db.prepare(`SELECT * FROM audit_logs ORDER BY id ASC`).all()) as Array<
      Record<string, unknown>
    >;
    tables.audit_logs = logs;
    tableCounts.audit_logs = logs.length;
    totalRows += logs.length;
  } catch {
    tables.audit_logs = [];
    tableCounts.audit_logs = 0;
  }

  const exportedAt = new Date().toISOString();
  const checksumSha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(tables))
    .digest('hex');

  const sqlLines: string[] = [
    `-- KSCAT-ERP Database Backup`,
    `-- Exported: ${exportedAt}`,
    `-- Dialect: ${db.dialect}`,
    `-- Checksum (SHA-256 JSON payload): ${checksumSha256}`,
    ``,
    `BEGIN;`,
  ];

  for (const table of exportOrder) {
    const rows = tables[table] ?? [];
    if (rows.length === 0) continue;
    sqlLines.push(``);
    sqlLines.push(`-- Table: ${table} (${rows.length} rows)`);
    for (const row of rows) {
      const cols = Object.keys(row).filter((c) => VALID_IDENTIFIER_RE.test(c));
      if (cols.length === 0) continue;
      const colSql = cols.map((c) => `"${c}"`).join(', ');
      const valSql = cols.map((c) => sqlLiteral(row[c])).join(', ');
      sqlLines.push(`INSERT INTO "${table}" (${colSql}) VALUES (${valSql});`);
    }
  }

  sqlLines.push('');
  sqlLines.push('COMMIT;');
  sqlLines.push('');

  return {
    jsonPayload: {
      format: 'kscat-erp-backup-v1',
      exportedAt,
      dialect: db.dialect,
      totalRows,
      tableCounts,
      checksumSha256,
      tables,
    },
    sqlDump: sqlLines.join('\n'),
  };
}

export async function purgeWholeDatabase(
  db: DbClient,
  options: {
    actorUserId: number;
    actorEmail: string;
    ipAddress: string;
    includeAuditLogs?: boolean;
    includeUsers?: boolean;
  }
): Promise<{
  purgedTables: number;
  purgedRows: number;
  summary: DatabaseSummary;
}> {
  let purgedTables = 0;
  let purgedRows = 0;

  await db.exec('BEGIN');
  try {
    for (const table of BUSINESS_TABLES_DELETE_ORDER) {
      if (!VALID_IDENTIFIER_RE.test(table)) continue;
      try {
        const res = await db.prepare(`DELETE FROM "${table}"`).run();
        purgedTables += 1;
        purgedRows += Number(res.changes ?? 0);
      } catch {
        // Skip optional/absent tables
      }
    }

    // Reset Chart of Accounts ledger balances to 0.00 so Trial Balance starts clean
    try {
      await db.prepare(`UPDATE accounting_accounts SET balance = 0`).run();
    } catch {
      // ignore
    }

    if (options.includeUsers) {
      try {
        const sessRes = await db
          .prepare(`DELETE FROM sessions WHERE user_id != ?`)
          .run(options.actorUserId);
        purgedRows += Number(sessRes.changes ?? 0);
        const usrRes = await db
          .prepare(`DELETE FROM users WHERE id != ?`)
          .run(options.actorUserId);
        purgedRows += Number(usrRes.changes ?? 0);
      } catch {
        // ignore
      }
    }

    if (options.includeAuditLogs) {
      try {
        const logRes = await db.prepare(`DELETE FROM audit_logs`).run();
        purgedRows += Number(logRes.changes ?? 0);
      } catch {
        // ignore
      }
    }

    if (db.dialect === 'sqlite') {
      for (const table of BUSINESS_TABLES_DELETE_ORDER) {
        try {
          await db.prepare(`DELETE FROM sqlite_sequence WHERE name = ?`).run(table);
        } catch {
          // ignore
        }
      }
    }

    await db.exec('COMMIT');
  } catch (err) {
    await db.exec('ROLLBACK');
    throw err;
  }

  await writeAuditLog(db, {
    userId: options.actorUserId,
    userEmail: options.actorEmail,
    action: 'PURGE_DATABASE',
    module: 'admin',
    entityRef: 'database',
    details: `Purged entire ERP operational database (${purgedRows} rows cleared across ${purgedTables} tables${
      options.includeAuditLogs ? ', including prior audit logs' : ''
    }${options.includeUsers ? ', including non-current user accounts' : ''}).`,
    changes: [
      { field: 'purged_tables', before: purgedTables, after: 0 },
      { field: 'purged_rows', before: purgedRows, after: 0 },
    ],
    ipAddress: options.ipAddress,
    severity: 'critical',
  });

  const summary = await getDatabaseSummary(db);
  return { purgedTables, purgedRows, summary };
}

export async function restoreDatabaseFromBackup(
  db: DbClient,
  backup: Record<string, unknown>,
  options: {
    actorUserId: number;
    actorEmail: string;
    ipAddress: string;
  }
): Promise<{
  restoredTables: number;
  restoredRows: number;
  summary: DatabaseSummary;
}> {
  if (!backup || backup.format !== 'kscat-erp-backup-v1' || typeof backup.tables !== 'object' || !backup.tables) {
    throw new Error('Invalid backup format. Expected a KSCAT-ERP backup JSON snapshot (kscat-erp-backup-v1).');
  }

  const rawTables = backup.tables as Record<string, unknown>;
  let restoredTables = 0;
  let restoredRows = 0;

  // Cache real table columns via PRAGMA table_info so we never construct SQL with unknown column identifiers
  const allowedColsByTable = new Map<string, string[]>();
  for (const table of RESTORABLE_TABLES_INSERT_ORDER) {
    try {
      const cols = (await db.prepare(`PRAGMA table_info("${table}")`).all()) as Array<{ name: string }>;
      allowedColsByTable.set(
        table,
        cols.map((c) => c.name).filter((n) => VALID_IDENTIFIER_RE.test(n))
      );
    } catch {
      allowedColsByTable.set(table, []);
    }
  }

  await db.exec('BEGIN');
  try {
    // First clear existing restorable tables in child-before-parent order
    for (const table of BUSINESS_TABLES_DELETE_ORDER) {
      if (!VALID_IDENTIFIER_RE.test(table)) continue;
      try {
        await db.prepare(`DELETE FROM "${table}"`).run();
      } catch {
        // ignore
      }
    }

    const configClearOrder = ['tax_rates', 'currencies', 'fiscal_periods', 'accounting_accounts'];
    for (const cfgTable of configClearOrder) {
      if (Array.isArray(rawTables[cfgTable])) {
        await db.prepare(`DELETE FROM "${cfgTable}"`).run();
      }
    }

    for (const table of RESTORABLE_TABLES_INSERT_ORDER) {
      if (!RESTORABLE_TABLE_SET.has(table)) continue;
      const rows = rawTables[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;

      const tableCols = allowedColsByTable.get(table) ?? [];
      if (tableCols.length === 0) continue;
      const colSet = new Set(tableCols);

      if (table === 'system_settings' || table === 'security_policy') {
        await db.prepare(`DELETE FROM "${table}"`).run();
      } else if (table === 'modules_config') {
        await db.prepare(`DELETE FROM "${table}"`).run();
      } else if (table === 'integrations_config') {
        await db.prepare(`DELETE FROM integrations_config WHERE config_key != '_internal_challenge_key'`).run();
      }

      let tableHadInserts = false;
      for (const rawRow of rows) {
        if (!rawRow || typeof rawRow !== 'object') continue;
        const record = rawRow as Record<string, unknown>;
        if (table === 'integrations_config' && record.config_key === '_internal_challenge_key') {
          continue;
        }
        const cols = Object.keys(record).filter((k) => colSet.has(k));
        if (cols.length === 0) continue;

        const colList = cols.map((c) => `"${c}"`).join(', ');
        const placeholders = cols.map(() => '?').join(', ');
        const values = cols.map((c) => {
          const v = record[c];
          if (v === undefined) return null;
          if (typeof v === 'object' && v !== null) return JSON.stringify(v);
          return v;
        });

        await db
          .prepare(`INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${placeholders})`)
          .run(...values);
        restoredRows += 1;
        tableHadInserts = true;
      }

      if (tableHadInserts) restoredTables += 1;
    }

    await db.exec('COMMIT');
  } catch (err) {
    await db.exec('ROLLBACK');
    throw err;
  }

  await writeAuditLog(db, {
    userId: options.actorUserId,
    userEmail: options.actorEmail,
    action: 'RESTORE_DATABASE',
    module: 'admin',
    entityRef: 'backup-restore',
    details: `Restored ${restoredRows} database rows across ${restoredTables} tables from backup snapshot (${String(
      backup.exportedAt ?? 'unknown date'
    )}).`,
    ipAddress: options.ipAddress,
    severity: 'warning',
  });

  const summary = await getDatabaseSummary(db);
  return { restoredTables, restoredRows, summary };
}

// =========================================================================
// NORTHWIND TRADERS SAMPLE DATABASE — BUILT-IN & FILE UPLOAD PARSER
// =========================================================================

interface NorthwindParsedDataset {
  categories: Map<number, string>;
  suppliers: Array<{
    id?: number;
    companyName: string;
    contactName?: string;
    contactTitle?: string;
    address?: string;
    city?: string;
    country?: string;
    phone?: string;
    homePage?: string;
  }>;
  customers: Array<{
    id?: string | number;
    companyName: string;
    contactName?: string;
    contactTitle?: string;
    address?: string;
    city?: string;
    country?: string;
    phone?: string;
  }>;
  shippers: Array<{
    id?: number;
    companyName: string;
    phone?: string;
  }>;
  employees: Array<{
    id?: number;
    firstName: string;
    lastName: string;
    title?: string;
    hireDate?: string;
    city?: string;
    country?: string;
    homePhone?: string;
    notes?: string;
  }>;
  products: Array<{
    id?: number;
    productName: string;
    supplierId?: number;
    categoryId?: number;
    categoryName?: string;
    quantityPerUnit?: string;
    unitPrice?: number;
    unitsInStock?: number;
    reorderLevel?: number;
    discontinued?: number | boolean;
  }>;
  orders: Array<{
    id?: number;
    customerId?: string | number;
    employeeId?: number;
    orderDate?: string;
    requiredDate?: string;
    shippedDate?: string;
    shipVia?: number;
    freight?: number;
    shipName?: string;
    shipCity?: string;
    shipCountry?: string;
  }>;
  orderDetails: Array<{
    orderId: number;
    productId: number;
    unitPrice: number;
    quantity: number;
    discount: number;
  }>;
}

function normalizeNorthwindKey(k: string): string {
  return k.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pickField(obj: Record<string, unknown>, candidates: string[]): unknown {
  const normalizedMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    normalizedMap.set(normalizeNorthwindKey(k), v);
  }
  for (const cand of candidates) {
    const val = normalizedMap.get(normalizeNorthwindKey(cand));
    if (val !== undefined && val !== null) return val;
  }
  return undefined;
}

const DEFAULT_NORTHWIND_COLUMNS: Record<string, string[]> = {
  categories: ['CategoryID', 'CategoryName', 'Description', 'Picture'],
  suppliers: [
    'SupplierID',
    'CompanyName',
    'ContactName',
    'ContactTitle',
    'Address',
    'City',
    'Region',
    'PostalCode',
    'Country',
    'Phone',
    'Fax',
    'HomePage',
  ],
  customers: [
    'CustomerID',
    'CompanyName',
    'ContactName',
    'ContactTitle',
    'Address',
    'City',
    'Region',
    'PostalCode',
    'Country',
    'Phone',
    'Fax',
  ],
  shippers: ['ShipperID', 'CompanyName', 'Phone'],
  employees: [
    'EmployeeID',
    'LastName',
    'FirstName',
    'Title',
    'TitleOfCourtesy',
    'BirthDate',
    'HireDate',
    'Address',
    'City',
    'Region',
    'PostalCode',
    'Country',
    'HomePhone',
    'Extension',
    'Photo',
    'Notes',
    'ReportsTo',
    'PhotoPath',
  ],
  products: [
    'ProductID',
    'ProductName',
    'SupplierID',
    'CategoryID',
    'QuantityPerUnit',
    'UnitPrice',
    'UnitsInStock',
    'UnitsOnOrder',
    'ReorderLevel',
    'Discontinued',
  ],
  orders: [
    'OrderID',
    'CustomerID',
    'EmployeeID',
    'OrderDate',
    'RequiredDate',
    'ShippedDate',
    'ShipVia',
    'Freight',
    'ShipName',
    'ShipAddress',
    'ShipCity',
    'ShipRegion',
    'ShipPostalCode',
    'ShipCountry',
  ],
  orderdetails: ['OrderID', 'ProductID', 'UnitPrice', 'Quantity', 'Discount'],
};

export const NORTHWIND_GITHUB_REPO_URL =
  'https://github.com/microsoft/sql-server-samples/tree/master/samples/databases/northwind-pubs';
export const NORTHWIND_GITHUB_RAW_URL =
  'https://raw.githubusercontent.com/microsoft/sql-server-samples/master/samples/databases/northwind-pubs/instnwnd.sql';

function normalizeNorthwindDate(raw: unknown, fallback = ''): string {
  if (raw === null || raw === undefined) return fallback;
  const s = String(raw).trim();
  if (!s || /^null$/i.test(s)) return fallback;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const mdyMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (mdyMatch) {
    return `${mdyMatch[3]}-${mdyMatch[1].padStart(2, '0')}-${mdyMatch[2].padStart(2, '0')}`;
  }

  return fallback;
}

function parseSqlTupleValues(tupleBody: string): unknown[] {
  const values: unknown[] = [];
  let i = 0;
  const len = tupleBody.length;

  while (i < len) {
    while (i < len && /\s/.test(tupleBody[i])) i++;
    if (i >= len) break;

    const ch = tupleBody[i];
    // Handle T-SQL Unicode string literal N'...' or standard '...' / "..."
    if ((ch === 'N' || ch === 'n') && tupleBody[i + 1] === "'") {
      i += 2;
      let buf = '';
      while (i < len) {
        const c = tupleBody[i];
        if (c === "'") {
          if (tupleBody[i + 1] === "'") {
            buf += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        buf += c;
        i++;
      }
      values.push(buf);
    } else if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let buf = '';
      while (i < len) {
        const c = tupleBody[i];
        if (c === '\\' && i + 1 < len) {
          buf += tupleBody[i + 1];
          i += 2;
          continue;
        }
        if (c === quote) {
          if (tupleBody[i + 1] === quote) {
            buf += quote;
            i += 2;
            continue;
          }
          i++;
          break;
        }
        buf += c;
        i++;
      }
      values.push(buf);
    } else if (/^x'/i.test(tupleBody.slice(i))) {
      // SQLite/MySQL hex literal X'...'
      i += 2;
      while (i < len && tupleBody[i] !== "'") i++;
      if (tupleBody[i] === "'") i++;
      values.push('');
    } else if (/^0x[0-9a-f]+/i.test(tupleBody.slice(i))) {
      // T-SQL binary hex literal 0x151C... (category/employee photos)
      i += 2;
      while (i < len && /[0-9a-f]/i.test(tupleBody[i])) i++;
      values.push('');
    } else {
      let token = '';
      while (i < len && tupleBody[i] !== ',') {
        token += tupleBody[i];
        i++;
      }
      const trimmed = token.trim();
      if (/^null$/i.test(trimmed)) {
        values.push(null);
      } else if (/^true$/i.test(trimmed)) {
        values.push(1);
      } else if (/^false$/i.test(trimmed)) {
        values.push(0);
      } else if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
        values.push(Number(trimmed));
      } else {
        values.push(trimmed);
      }
    }

    while (i < len && /\s/.test(tupleBody[i])) i++;
    if (i < len && tupleBody[i] === ',') i++;
  }

  return values;
}

function readBalancedParen(sql: string, openIdx: number): { content: string; endIdx: number } | null {
  if (sql[openIdx] !== '(') return null;
  let i = openIdx + 1;
  const len = sql.length;
  let depth = 1;
  let quote: string | null = null;

  while (i < len && depth > 0) {
    const c = sql[i];
    if (quote) {
      if (c === '\\' && quote === '"' && i + 1 < len) {
        i += 2;
        continue;
      }
      if (c === quote) {
        if (sql[i + 1] === quote) {
          i += 2;
          continue;
        }
        quote = null;
      }
    } else {
      if (c === "'" || c === '"') {
        quote = c;
      } else if (c === '(') {
        depth++;
      } else if (c === ')') {
        depth--;
        if (depth === 0) {
          return { content: sql.slice(openIdx + 1, i), endIdx: i + 1 };
        }
      }
    }
    i++;
  }
  return null;
}

function readSqlIdentifier(sql: string, pos: number): { name: string; nextPos: number } | null {
  let i = pos;
  const len = sql.length;
  while (i < len && /\s/.test(sql[i])) i++;
  if (i >= len) return null;

  const ch = sql[i];
  if (ch === '"' || ch === '`' || ch === '[') {
    const closeCh = ch === '[' ? ']' : ch;
    i++;
    const start = i;
    while (i < len && sql[i] !== closeCh) i++;
    const name = sql.slice(start, i);
    if (i < len && sql[i] === closeCh) i++;
    return { name, nextPos: i };
  }

  const start = i;
  while (i < len && /[A-Za-z0-9_]/.test(sql[i])) i++;
  if (i === start) return null;
  return { name: sql.slice(start, i), nextPos: i };
}

/**
 * Safely extracts INSERT rows from Microsoft Northwind T-SQL (instnwnd.sql)
 * WITHOUT executing any raw SQL against the ERP database.
 */
function parseNorthwindSqlContent(sqlText: string): NorthwindParsedDataset {
  const ds: NorthwindParsedDataset = {
    categories: new Map(),
    suppliers: [],
    customers: [],
    shippers: [],
    employees: [],
    products: [],
    orders: [],
    orderDetails: [],
  };

  const sql = sqlText.replace(/\r\n?/g, '\n');
  const len = sql.length;
  let i = 0;

  while (i < len) {
    const ch = sql[i];

    // Skip single-line comments
    if (ch === '-' && sql[i + 1] === '-') {
      const nl = sql.indexOf('\n', i + 2);
      i = nl === -1 ? len : nl + 1;
      continue;
    }

    // Skip block comments
    if (ch === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }

    // Skip string literals outside INSERT statements
    if (ch === "'" || ch === '"') {
      const q = ch;
      i++;
      while (i < len) {
        if (sql[i] === q) {
          if (sql[i + 1] === q) {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Detect INSERT keyword at word boundary
    if (
      (ch === 'I' || ch === 'i') &&
      (i === 0 || !/[A-Za-z0-9_]/.test(sql[i - 1])) &&
      /^INSERT(?=\s)/i.test(sql.slice(i, i + 7))
    ) {
      let cursor = i + 6;
      const skipWs = () => {
        while (cursor < len && /\s/.test(sql[cursor])) cursor++;
      };

      skipWs();
      if (/^OR\s+IGNORE(?=\s)/i.test(sql.slice(cursor, cursor + 16))) {
        cursor += sql.slice(cursor).match(/^OR\s+IGNORE/i)![0].length;
        skipWs();
      } else if (/^IGNORE(?=\s)/i.test(sql.slice(cursor, cursor + 8))) {
        cursor += 6;
        skipWs();
      }

      if (/^INTO(?=\s)/i.test(sql.slice(cursor, cursor + 5))) {
        cursor += 4;
        skipWs();
      }

      let id1 = readSqlIdentifier(sql, cursor);
      if (!id1) {
        i = cursor;
        continue;
      }
      cursor = id1.nextPos;
      skipWs();

      // Handle schema.table e.g. dbo.Orders
      if (sql[cursor] === '.') {
        cursor++;
        const id2 = readSqlIdentifier(sql, cursor);
        if (!id2) {
          i = cursor;
          continue;
        }
        id1 = id2;
        cursor = id2.nextPos;
        skipWs();
      }

      const normTable = normalizeNorthwindKey(id1.name);
      let explicitCols: string[] | null = null;

      if (sql[cursor] === '(') {
        const colParen = readBalancedParen(sql, cursor);
        if (!colParen) {
          i = cursor + 1;
          continue;
        }
        explicitCols = colParen.content
          .split(',')
          .map((c) => c.replace(/[`"\[\]\s]/g, '').trim())
          .filter(Boolean);
        cursor = colParen.endIdx;
        skipWs();
      }

      if (!/^VALUES(?=\s|\()/i.test(sql.slice(cursor, cursor + 7))) {
        i = cursor;
        continue;
      }
      cursor += 6;
      skipWs();

      const cols = explicitCols ?? DEFAULT_NORTHWIND_COLUMNS[normTable] ?? [];
      while (cursor < len && sql[cursor] === '(') {
        const tupleParen = readBalancedParen(sql, cursor);
        if (!tupleParen) break;
        cursor = tupleParen.endIdx;

        if (cols.length > 0) {
          const vals = parseSqlTupleValues(tupleParen.content);
          const row: Record<string, unknown> = {};
          cols.forEach((col, idx) => {
            row[col] = vals[idx] ?? null;
          });
          pushNorthwindRow(ds, normTable, row);
        }

        skipWs();
        if (sql[cursor] === ',') {
          cursor++;
          skipWs();
        } else {
          break;
        }
      }

      if (sql[cursor] === ';') cursor++;
      i = cursor;
      continue;
    }

    i++;
  }

  return ds;
}

function pushNorthwindRow(
  ds: NorthwindParsedDataset,
  normTable: string,
  row: Record<string, unknown>
): void {
  if (normTable === 'categories') {
    const id = Number(pickField(row, ['CategoryID', 'id']) ?? 0);
    const name = String(pickField(row, ['CategoryName', 'name']) ?? '').trim();
    if (id && name) ds.categories.set(id, name);
    return;
  }

  if (normTable === 'suppliers') {
    const companyName = String(pickField(row, ['CompanyName', 'name']) ?? '').trim();
    if (!companyName) return;
    ds.suppliers.push({
      id: Number(pickField(row, ['SupplierID', 'id']) ?? 0) || undefined,
      companyName,
      contactName: String(pickField(row, ['ContactName']) ?? ''),
      contactTitle: String(pickField(row, ['ContactTitle']) ?? ''),
      address: String(pickField(row, ['Address']) ?? ''),
      city: String(pickField(row, ['City']) ?? ''),
      country: String(pickField(row, ['Country']) ?? ''),
      phone: String(pickField(row, ['Phone']) ?? ''),
      homePage: String(pickField(row, ['HomePage', 'website']) ?? ''),
    });
    return;
  }

  if (normTable === 'customers') {
    const companyName = String(pickField(row, ['CompanyName', 'name']) ?? '').trim();
    if (!companyName) return;
    const rawId = pickField(row, ['CustomerID', 'id']);
    ds.customers.push({
      id: rawId !== undefined ? (String(rawId) as string) : undefined,
      companyName,
      contactName: String(pickField(row, ['ContactName']) ?? ''),
      contactTitle: String(pickField(row, ['ContactTitle']) ?? ''),
      address: String(pickField(row, ['Address']) ?? ''),
      city: String(pickField(row, ['City']) ?? ''),
      country: String(pickField(row, ['Country']) ?? ''),
      phone: String(pickField(row, ['Phone']) ?? ''),
    });
    return;
  }

  if (normTable === 'shippers') {
    const companyName = String(pickField(row, ['CompanyName', 'name']) ?? '').trim();
    if (!companyName) return;
    ds.shippers.push({
      id: Number(pickField(row, ['ShipperID', 'id']) ?? 0) || undefined,
      companyName,
      phone: String(pickField(row, ['Phone']) ?? ''),
    });
    return;
  }

  if (normTable === 'employees') {
    const firstName = String(pickField(row, ['FirstName']) ?? '').trim();
    const lastName = String(pickField(row, ['LastName']) ?? '').trim();
    if (!firstName && !lastName) return;
    ds.employees.push({
      id: Number(pickField(row, ['EmployeeID', 'id']) ?? 0) || undefined,
      firstName: firstName || 'Staff',
      lastName: lastName || 'Member',
      title: String(pickField(row, ['Title']) ?? 'Sales Representative'),
      hireDate: normalizeNorthwindDate(pickField(row, ['HireDate']), '2024-01-15'),
      city: String(pickField(row, ['City']) ?? ''),
      country: String(pickField(row, ['Country']) ?? ''),
      homePhone: String(pickField(row, ['HomePhone', 'Phone']) ?? ''),
      notes: String(pickField(row, ['Notes']) ?? ''),
    });
    return;
  }

  if (normTable === 'products') {
    const productName = String(pickField(row, ['ProductName', 'name']) ?? '').trim();
    if (!productName) return;
    ds.products.push({
      id: Number(pickField(row, ['ProductID', 'id']) ?? 0) || undefined,
      productName,
      supplierId: Number(pickField(row, ['SupplierID']) ?? 0) || undefined,
      categoryId: Number(pickField(row, ['CategoryID']) ?? 0) || undefined,
      categoryName: String(pickField(row, ['CategoryName', 'category']) ?? ''),
      quantityPerUnit: String(pickField(row, ['QuantityPerUnit']) ?? ''),
      unitPrice: Number(pickField(row, ['UnitPrice', 'price']) ?? 15) || 15,
      unitsInStock: Number(pickField(row, ['UnitsInStock', 'stock']) ?? 25),
      reorderLevel: Number(pickField(row, ['ReorderLevel']) ?? 10),
      discontinued: Number(pickField(row, ['Discontinued']) ?? 0),
    });
    return;
  }

  if (normTable === 'orders') {
    const id = Number(pickField(row, ['OrderID', 'id']) ?? 0);
    if (!id) return;
    ds.orders.push({
      id,
      customerId: pickField(row, ['CustomerID']) as string | number | undefined,
      employeeId: Number(pickField(row, ['EmployeeID']) ?? 0) || undefined,
      orderDate: normalizeNorthwindDate(pickField(row, ['OrderDate']), '1996-07-04'),
      requiredDate: normalizeNorthwindDate(pickField(row, ['RequiredDate']), '1996-08-01'),
      shippedDate: normalizeNorthwindDate(pickField(row, ['ShippedDate']), ''),
      shipVia: Number(pickField(row, ['ShipVia']) ?? 1) || 1,
      freight: Number(pickField(row, ['Freight']) ?? 0) || 0,
      shipName: String(pickField(row, ['ShipName']) ?? ''),
      shipCity: String(pickField(row, ['ShipCity']) ?? ''),
      shipCountry: String(pickField(row, ['ShipCountry']) ?? ''),
    });
    return;
  }

  if (normTable === 'orderdetails') {
    const orderId = Number(pickField(row, ['OrderID']) ?? 0);
    const productId = Number(pickField(row, ['ProductID']) ?? 0);
    if (!orderId || !productId) return;
    ds.orderDetails.push({
      orderId,
      productId,
      unitPrice: Number(pickField(row, ['UnitPrice']) ?? 10) || 10,
      quantity: Math.max(1, Number(pickField(row, ['Quantity']) ?? 1)),
      discount: Number(pickField(row, ['Discount']) ?? 0) || 0,
    });
  }
}

async function downloadNorthwindSqlFromGithub(): Promise<string> {
  const targetUrl = new URL(NORTHWIND_GITHUB_RAW_URL);
  if (targetUrl.protocol !== 'https:' || targetUrl.hostname !== 'raw.githubusercontent.com') {
    throw new Error('Blocked non-allowlisted Northwind download URL.');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(targetUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'User-Agent': 'KSCAT-ERP-Northwind-Loader/1.0',
        Accept: 'text/plain, application/sql',
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to download Northwind script from GitHub (HTTP ${res.status}).`);
    }
    const text = await res.text();
    if (!text.trim()) {
      throw new Error('Downloaded Northwind script from GitHub is empty.');
    }
    if (text.length > 8 * 1024 * 1024) {
      throw new Error('Downloaded Northwind script exceeds maximum allowed size (8 MB).');
    }
    return text;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Timed out downloading Northwind sample database from GitHub.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function loadNorthwindSampleDatabase(
  db: DbClient,
  options: {
    replaceExisting?: boolean;
    actorUserId: number;
    actorEmail: string;
    ipAddress: string;
  }
): Promise<{
  sourceUrl: string;
  rawSqlUrl: string;
  imported: {
    customers: number;
    suppliers: number;
    warehouses: number;
    products: number;
    employees: number;
    salesOrders: number;
    invoices: number;
    purchaseOrders: number;
  };
  summary: DatabaseSummary;
}> {
  const sqlText = await downloadNorthwindSqlFromGithub();
  const ds = parseNorthwindSqlContent(sqlText);
  const totalExtracted =
    ds.customers.length + ds.suppliers.length + ds.products.length + ds.employees.length + ds.orders.length;
  if (totalExtracted === 0) {
    throw new Error('No Northwind records were parsed from the downloaded GitHub script.');
  }

  const replaceExisting = options.replaceExisting !== false;

  const stats = {
    customers: 0,
    suppliers: 0,
    warehouses: 0,
    products: 0,
    employees: 0,
    salesOrders: 0,
    invoices: 0,
    purchaseOrders: 0,
  };

  await db.exec('BEGIN');
  try {
    if (replaceExisting) {
      for (const table of BUSINESS_TABLES_DELETE_ORDER) {
        if (!VALID_IDENTIFIER_RE.test(table)) continue;
        try {
          await db.prepare(`DELETE FROM "${table}"`).run();
        } catch {
          // ignore
        }
      }
      await db.prepare(`UPDATE accounting_accounts SET balance = 0`).run();
    }

    const suffix = replaceExisting ? '' : `-${Date.now().toString(36).slice(-4).toUpperCase()}`;

    // 1. Warehouses (Shippers)
    const shipperList =
      ds.shippers.length > 0
        ? ds.shippers
        : [
            { id: 1, companyName: 'Northwind Central Depot', phone: '(503) 555-9831' },
            { id: 2, companyName: 'Northwind Regional Hub', phone: '(503) 555-3199' },
          ];
    const warehouseIdMap = new Map<number, number>();
    const insertWh = db.prepare(
      `INSERT OR IGNORE INTO warehouses (ref, name, location, status) VALUES (?, ?, ?, 'active')`
    );
    let defaultWarehouseId = 0;

    for (let idx = 0; idx < shipperList.length; idx++) {
      const sh = shipperList[idx];
      const ref = `NW-WH-${sh.id ?? idx + 1}${suffix}`;
      const res = await insertWh.run(ref, sh.companyName, sh.phone || 'Northwind Logistics Network');
      let whId = Number(res.lastInsertRowid || 0);
      if (!whId) {
        const existing = (await db.prepare('SELECT id FROM warehouses WHERE ref = ?').get(ref)) as
          | { id: number }
          | undefined;
        whId = existing?.id ?? 0;
      }
      if (whId) {
        warehouseIdMap.set(sh.id ?? idx + 1, whId);
        if (!defaultWarehouseId) defaultWarehouseId = whId;
        stats.warehouses += 1;
      }
    }

    // 2. Customers -> third_parties + contacts
    const customerIdMap = new Map<string, number>();
    const insertParty = db.prepare(
      `INSERT OR IGNORE INTO third_parties
       (ref, name, party_type, email, phone, website, address, city, country, tax_id, payment_terms, credit_limit, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
    );
    const insertContact = db.prepare(
      `INSERT INTO contacts (third_party_id, first_name, last_name, job_title, email, phone, is_primary)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    );

    let firstCustomerId = 0;
    for (let idx = 0; idx < ds.customers.length; idx++) {
      const c = ds.customers[idx];
      const code = String(c.id ?? idx + 1)
        .replace(/[^A-Za-z0-9_-]/g, '')
        .toUpperCase();
      const ref = `NW-CU-${code}${suffix}`;
      const slug = code.toLowerCase() || `cust${idx + 1}`;
      const email = `orders@${slug}.northwind.example`;
      const res = await insertParty.run(
        ref,
        c.companyName,
        'customer',
        email,
        c.phone || '',
        '',
        c.address || '',
        c.city || '',
        c.country || '',
        `NW-TAX-${code}`,
        'Net 30',
        50000,
        'Imported from Northwind Traders Customers'
      );
      const partyId = Number(res.lastInsertRowid || 0);
      if (partyId) {
        customerIdMap.set(String(c.id ?? idx + 1), partyId);
        if (!firstCustomerId) firstCustomerId = partyId;
        stats.customers += 1;
        if (c.contactName) {
          const parts = c.contactName.trim().split(/\s+/);
          const first = parts[0] || c.companyName;
          const last = parts.slice(1).join(' ') || '-';
          await insertContact.run(
            partyId,
            first,
            last,
            c.contactTitle || 'Buyer',
            email,
            c.phone || ''
          );
        }
      }
    }

    // 3. Suppliers -> third_parties + contacts
    const supplierIdMap = new Map<number, number>();
    let firstSupplierId = 0;
    for (let idx = 0; idx < ds.suppliers.length; idx++) {
      const s = ds.suppliers[idx];
      const supNum = s.id ?? idx + 1;
      const ref = `NW-SU-${supNum}${suffix}`;
      const email = `supply${supNum}@northwind-vendor.example`;
      const res = await insertParty.run(
        ref,
        s.companyName,
        'supplier',
        email,
        s.phone || '',
        s.homePage || '',
        s.address || '',
        s.city || '',
        s.country || '',
        `NW-SUP-${supNum}`,
        'Net 30',
        75000,
        'Imported from Northwind Traders Suppliers'
      );
      const partyId = Number(res.lastInsertRowid || 0);
      if (partyId) {
        supplierIdMap.set(supNum, partyId);
        if (!firstSupplierId) firstSupplierId = partyId;
        stats.suppliers += 1;
        if (s.contactName) {
          const parts = s.contactName.trim().split(/\s+/);
          await insertContact.run(
            partyId,
            parts[0] || s.companyName,
            parts.slice(1).join(' ') || '-',
            s.contactTitle || 'Vendor Representative',
            email,
            s.phone || ''
          );
        }
      }
    }

    // 4. Products + Stock Levels + Opening Movements
    const productMap = new Map<number, { erpId: number; ref: string; name: string; price: number }>();
    const insertProduct = db.prepare(
      `INSERT OR IGNORE INTO products
       (ref, name, product_type, category, description, cost_price, sell_price, tax_rate, min_stock, barcode, on_sale, on_purchase)
       VALUES (?, ?, 'product', ?, ?, ?, ?, 12, ?, ?, 1, 1)`
    );
    const insertStockLevel = db.prepare(
      `INSERT OR REPLACE INTO stock_levels (product_id, warehouse_id, quantity) VALUES (?, ?, ?)`
    );
    const insertStockMove = db.prepare(
      `INSERT INTO stock_movements (product_id, warehouse_id, movement_type, quantity_delta, reason, doc_ref, created_by)
       VALUES (?, ?, 'in', ?, 'Northwind initial stock balance', ?, ?)`
    );

    const whIds = Array.from(warehouseIdMap.values());
    for (let idx = 0; idx < ds.products.length; idx++) {
      const p = ds.products[idx];
      const nwId = p.id ?? idx + 1;
      const ref = `NW-PRD-${String(nwId).padStart(3, '0')}${suffix}`;
      const sellPrice = Number((p.unitPrice ?? 15).toFixed(2));
      const costPrice = Number((sellPrice * 0.58).toFixed(2));
      const category =
        (p.categoryId && ds.categories.get(p.categoryId)) ||
        p.categoryName ||
        'Northwind Goods';
      const stockQty = Math.max(0, Math.round(p.unitsInStock ?? 25));
      const minStock = Math.max(5, Math.round(p.reorderLevel ?? 10));
      const barcode = `880${String(nwId).padStart(9, '0')}`;

      const res = await insertProduct.run(
        ref,
        p.productName,
        category,
        p.quantityPerUnit ? `Packaging: ${p.quantityPerUnit}` : `Northwind ${category}`,
        costPrice,
        sellPrice,
        minStock,
        barcode
      );
      const erpProductId = Number(res.lastInsertRowid || 0);
      if (erpProductId) {
        productMap.set(nwId, { erpId: erpProductId, ref, name: p.productName, price: sellPrice });
        stats.products += 1;

        if (defaultWarehouseId) {
          const primaryQty = whIds.length > 1 ? Math.ceil(stockQty * 0.7) : stockQty;
          await insertStockLevel.run(erpProductId, defaultWarehouseId, primaryQty);
          if (whIds.length > 1 && stockQty - primaryQty > 0) {
            await insertStockLevel.run(erpProductId, whIds[1], stockQty - primaryQty);
          }
          if (stockQty > 0) {
            await insertStockMove.run(erpProductId, defaultWarehouseId, stockQty, ref, options.actorEmail);
          }
        }
      }
    }

    // 5. Employees -> employees
    const insertEmp = db.prepare(
      `INSERT OR IGNORE INTO employees
       (ref, full_name, email, phone, department, job_title, employment_type, hire_date, annual_salary, leave_balance_days, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Full-Time', ?, ?, 20, 'active')`
    );
    for (let idx = 0; idx < ds.employees.length; idx++) {
      const emp = ds.employees[idx];
      const empId = emp.id ?? idx + 1;
      const fullName = `${emp.firstName} ${emp.lastName}`.trim();
      const ref = `NW-EMP-${String(empId).padStart(3, '0')}${suffix}`;
      const email = `${emp.firstName.toLowerCase()}.${emp.lastName.toLowerCase()}@northwind-traders.example`.replace(
        /\s+/g,
        ''
      );
      const dept = /manager|vice president/i.test(emp.title || '') ? 'Commercial Leadership' : 'Sales & Distribution';
      const salary = /vice president/i.test(emp.title || '')
        ? 118000
        : /manager/i.test(emp.title || '')
          ? 92000
          : 64000;
      const res = await insertEmp.run(
        ref,
        fullName,
        email,
        emp.homePhone || '',
        dept,
        emp.title || 'Sales Representative',
        emp.hireDate || '2023-05-01',
        salary
      );
      if (res.lastInsertRowid) stats.employees += 1;
    }

    // 6. Northwind Orders + Order Details -> sales_orders, shipments, invoices
    const detailsByOrder = new Map<number, typeof ds.orderDetails>();
    for (const d of ds.orderDetails) {
      const list = detailsByOrder.get(d.orderId) ?? [];
      list.push(d);
      detailsByOrder.set(d.orderId, list);
    }

    const insertSo = db.prepare(
      `INSERT OR IGNORE INTO sales_orders
       (ref, third_party_id, proposal_ref, order_date, delivery_date, warehouse_id, incoterm, status, lines_json, subtotal_ht, tax_total, total_ttc, notes, created_by)
       VALUES (?, ?, '', ?, ?, ?, 'FOB', ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertShipment = db.prepare(
      `INSERT OR IGNORE INTO shipments
       (ref, sales_order_id, warehouse_id, carrier, tracking_number, ship_date, weight_kg, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertInvoice = db.prepare(
      `INSERT OR IGNORE INTO invoices
       (ref, invoice_type, invoice_kind, third_party_id, currency, exchange_rate, source_ref, issue_date, due_date, status, lines_json, subtotal_ht, tax_total, total_ttc, amount_paid, notes, created_by)
       VALUES (?, 'customer', 'standard', ?, 'USD', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    let totalBilledRevenue = 0;
    let totalCollected = 0;
    let totalReceivables = 0;

    for (let idx = 0; idx < ds.orders.length; idx++) {
      const ord = ds.orders[idx];
      const ordId = ord.id ?? 10248 + idx;
      const partyId =
        (ord.customerId !== undefined ? customerIdMap.get(String(ord.customerId)) : undefined) ??
        firstCustomerId;
      if (!partyId) continue;

      const whId = (ord.shipVia ? warehouseIdMap.get(ord.shipVia) : undefined) ?? defaultWarehouseId;
      if (!whId) continue;

      const rawDetails = detailsByOrder.get(ordId) ?? [];
      const fallbackProd = Array.from(productMap.values())[0];
      const lines =
        rawDetails.length > 0
          ? rawDetails.map((d) => {
              const pInfo = productMap.get(d.productId) ?? fallbackProd;
              return {
                productId: pInfo?.erpId ?? null,
                ref: pInfo?.ref ?? `NW-PRD-${d.productId}`,
                label: pInfo?.name ?? `Northwind Item #${d.productId}`,
                qty: d.quantity,
                unitPrice: d.unitPrice,
                discountPct: Math.round((d.discount || 0) * 100),
                taxRate: 12,
              };
            })
          : fallbackProd
            ? [
                {
                  productId: fallbackProd.erpId,
                  ref: fallbackProd.ref,
                  label: fallbackProd.name,
                  qty: 10,
                  unitPrice: fallbackProd.price,
                  discountPct: 0,
                  taxRate: 12,
                },
              ]
            : [];

      const subtotal = Number(
        lines
          .reduce((acc, l) => acc + l.qty * l.unitPrice * (1 - l.discountPct / 100), 0)
          .toFixed(2)
      );
      const taxTotal = Number((subtotal * 0.12).toFixed(2));
      const totalTtc = Number((subtotal + taxTotal).toFixed(2));

      const isShipped = Boolean(ord.shippedDate);
      const isPaid = isShipped && idx % 3 !== 2;
      const isPartial = isShipped && idx % 3 === 2;
      const soStatus = isShipped ? 'billed' : idx % 2 === 0 ? 'validated' : 'shipped';
      const soRef = `NW-SO-${ordId}${suffix}`;

      const soRes = await insertSo.run(
        soRef,
        partyId,
        ord.orderDate || '2026-11-01',
        ord.requiredDate || '2026-11-15',
        whId,
        soStatus,
        JSON.stringify(lines),
        subtotal,
        taxTotal,
        totalTtc,
        `Northwind Order #${ordId}${ord.shipCity ? ` · Ship to ${ord.shipCity}, ${ord.shipCountry}` : ''}`,
        options.actorEmail
      );

      const erpSoId = Number(soRes.lastInsertRowid || 0);
      if (erpSoId) {
        stats.salesOrders += 1;

        if (isShipped) {
          const carrierName =
            shipperList.find((s) => s.id === ord.shipVia)?.companyName ?? 'Speedy Express Hub';
          await insertShipment.run(
            `NW-SHP-${ordId}${suffix}`,
            erpSoId,
            whId,
            carrierName,
            `NWTRK-${ordId}`,
            ord.shippedDate || ord.orderDate || '2026-11-05',
            Number(Math.max(5, ord.freight || 24).toFixed(1)),
            'delivered',
            `Dispatched to ${ord.shipName || 'Customer'}`
          );

          const invRef = `NW-IN-${ordId}${suffix}`;
          const amountPaid = isPaid ? totalTtc : isPartial ? Number((totalTtc * 0.5).toFixed(2)) : 0;
          const invStatus = isPaid ? 'paid' : isPartial ? 'partial' : 'validated';
          const invRes = await insertInvoice.run(
            invRef,
            partyId,
            soRef,
            ord.shippedDate || ord.orderDate || '2026-11-05',
            ord.requiredDate || '2026-12-05',
            invStatus,
            JSON.stringify(lines),
            subtotal,
            taxTotal,
            totalTtc,
            amountPaid,
            `Northwind Sales Invoice for Order #${ordId}`,
            options.actorEmail
          );
          if (invRes.lastInsertRowid) {
            stats.invoices += 1;
            totalBilledRevenue += subtotal;
            totalCollected += amountPaid;
            totalReceivables += Number((totalTtc - amountPaid).toFixed(2));
          }
        }
      }
    }

    // 7. Seed a Northwind Supplier Purchase Order, Treasury Bank Accounts & Ops Records when replacing
    const firstProd = Array.from(productMap.values())[0];
    if (firstSupplierId && defaultWarehouseId && firstProd) {
      const poSubtotal = Number((firstProd.price * 0.58 * 50).toFixed(2));
      const poTax = Number((poSubtotal * 0.12).toFixed(2));
      const poTotal = Number((poSubtotal + poTax).toFixed(2));
      const poRes = await db
        .prepare(
          `INSERT OR IGNORE INTO purchase_orders
           (ref, third_party_id, order_date, expected_date, warehouse_id, incoterm, status, lines_json, subtotal_ht, tax_total, total_ttc, notes, created_by)
           VALUES (?, ?, '2026-11-10', '2026-11-24', ?, 'CIF', 'received', ?, ?, ?, ?, 'Northwind supplier replenishment stock order', ?)`
        )
        .run(
          `NW-PO-5001${suffix}`,
          firstSupplierId,
          defaultWarehouseId,
          JSON.stringify([
            {
              productId: firstProd.erpId,
              ref: firstProd.ref,
              label: firstProd.name,
              qty: 50,
              unitPrice: Number((firstProd.price * 0.58).toFixed(2)),
              discountPct: 0,
              taxRate: 12,
            },
          ]),
          poSubtotal,
          poTax,
          poTotal,
          options.actorEmail
        );
      if (poRes.lastInsertRowid) stats.purchaseOrders += 1;
    }

    if (replaceExisting) {
      const nwBank1 = Number(
        (
          await db
            .prepare(
              `INSERT INTO bank_accounts (ref, name, bank_name, account_number, currency, balance, account_type, status)
               VALUES ('NW-BNK-OPS', 'Northwind Operating Account', 'First Pacific Commercial', '•••• 7710', 'USD', ?, 'checking', 'active')`
            )
            .run(Number((125000 + totalCollected).toFixed(2)))
        ).lastInsertRowid
      );

      await db
        .prepare(
          `INSERT INTO bank_accounts (ref, name, bank_name, account_number, currency, balance, account_type, status)
           VALUES ('NW-BNK-RES', 'Northwind Reserve Treasury', 'Seattle Trust Bank', '•••• 4402', 'USD', 180000, 'savings', 'active')`
        )
        .run();

      if (nwBank1 && totalCollected > 0) {
        await db
          .prepare(
            `INSERT INTO bank_transactions (bank_account_id, tx_date, label, category, amount, direction, invoice_ref, created_by)
             VALUES (?, '2026-11-16', 'Northwind Customer Settlements Batch', 'Customer Payment', ?, 'credit', 'NW-IN-10248', ?)`
          )
          .run(nwBank1, Number(totalCollected.toFixed(2)), options.actorEmail);
      }

      if (firstCustomerId) {
        await db
          .prepare(
            `INSERT INTO opportunities (ref, third_party_id, title, stage, probability, amount, close_date, owner_name, notes)
             VALUES ('NW-OPP-001', ?, 'Annual Beverage & Dairy Supply Contract', 'negotiation', 75, 28500, '2026-12-22', 'Nancy Davolio', 'Multi-quarter Northwind regional supply expansion')`
          )
          .run(firstCustomerId);

        const pjId = Number(
          (
            await db
              .prepare(
                `INSERT INTO projects (ref, title, third_party_id, start_date, due_date, budget_amount, status, progress, description, created_by)
                 VALUES ('NW-PJ-001', 'Northwind Cold-Chain Distribution Onboarding', ?, '2026-11-01', '2026-12-28', 14500, 'active', 55, 'EDI catalog integration & automated shipper dispatch.', ?)`
              )
              .run(firstCustomerId, options.actorEmail)
          ).lastInsertRowid
        );
        if (pjId) {
          await db
            .prepare(
              `INSERT INTO tasks (project_id, ref, title, assignee_name, priority, status, estimated_hours, logged_hours, progress, due_date)
               VALUES
               (?, 'NW-TSK-01', 'Sync Northwind SKU barcodes & reorder thresholds', 'Laura Callahan', 'high', 'done', 8, 7.5, 100, '2026-11-18'),
               (?, 'NW-TSK-02', 'Verify Speedy Express & United Package shipping lanes', 'Andrew Fuller', 'medium', 'in_progress', 12, 6, 50, '2026-12-12')`
            )
            .run(pjId, pjId);
        }

        await db
          .prepare(
            `INSERT INTO tickets (ref, third_party_id, subject, category, severity, status, assignee_name, message, created_by)
             VALUES ('NW-TCK-001', ?, 'Cold-storage carrier routing confirmation for Order #10256', 'Logistics & Shipping', 'normal', 'open', 'Laura Callahan', 'Customer requested pallet-level temperature log prior to dispatch.', ?)`
          )
          .run(firstCustomerId, options.actorEmail);
      }

      // Update GL account balances to match loaded Northwind snapshot
      await db.prepare(`UPDATE accounting_accounts SET balance = ? WHERE code = '1010'`).run(Number((305000 + totalCollected).toFixed(2)));
      await db.prepare(`UPDATE accounting_accounts SET balance = ? WHERE code = '1200'`).run(Number(totalReceivables.toFixed(2)));
      await db.prepare(`UPDATE accounting_accounts SET balance = ? WHERE code = '4000'`).run(Number(totalBilledRevenue.toFixed(2)));
      await db.prepare(`UPDATE accounting_accounts SET balance = ? WHERE code = '3000'`).run(305000);
    }

    await db.exec('COMMIT');
  } catch (err) {
    await db.exec('ROLLBACK');
    throw err;
  }

  await writeAuditLog(db, {
    userId: options.actorUserId,
    userEmail: options.actorEmail,
    action: 'LOAD_NORTHWIND_SAMPLE',
    module: 'admin',
    entityRef: 'northwind-github',
    details: `Downloaded & imported Northwind Traders sample database from GitHub (${NORTHWIND_GITHUB_RAW_URL}): ${stats.customers} customers, ${stats.suppliers} suppliers, ${stats.products} products, ${stats.employees} employees, ${stats.salesOrders} sales orders, ${stats.invoices} invoices (replaceExisting=${String(
      replaceExisting
    )}).`,
    ipAddress: options.ipAddress,
    severity: replaceExisting ? 'warning' : 'info',
  });

  const summary = await getDatabaseSummary(db);
  return {
    sourceUrl: NORTHWIND_GITHUB_REPO_URL,
    rawSqlUrl: NORTHWIND_GITHUB_RAW_URL,
    imported: stats,
    summary,
  };
}
