import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Boxes,
  Check,
  Database,
  Download,
  FileCode2,
  FileJson,
  HardDriveDownload,
  Lock,
  Monitor,
  Moon,
  PackageCheck,
  Palette,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Shield,
  Sliders,
  Sun,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest, can, getAuthToken, resolveApiUrl } from '../lib/api';
import { formatDateTime } from '../lib/format';
import {
  ERP_SURFACE_PALETTES,
  ERP_THEME_PRESETS,
  applyErpThemeToDocument,
  normalizeHex,
  resolveThemeAccentScale,
  type ThemeModeKey,
  type ThemePresetKey,
  type ThemeSurfaceKey,
} from '../lib/theme';
import type {
  OptionalModuleConfig,
  PermissionAction,
  PermissionCatalogItem,
  PermissionMap,
  PermissionModule,
  RoleDefinition,
  SearchFocusHint,
  SecurityPolicy,
  SystemSettings,
  UserProfile,
} from '../types/erp';
import { ConfirmDeleteModal, Modal } from './Modal';
import { FeatureGuide, ModuleHeader } from './FeatureGuide';
import { StatusText } from './StatusText';
import { SystemAuditLogView } from './SystemAuditLogView';

const ADMIN_TAB_GUIDES: Record<
  'users' | 'system' | 'database' | 'roles' | 'policy' | 'modules' | 'integrations' | 'audit',
  { title: string; description: string }
> = {
  users: {
    title: 'Users & Role Assignments',
    description: 'Create user accounts, assign RBAC roles, lock or unlock compromised accounts, and check MFA enrollment status.',
  },
  system: {
    title: 'System & Company Settings',
    description: 'Configure organization identity, ERP color theme & appearance, default currency, and workspace-wide preferences.',
  },
  database: {
    title: 'Database Backup, Purge & Northwind Sample Data',
    description: 'Download full database backups (JSON or SQL), restore from a JSON snapshot, download the official Northwind Traders sample database from GitHub, or safely purge business records.',
  },
  roles: {
    title: 'RBAC Permissions Matrix',
    description: 'Create custom roles and toggle granular read, write, validate, and delete permissions per ERP module.',
  },
  policy: {
    title: 'Authentication & Security Policy',
    description: 'Enforce password length/complexity, account lockout thresholds, session timeouts, and mandatory MFA rules.',
  },
  modules: {
    title: 'Optional ERP Modules',
    description: 'Enable or disable optional workspace capabilities cleanly without affecting underlying database records.',
  },
  integrations: {
    title: 'Payment Gateways, Telephony & Social Connectors',
    description: 'Configure online payment gateways, click-to-dial URI schemes, inbound email collection, and social links.',
  },
  audit: {
    title: 'System Audit Logs',
    description: 'Inspect a searchable, immutable trail of administrative changes, logins, security updates, and critical system actions.',
  },
};

interface AdminSecurityViewProps {
  currentUser: UserProfile;
  permissions: PermissionMap;
  focusHint?: SearchFocusHint | null;
  onUserUpdated: () => Promise<void>;
  onModulesChanged: () => Promise<void>;
  onSettingsChanged: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function AdminSecurityView({
  currentUser,
  permissions,
  focusHint,
  onUserUpdated,
  onModulesChanged,
  onSettingsChanged,
  onNotify,
}: AdminSecurityViewProps) {
  const canAdminRead = can(permissions, 'admin', 'read');
  const canAdminWrite = can(permissions, 'admin', 'write');
  const canManageRoles = can(permissions, 'admin', 'manage_roles');
  const canUnlock = can(permissions, 'admin', 'unlock_users');
  const canAuditRead = can(permissions, 'audit', 'read');

  const [tab, setTab] = useState<
    'users' | 'system' | 'database' | 'roles' | 'policy' | 'modules' | 'integrations' | 'audit'
  >(canAdminRead ? 'users' : 'audit');

  // Database maintenance state
  interface DbSummaryState {
    dialect: 'sqlite' | 'd1';
    totalBusinessRecords: number;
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
  }
  const [dbSummary, setDbSummary] = useState<DbSummaryState | null>(null);
  const [dbLoadingSummary, setDbLoadingSummary] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<'json' | 'sql' | null>(null);
  const [restorePreview, setRestorePreview] = useState<{
    fileName: string;
    exportedAt: string;
    totalRows: number;
    checksumSha256: string;
    payload: Record<string, unknown>;
  } | null>(null);
  const [restoringDb, setRestoringDb] = useState(false);
  const [northwindReplace, setNorthwindReplace] = useState(true);
  const [northwindLoading, setNorthwindLoading] = useState(false);
  const [purgeModalOpen, setPurgeModalOpen] = useState(false);
  const [purgeConfirmInput, setPurgeConfirmInput] = useState('');
  const [purgeIncludeAudit, setPurgeIncludeAudit] = useState(false);
  const [purgeIncludeUsers, setPurgeIncludeUsers] = useState(false);
  const [purgingDb, setPurgingDb] = useState(false);

  // Admin state
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [catalog, setCatalog] = useState<PermissionCatalogItem[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [policy, setPolicy] = useState<SecurityPolicy | null>(null);
  const [sysSettings, setSysSettings] = useState<SystemSettings | null>(null);
  const savedThemeRef = useRef<Partial<SystemSettings> | null>(null);
  const [customHexDraft, setCustomHexDraft] = useState('#c2410c');
  const [modules, setModules] = useState<OptionalModuleConfig[]>([]);
  const [ldapCfg, setLdapCfg] = useState({
    enabled: false,
    host: 'ldap.internal.corp',
    port: 636,
    baseDn: 'dc=kscat,dc=corp',
    bindDn: 'cn=readonly,dc=kscat,dc=corp',
    bindPassword: '',
    hasBindSecret: false,
  });
  const [dialCfg, setDialCfg] = useState({ enabled: true, scheme: 'tel:', prefix: '' });
  const [payCfg, setPayCfg] = useState({
    stripeEnabled: true,
    stripeMode: 'sandbox',
    paypalEnabled: true,
    payboxEnabled: false,
  });
  const [socialCfg, setSocialCfg] = useState({
    linkedin: 'https://www.linkedin.com',
    x: 'https://x.com',
    github: 'https://github.com/Dolibarr/dolibarr',
  });
  const [collectorCfg, setCollectorCfg] = useState({
    enabled: true,
    imapHost: 'imap.kscat-erp.example',
    mailbox: 'INBOX/Support',
    autoCreateTicket: false,
  });

  // Delete Confirmation
  const [deleteTarget, setDeleteTarget] = useState<{
    url: string;
    label: string;
    warning?: string;
    afterDelete?: () => void;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Create / Edit User Modal
  const [userModal, setUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [uFullName, setUFullName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uRoleId, setURoleId] = useState('');
  const [uIsActive, setUIsActive] = useState(true);

  // Create / Edit Role Modal
  const [roleModal, setRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDefinition | null>(null);
  const [rName, setRName] = useState('');
  const [rDesc, setRDesc] = useState('');
  const [rMfa, setRMfa] = useState(false);

  async function loadAll() {
    try {
      if (canAdminRead) {
        const [uRes, rRes, cRes, pRes, sRes, modRes, intRes] = await Promise.all([
          apiRequest<{ users: UserProfile[] }>('/api/admin/users'),
          apiRequest<{ roles: RoleDefinition[] }>('/api/admin/roles'),
          apiRequest<{ catalog: PermissionCatalogItem[] }>('/api/admin/permission-catalog'),
          apiRequest<{ policy: SecurityPolicy }>('/api/admin/policy'),
          apiRequest<{ settings: SystemSettings }>('/api/admin/settings'),
          apiRequest<{ modules: OptionalModuleConfig[] }>('/api/modules'),
          apiRequest<{ integrations: Record<string, Record<string, unknown>> }>('/api/integrations'),
        ]);
        setUsers(uRes.users);
        setRoles(rRes.roles);
        setCatalog(cRes.catalog);
        setPolicy(pRes.policy);
        setSysSettings(sRes.settings);
        savedThemeRef.current = {
          theme_preset: sRes.settings.theme_preset ?? 'terracotta',
          theme_accent: sRes.settings.theme_accent ?? '#c2410c',
          theme_surface: sRes.settings.theme_surface ?? 'zinc',
          theme_mode: sRes.settings.theme_mode ?? 'light',
        };
        setCustomHexDraft(normalizeHex(sRes.settings.theme_accent, '#c2410c'));
        setModules(modRes.modules);
        if (intRes.integrations.ldap) {
          setLdapCfg((prev) => ({
            ...prev,
            ...(intRes.integrations.ldap as Partial<typeof prev>),
            bindPassword: '',
          }));
        }
        if (intRes.integrations.click_to_dial) {
          setDialCfg((prev) => ({ ...prev, ...(intRes.integrations.click_to_dial as Partial<typeof prev>) }));
        }
        if (intRes.integrations.payment_gateways) {
          setPayCfg((prev) => ({ ...prev, ...(intRes.integrations.payment_gateways as Partial<typeof prev>) }));
        }
        if (intRes.integrations.social) {
          setSocialCfg((prev) => ({ ...prev, ...(intRes.integrations.social as Partial<typeof prev>) }));
        }
        if (intRes.integrations.email_collector) {
          setCollectorCfg((prev) => ({
            ...prev,
            ...(intRes.integrations.email_collector as Partial<typeof prev>),
          }));
        }
        if (rRes.roles[0] && !selectedRoleId) setSelectedRoleId(rRes.roles[0].id);
        if (rRes.roles[1] && !uRoleId) setURoleId(String(rRes.roles[1].id));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load settings data.', 'error');
    }
  }

  async function loadDbSummary() {
    if (!canAdminRead) return;
    setDbLoadingSummary(true);
    try {
      const res = await apiRequest<{ summary: DbSummaryState }>('/api/admin/database/summary');
      setDbSummary(res.summary);
    } catch {
      // Keep UI functional even if summary fails temporarily
    } finally {
      setDbLoadingSummary(false);
    }
  }

  useEffect(() => {
    loadAll();
    loadDbSummary();
    return () => {
      if (savedThemeRef.current) {
        applyErpThemeToDocument(savedThemeRef.current, { applyColorMode: true });
      }
    };
  }, []);

  useEffect(() => {
    if (!focusHint?.subTab) return;
    const validTabs = ['users', 'system', 'database', 'roles', 'policy', 'modules', 'integrations', 'audit'] as const;
    if ((validTabs as readonly string[]).includes(focusHint.subTab)) {
      if (focusHint.subTab === 'audit' && canAuditRead) {
        setTab('audit');
      } else if (focusHint.subTab !== 'audit' && canAdminRead) {
        setTab(focusHint.subTab as (typeof validTabs)[number]);
      }
    }
  }, [focusHint, canAdminRead, canAuditRead]);

  function promptDelete(url: string, label: string, warning?: string, afterDelete?: () => void) {
    setDeleteError('');
    setDeleteTarget({ url, label, warning, afterDelete });
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await apiRequest(deleteTarget.url, { method: 'DELETE' });
      const label = deleteTarget.label;
      const afterDelete = deleteTarget.afterDelete;
      setDeleteTarget(null);
      if (afterDelete) afterDelete();
      onNotify(`Deleted ${label}.`);
      await loadAll();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete record.');
    } finally {
      setDeleting(false);
    }
  }

  function openCreateUser() {
    setEditingUser(null);
    setUFullName('');
    setUUsername('');
    setUEmail('');
    setUPassword('');
    setURoleId(roles[1] ? String(roles[1].id) : roles[0] ? String(roles[0].id) : '');
    setUIsActive(true);
    setUserModal(true);
  }

  function openEditUser(u: UserProfile) {
    setEditingUser(u);
    setUFullName(u.fullName);
    setUUsername(u.username);
    setUEmail(u.email);
    setUPassword('');
    setURoleId(String(u.roleId));
    setUIsActive(u.isActive);
    setUserModal(true);
  }

  async function handleSaveUser(e: FormEvent) {
    e.preventDefault();
    try {
      if (editingUser) {
        const isSelf = editingUser.id === currentUser.id;
        await apiRequest(`/api/admin/users/${editingUser.id}`, {
          method: 'PUT',
          body: {
            fullName: uFullName,
            username: uUsername,
            email: uEmail,
            ...(isSelf ? {} : { roleId: Number(uRoleId), isActive: uIsActive }),
            ...(uPassword ? { newPassword: uPassword } : {}),
          },
        });
        onNotify(`User ${uUsername} updated.`);
        if (isSelf) await onUserUpdated();
      } else {
        await apiRequest('/api/admin/users', {
          method: 'POST',
          body: {
            fullName: uFullName,
            username: uUsername,
            email: uEmail,
            password: uPassword,
            roleId: Number(uRoleId),
          },
        });
        onNotify('Team user created with assigned RBAC role.');
      }
      setUserModal(false);
      setEditingUser(null);
      setUPassword('');
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save user.', 'error');
    }
  }

  async function handleUpdateUser(
    userId: number,
    patch: { roleId?: number; isActive?: boolean; unlockAccount?: boolean; resetMfa?: boolean }
  ) {
    try {
      await apiRequest(`/api/admin/users/${userId}`, { method: 'PUT', body: patch });
      onNotify('User account updated.');
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  }

  function openCreateRole() {
    setEditingRole(null);
    setRName('');
    setRDesc('');
    setRMfa(false);
    setRoleModal(true);
  }

  function openEditRole(r: RoleDefinition) {
    setEditingRole(r);
    setRName(r.name);
    setRDesc(r.description ?? '');
    setRMfa(r.requireMfa);
    setRoleModal(true);
  }

  async function handleSaveRole(e: FormEvent) {
    e.preventDefault();
    try {
      if (editingRole) {
        await apiRequest(`/api/admin/roles/${editingRole.id}`, {
          method: 'PUT',
          body: { name: rName, description: rDesc, requireMfa: rMfa },
        });
        onNotify(`Role "${rName}" updated.`);
        if (editingRole.id === currentUser.roleId) await onUserUpdated();
      } else {
        const created = await apiRequest<{ id: number }>('/api/admin/roles', {
          method: 'POST',
          body: {
            name: rName,
            description: rDesc,
            requireMfa: rMfa,
            permissions: { dashboard: ['read'] },
          },
        });
        setSelectedRoleId(created.id);
        onNotify('Custom RBAC role created.');
      }
      setRoleModal(false);
      setEditingRole(null);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save role.', 'error');
    }
  }

  async function handleTogglePermission(
    role: RoleDefinition,
    mod: PermissionModule,
    action: PermissionAction
  ) {
    if (!canManageRoles) return;
    const currentActions = role.permissions[mod] ?? [];
    const nextActions = currentActions.includes(action)
      ? currentActions.filter((a) => a !== action)
      : [...currentActions, action];

    const nextPerms: PermissionMap = {
      ...role.permissions,
      [mod]: nextActions,
    };

    try {
      await apiRequest(`/api/admin/roles/${role.id}`, {
        method: 'PUT',
        body: { permissions: nextPerms },
      });
      setRoles((prev) =>
        prev.map((r) => (r.id === role.id ? { ...r, permissions: nextPerms } : r))
      );
      if (role.id === currentUser.roleId) {
        await onUserUpdated();
      }
      onNotify(`Updated ${role.name} (${mod}.${action}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Permission update failed.', 'error');
    }
  }

  async function handleToggleRoleMfa(role: RoleDefinition) {
    if (!canManageRoles) return;
    try {
      await apiRequest(`/api/admin/roles/${role.id}`, {
        method: 'PUT',
        body: { requireMfa: !role.requireMfa },
      });
      onNotify(`Updated MFA requirement for ${role.name}.`);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  }

  async function handleSavePolicy(e: FormEvent) {
    e.preventDefault();
    if (!policy) return;
    try {
      await apiRequest('/api/admin/policy', {
        method: 'PUT',
        body: {
          maxFailedAttempts: policy.max_failed_attempts,
          lockoutMinutes: policy.lockout_minutes,
          sessionTtlHours: policy.session_ttl_hours,
          enforceMfaGlobal: Boolean(policy.enforce_mfa_global),
          minPasswordLength: policy.min_password_length,
        },
      });
      onNotify('Organization security policy updated.');
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save policy.', 'error');
    }
  }

  function updateThemeDraft(patch: Partial<SystemSettings>, applyColorMode = false) {
    setSysSettings((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      applyErpThemeToDocument(next, { applyColorMode });
      return next;
    });
  }

  function resetThemeToDefault() {
    setCustomHexDraft('#c2410c');
    updateThemeDraft(
      {
        theme_preset: 'terracotta',
        theme_accent: '#c2410c',
        theme_surface: 'zinc',
        theme_mode: 'light',
      },
      true
    );
  }

  async function handleSaveSystemSettings(e: FormEvent) {
    e.preventDefault();
    if (!sysSettings) return;
    const normalizedAccent = normalizeHex(sysSettings.theme_accent, '#c2410c');
    const nextThemePreset = (sysSettings.theme_preset ?? 'terracotta') as ThemePresetKey;
    const nextThemeSurface = (sysSettings.theme_surface ?? 'zinc') as ThemeSurfaceKey;
    const nextThemeMode = (sysSettings.theme_mode ?? 'light') as ThemeModeKey;
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: {
          appName: sysSettings.app_name,
          companyName: sysSettings.company_name,
          companyEmail: sysSettings.company_email,
          companyPhone: sysSettings.company_phone,
          companyAddress: sysSettings.company_address,
          taxId: sysSettings.tax_id,
          defaultCurrency: sysSettings.default_currency,
          defaultTaxRate: sysSettings.default_tax_rate,
          defaultPaymentTerms: sysSettings.default_payment_terms,
          defaultIncoterm: sysSettings.default_incoterm,
          fiscalYearStart: sysSettings.fiscal_year_start,
          dateFormat: sysSettings.date_format,
          themePreset: nextThemePreset,
          themeAccent: normalizedAccent,
          themeSurface: nextThemeSurface,
          themeMode: nextThemeMode,
        },
      });
      savedThemeRef.current = {
        theme_preset: nextThemePreset,
        theme_accent: normalizedAccent,
        theme_surface: nextThemeSurface,
        theme_mode: nextThemeMode,
      };
      onNotify('System settings and ERP theme saved.');
      await onSettingsChanged();
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save system settings.', 'error');
    }
  }

  async function handleToggleModule(mod: OptionalModuleConfig) {
    try {
      await apiRequest(`/api/modules/${mod.module_key}`, {
        method: 'PUT',
        body: { enabled: mod.enabled === 0 },
      });
      onNotify(`${mod.name} ${mod.enabled === 0 ? 'enabled' : 'disabled'}.`);
      await onModulesChanged();
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Module toggle failed.', 'error');
    }
  }

  async function handleSaveIntegration(key: string, payload: Record<string, unknown>, label: string) {
    try {
      await apiRequest(`/api/integrations/${key}`, { method: 'PUT', body: payload });
      onNotify(`${label} settings saved.`);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save integration.', 'error');
    }
  }

  async function handleDownloadBackup(format: 'json' | 'sql') {
    setDownloadingFormat(format);
    try {
      const headers: Record<string, string> = {};
      const token = getAuthToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(resolveApiUrl(`/api/admin/database/backup?format=${format}`), {
        method: 'GET',
        headers,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error((errData as { error?: string }).error || `Backup failed (${res.status})`);
      }
      const blob = await res.blob();
      const stamp = new Date().toISOString().slice(0, 10);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `kscat-erp-backup-${stamp}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      onNotify(`Database backup downloaded (${format.toUpperCase()}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to download database backup.', 'error');
    } finally {
      setDownloadingFormat(null);
    }
  }

  async function handleRestoreFileChange(file: File | null) {
    if (!file) {
      setRestorePreview(null);
      return;
    }
    if (file.size > 9 * 1024 * 1024) {
      onNotify('Backup file exceeds the 9 MB upload limit.', 'error');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed.format !== 'kscat-erp-backup-v1' || !parsed.tables || typeof parsed.tables !== 'object') {
        throw new Error('Selected file is not a valid KSCAT-ERP backup JSON snapshot (kscat-erp-backup-v1).');
      }
      setRestorePreview({
        fileName: file.name,
        exportedAt: String(parsed.exportedAt ?? 'Unknown'),
        totalRows: Number(parsed.totalRows ?? 0),
        checksumSha256: String(parsed.checksumSha256 ?? ''),
        payload: parsed,
      });
    } catch (err) {
      setRestorePreview(null);
      onNotify(err instanceof Error ? err.message : 'Unable to read backup file.', 'error');
    }
  }

  async function handleConfirmRestore() {
    if (!restorePreview) return;
    setRestoringDb(true);
    try {
      const res = await apiRequest<{
        restoredTables: number;
        restoredRows: number;
        summary: DbSummaryState;
      }>('/api/admin/database/restore', {
        method: 'POST',
        body: { backup: restorePreview.payload },
      });
      setDbSummary(res.summary);
      setRestorePreview(null);
      onNotify(`Restored ${res.restoredRows} rows across ${res.restoredTables} tables.`);
      await Promise.all([onSettingsChanged(), onModulesChanged(), loadAll()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Database restore failed.', 'error');
    } finally {
      setRestoringDb(false);
    }
  }

  async function handleDownloadNorthwindFromGithub() {
    setNorthwindLoading(true);
    try {
      const res = await apiRequest<{
        sourceUrl: string;
        imported: {
          customers: number;
          suppliers: number;
          products: number;
          employees: number;
          salesOrders: number;
          invoices: number;
        };
        summary: DbSummaryState;
      }>('/api/admin/database/northwind', {
        method: 'POST',
        body: {
          replaceExisting: northwindReplace,
        },
      });
      setDbSummary(res.summary);
      onNotify(
        `Downloaded & imported Northwind DB from GitHub: ${res.imported.customers} customers, ${res.imported.suppliers} suppliers, ${res.imported.products} products, ${res.imported.salesOrders} orders.`
      );
      await Promise.all([onSettingsChanged(), loadAll()]);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to download Northwind sample database from GitHub.',
        'error'
      );
    } finally {
      setNorthwindLoading(false);
    }
  }

  async function handleConfirmPurgeDatabase(e: FormEvent) {
    e.preventDefault();
    if (purgeConfirmInput.trim() !== 'PURGE DATABASE') return;
    setPurgingDb(true);
    try {
      const res = await apiRequest<{
        purgedTables: number;
        purgedRows: number;
        summary: DbSummaryState;
      }>('/api/admin/database/purge', {
        method: 'POST',
        body: {
          confirmText: purgeConfirmInput.trim(),
          includeAuditLogs: purgeIncludeAudit,
          includeUsers: purgeIncludeUsers,
        },
      });
      setDbSummary(res.summary);
      setPurgeModalOpen(false);
      setPurgeConfirmInput('');
      setPurgeIncludeAudit(false);
      setPurgeIncludeUsers(false);
      onNotify(`Database purged: cleared ${res.purgedRows} records across ${res.purgedTables} tables.`);
      await Promise.all([onSettingsChanged(), loadAll()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Database purge failed.', 'error');
    } finally {
      setPurgingDb(false);
    }
  }

  const selectedRole = roles.find((r) => r.id === selectedRoleId) ?? roles[0] ?? null;

  return (
    <div className="space-y-5">
      <ModuleHeader
        title="Administration, Security & Audit Logs"
        description="Manage workspace users, role-based access control, security policies, enabled modules, external integrations, and system audit trails."
      />

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-zinc-200/70 dark:bg-zinc-800">
          {canAdminRead && (
            <>
              <button
                type="button"
                onClick={() => setTab('users')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
                  tab === 'users'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Users & Roles ({users.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('system')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
                  tab === 'system'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>System Settings</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('database');
                  loadDbSummary();
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
                  tab === 'database'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                <span>Database</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('roles')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
                  tab === 'roles'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>RBAC Matrix</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('policy')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
                  tab === 'policy'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Security Policy</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('modules')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
                  tab === 'modules'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Boxes className="w-3.5 h-3.5" />
                <span>ERP Modules ({modules.filter((m) => m.enabled === 1).length}/{modules.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('integrations')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
                  tab === 'integrations'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <Plug className="w-3.5 h-3.5" />
                <span>Integrations</span>
              </button>
            </>
          )}
          {canAuditRead && (
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                tab === 'audit'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <ScrollText className="w-3.5 h-3.5 shrink-0" />
              <span>Audit Logs</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {tab === 'users' && canAdminWrite && (
            <button
              type="button"
              onClick={openCreateUser}
              className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add New User</span>
            </button>
          )}
          {tab === 'roles' && canManageRoles && (
            <button
              type="button"
              onClick={openCreateRole}
              className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Custom Role</span>
            </button>
          )}
        </div>
      </div>

      <FeatureGuide
        title={ADMIN_TAB_GUIDES[tab].title}
        description={ADMIN_TAB_GUIDES[tab].description}
      />

      {/* USERS TAB */}
      {tab === 'users' && canAdminRead && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 text-xs text-zinc-500">
                  <th className="py-3 px-4 font-medium">User</th>
                  <th className="py-3 px-4 font-medium">Assigned Role</th>
                  <th className="py-3 px-4 font-medium">MFA Status</th>
                  <th className="py-3 px-4 font-medium">Account State</th>
                  <th className="py-3 px-4 font-medium">Last Login</th>
                  <th className="py-3 px-4 font-medium text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {users.map((u) => {
                  const isLocked = Boolean(u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now());
                  return (
                    <tr key={u.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                      <td className="py-3 px-4">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {u.fullName}
                          {u.id === currentUser.id && (
                            <span className="ml-1.5 text-[11px] font-normal text-orange-700 dark:text-orange-400">
                              · You
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-500 font-mono">
                          {u.username} · {u.email}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {canAdminWrite ? (
                          <select
                            value={u.roleId}
                            disabled={u.id === currentUser.id}
                            onChange={(e) => handleUpdateUser(u.id, { roleId: Number(e.target.value) })}
                            className="px-2.5 py-1 text-xs rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          >
                            {roles.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs text-zinc-700 dark:text-zinc-300">{u.roleName}</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={u.mfaEnabled ? 'mfa_on' : 'mfa_off'} />
                      </td>
                      <td className="py-3 px-4">
                        <StatusText
                          status={isLocked ? 'locked' : u.isActive ? 'active' : 'inactive'}
                        />
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-500">
                        {formatDateTime(u.lastLoginAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          {canUnlock && isLocked && (
                            <button
                              type="button"
                              onClick={() => handleUpdateUser(u.id, { unlockAccount: true })}
                              className="inline-flex items-center gap-1 text-xs font-medium text-orange-700 dark:text-orange-400 hover:underline"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                              <span>Unlock</span>
                            </button>
                          )}
                          {canUnlock && u.mfaEnabled && u.id !== currentUser.id && (
                            <button
                              type="button"
                              onClick={() => handleUpdateUser(u.id, { resetMfa: true })}
                              className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
                            >
                              Reset MFA
                            </button>
                          )}
                          {canAdminWrite && u.id !== currentUser.id && (
                            <button
                              type="button"
                              onClick={() => handleUpdateUser(u.id, { isActive: !u.isActive })}
                              className="text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:underline"
                            >
                              {u.isActive ? 'Deactivate' : 'Reactivate'}
                            </button>
                          )}
                          {canAdminWrite && (
                            <button
                              type="button"
                              onClick={() => openEditUser(u)}
                              title={`Edit ${u.fullName}`}
                              className="p-1 text-zinc-500 hover:text-orange-700 dark:hover:text-orange-400"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canAdminWrite && u.id !== currentUser.id && (
                            <button
                              type="button"
                              onClick={() =>
                                promptDelete(
                                  `/api/admin/users/${u.id}`,
                                  `${u.fullName} (${u.username})`,
                                  'Deleting this user permanently revokes their sessions and access.'
                                )
                              }
                              title={`Delete ${u.fullName}`}
                              className="p-1 text-zinc-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ROLES & RBAC MATRIX TAB */}
      {tab === 'roles' && canAdminRead && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="space-y-2.5">
            {roles.map((r) => {
              const selected = selectedRole?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRoleId(r.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-colors ${
                    selected
                      ? 'border-orange-600 bg-white dark:bg-zinc-900 ring-1 ring-orange-600/20'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">{r.name}</span>
                    <span className="font-mono text-zinc-500">{r.userCount} user(s)</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2">
                    {r.description}
                  </p>
                  <div className="mt-2 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    {r.requireMfa ? 'MFA Enforced' : 'MFA Optional'}
                    {r.isSystem ? ' · System Role' : ''}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6">
            {selectedRole && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
                  <div>
                    <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      {selectedRole.name} — Module Permissions
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {selectedRole.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canManageRoles}
                        checked={selectedRole.requireMfa}
                        onChange={() => handleToggleRoleMfa(selectedRole)}
                        className="rounded border-zinc-300 text-orange-600"
                      />
                      <span>Require TOTP MFA</span>
                    </label>
                    {canManageRoles && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditRole(selectedRole)}
                          title={`Edit role ${selectedRole.name}`}
                          className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 hover:text-orange-700 dark:text-zinc-300 dark:hover:text-orange-400"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {!selectedRole.isSystem && (
                          <button
                            type="button"
                            onClick={() =>
                              promptDelete(
                                `/api/admin/roles/${selectedRole.id}`,
                                `role "${selectedRole.name}"`,
                                'All users assigned to this role must be reassigned before deletion.',
                                () => setSelectedRoleId(null)
                              )
                            }
                            title={`Delete role ${selectedRole.name}`}
                            className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {catalog.map((mod) => {
                    const granted = selectedRole.permissions[mod.module] ?? [];
                    return (
                      <div
                        key={mod.module}
                        className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                            {mod.label}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            {mod.description}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          {mod.actions.map((act) => {
                            const checked = granted.includes(act.key);
                            return (
                              <label
                                key={act.key}
                                className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md border cursor-pointer transition-colors ${
                                  checked
                                    ? 'border-orange-200 dark:border-orange-900 bg-orange-50/70 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300 font-medium'
                                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={!canManageRoles}
                                  checked={checked}
                                  onChange={() =>
                                    handleTogglePermission(selectedRole, mod.module, act.key)
                                  }
                                  className="rounded border-zinc-300 text-orange-600"
                                />
                                <span>{act.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECURITY POLICY TAB */}
      {tab === 'policy' && canAdminRead && policy && (
        <form
          onSubmit={handleSavePolicy}
          className="max-w-2xl rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-5"
        >
          <div>
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Organization Authentication & Lockout Policy
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Configure brute-force protection, session lifetime, password minimums, and global MFA enforcement.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Max Failed Logins Before Lockout
              </label>
              <input
                type="number"
                min={2}
                max={20}
                disabled={!canManageRoles}
                value={policy.max_failed_attempts}
                onChange={(e) =>
                  setPolicy({ ...policy, max_failed_attempts: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Lockout Duration (Minutes)
              </label>
              <input
                type="number"
                min={1}
                max={1440}
                disabled={!canManageRoles}
                value={policy.lockout_minutes}
                onChange={(e) => setPolicy({ ...policy, lockout_minutes: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Session Token TTL (Hours)
              </label>
              <input
                type="number"
                min={1}
                max={168}
                disabled={!canManageRoles}
                value={policy.session_ttl_hours}
                onChange={(e) =>
                  setPolicy({ ...policy, session_ttl_hours: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Minimum Password Length
              </label>
              <input
                type="number"
                min={8}
                max={32}
                disabled={!canManageRoles}
                value={policy.min_password_length}
                onChange={(e) =>
                  setPolicy({ ...policy, min_password_length: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-zinc-700 dark:text-zinc-300 pt-2 border-t border-zinc-200 dark:border-zinc-800 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManageRoles}
              checked={Boolean(policy.enforce_mfa_global)}
              onChange={(e) =>
                setPolicy({ ...policy, enforce_mfa_global: e.target.checked ? 1 : 0 })
              }
              className="mt-0.5 rounded border-zinc-300 text-orange-600"
            />
            <span>
              Enforce TOTP Multi-Factor Authentication globally for all users across every role on next sign-in
            </span>
          </label>

          {canManageRoles && (
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium"
              >
                Save Security Policy
              </button>
            </div>
          )}
        </form>
      )}

      {/* SYSTEM SETTINGS TAB */}
      {tab === 'system' && canAdminRead && sysSettings && (
        <form
          onSubmit={handleSaveSystemSettings}
          className="max-w-3xl rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-6"
        >
          <div>
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Organization & System Configuration
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Manage global company identity, currency formatting, default tax rates, payment terms, and regional ERP defaults.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Application Name
              </label>
              <input
                type="text"
                required
                disabled={!canAdminWrite}
                value={sysSettings.app_name}
                onChange={(e) => setSysSettings({ ...sysSettings, app_name: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Legal Company Name
              </label>
              <input
                type="text"
                required
                disabled={!canAdminWrite}
                value={sysSettings.company_name}
                onChange={(e) => setSysSettings({ ...sysSettings, company_name: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Company Email
              </label>
              <input
                type="email"
                disabled={!canAdminWrite}
                value={sysSettings.company_email}
                onChange={(e) => setSysSettings({ ...sysSettings, company_email: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Company Phone
              </label>
              <input
                type="text"
                disabled={!canAdminWrite}
                value={sysSettings.company_phone}
                onChange={(e) => setSysSettings({ ...sysSettings, company_phone: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Tax ID / VAT Registration
              </label>
              <input
                type="text"
                disabled={!canAdminWrite}
                value={sysSettings.tax_id}
                onChange={(e) => setSysSettings({ ...sysSettings, tax_id: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Headquarters Address
              </label>
              <input
                type="text"
                disabled={!canAdminWrite}
                value={sysSettings.company_address}
                onChange={(e) => setSysSettings({ ...sysSettings, company_address: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Default Currency
              </label>
              <select
                disabled={!canAdminWrite}
                value={sysSettings.default_currency}
                onChange={(e) => setSysSettings({ ...sysSettings, default_currency: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="USD">USD ($)</option>
                <option value="PHP">PHP (₱)</option>
                <option value="EUR">EUR (€)</option>
                <option value="SGD">SGD (S$)</option>
                <option value="JPY">JPY (¥)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Default Tax / VAT Rate (%)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={50}
                disabled={!canAdminWrite}
                value={sysSettings.default_tax_rate}
                onChange={(e) => setSysSettings({ ...sysSettings, default_tax_rate: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Default Payment Terms
              </label>
              <select
                disabled={!canAdminWrite}
                value={sysSettings.default_payment_terms}
                onChange={(e) => setSysSettings({ ...sysSettings, default_payment_terms: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="Due on Receipt">Due on Receipt</option>
                <option value="Net 15">Net 15</option>
                <option value="Net 30">Net 30</option>
                <option value="Net 45">Net 45</option>
                <option value="Net 60">Net 60</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Default Incoterm
              </label>
              <select
                disabled={!canAdminWrite}
                value={sysSettings.default_incoterm}
                onChange={(e) => setSysSettings({ ...sysSettings, default_incoterm: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="EXW">EXW — Ex Works</option>
                <option value="FOB">FOB — Free On Board</option>
                <option value="CIF">CIF — Cost Insurance Freight</option>
                <option value="DDP">DDP — Delivered Duty Paid</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Fiscal Year Start Month
              </label>
              <select
                disabled={!canAdminWrite}
                value={sysSettings.fiscal_year_start}
                onChange={(e) => setSysSettings({ ...sysSettings, fiscal_year_start: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value={1}>January (Month 1)</option>
                <option value={4}>April (Month 4)</option>
                <option value={7}>July (Month 7)</option>
                <option value={10}>October (Month 10)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Display Date Format
              </label>
              <select
                disabled={!canAdminWrite}
                value={sysSettings.date_format}
                onChange={(e) => setSysSettings({ ...sysSettings, date_format: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="MMM d, yyyy">MMM d, yyyy</option>
                <option value="yyyy-MM-dd">yyyy-MM-dd (ISO)</option>
                <option value="dd/MM/yyyy">dd/MM/yyyy</option>
              </select>
            </div>
          </div>

          {/* ERP Appearance & Color Theme */}
          {(() => {
            const activePreset = (sysSettings.theme_preset ?? 'terracotta') as ThemePresetKey;
            const activeSurface = (sysSettings.theme_surface ?? 'zinc') as ThemeSurfaceKey;
            const activeMode = (sysSettings.theme_mode ?? 'light') as ThemeModeKey;
            const activeAccent = resolveThemeAccentScale(activePreset, sysSettings.theme_accent);

            return (
              <div className="pt-5 border-t border-zinc-200 dark:border-zinc-800 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="p-2 rounded-lg bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-orange-700 dark:text-orange-400 shrink-0">
                      <Palette className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        ERP Appearance &amp; Color Theme
                      </h4>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Customize the primary brand accent, neutral surface tone, and default light/dark mode across the workspace, dashboard charts, and PDF exports. Changes preview live — click Save System Settings to apply organization-wide.
                      </p>
                    </div>
                  </div>
                  {canAdminWrite && (
                    <button
                      type="button"
                      onClick={resetThemeToDefault}
                      className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Default</span>
                    </button>
                  )}
                </div>

                {/* Preset Accent Palettes */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Brand Accent Color Presets
                    </label>
                    <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                      Active primary: {activeAccent.scale[700].toUpperCase()}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {ERP_THEME_PRESETS.map((preset) => {
                      const selected = activePreset === preset.key;
                      return (
                        <button
                          key={preset.key}
                          type="button"
                          disabled={!canAdminWrite}
                          onClick={() => {
                            setCustomHexDraft(preset.primaryHex);
                            updateThemeDraft({
                              theme_preset: preset.key,
                              theme_accent: preset.primaryHex,
                            });
                          }}
                          className={`text-left p-3 rounded-xl border transition-all disabled:opacity-60 ${
                            selected
                              ? 'border-orange-600 bg-orange-50/70 dark:bg-orange-950/25 ring-1 ring-orange-600/30'
                              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 hover:border-zinc-300 dark:hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-5 h-5 rounded-md border border-black/10 shrink-0"
                                style={{ backgroundColor: preset.scale[700] }}
                              />
                              <span
                                className="w-3.5 h-5 rounded-md border border-black/5 shrink-0"
                                style={{ backgroundColor: preset.scale[500] }}
                              />
                              <span
                                className="w-3.5 h-5 rounded-md border border-black/5 shrink-0"
                                style={{ backgroundColor: preset.scale[100] }}
                              />
                            </div>
                            {selected && (
                              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-orange-700 text-white">
                                <Check className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {preset.name}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 line-clamp-1">
                            {preset.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Hex Color Picker */}
                <div
                  className={`p-4 rounded-xl border transition-colors ${
                    activePreset === 'custom'
                      ? 'border-orange-600 bg-orange-50/50 dark:bg-orange-950/20'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/40'
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          Custom Brand Hex Color
                        </span>
                        {activePreset === 'custom' && (
                          <span className="text-[11px] font-medium text-orange-700 dark:text-orange-400">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Pick any corporate hex color and the theme engine automatically derives contrast-safe highlights, borders, buttons, and PDF accents.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <label className="relative inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 cursor-pointer">
                        <input
                          type="color"
                          aria-label="Choose custom ERP brand color"
                          disabled={!canAdminWrite}
                          value={normalizeHex(customHexDraft, activeAccent.primaryHex)}
                          onChange={(e) => {
                            const hex = normalizeHex(e.target.value);
                            setCustomHexDraft(hex);
                            updateThemeDraft({
                              theme_preset: 'custom',
                              theme_accent: hex,
                            });
                          }}
                          className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                          Picker
                        </span>
                      </label>

                      <input
                        type="text"
                        aria-label="Custom brand color hex code"
                        disabled={!canAdminWrite}
                        maxLength={7}
                        placeholder="#c2410c"
                        value={customHexDraft}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setCustomHexDraft(raw);
                          if (/^#?[0-9a-fA-F]{6}$/.test(raw.trim())) {
                            const hex = normalizeHex(raw);
                            updateThemeDraft({
                              theme_preset: 'custom',
                              theme_accent: hex,
                            });
                          }
                        }}
                        className="w-28 px-3 py-1.5 text-xs font-mono uppercase rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                      />

                      <div className="flex items-center gap-1 pl-1" aria-label="Generated accent scale preview">
                        {([50, 200, 500, 700, 900] as const).map((step) => (
                          <span
                            key={step}
                            title={`Scale ${step}: ${activeAccent.scale[step]}`}
                            className="w-5 h-6 rounded border border-zinc-200 dark:border-zinc-700"
                            style={{ backgroundColor: activeAccent.scale[step] }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Neutral Surface Tone & Default Mode */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Workspace Surface Tone
                    </label>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(Object.keys(ERP_SURFACE_PALETTES) as ThemeSurfaceKey[]).map((key) => {
                        const surface = ERP_SURFACE_PALETTES[key];
                        const selected = activeSurface === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            disabled={!canAdminWrite}
                            onClick={() => updateThemeDraft({ theme_surface: key })}
                            className={`text-left p-3 rounded-xl border transition-all disabled:opacity-60 ${
                              selected
                                ? 'border-orange-600 bg-orange-50/70 dark:bg-orange-950/25 ring-1 ring-orange-600/30'
                                : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 hover:border-zinc-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-2">
                              <div className="flex items-center gap-1">
                                <span
                                  className="w-4 h-4 rounded border border-zinc-300"
                                  style={{ backgroundColor: surface.scale[100] }}
                                />
                                <span
                                  className="w-4 h-4 rounded border border-zinc-300"
                                  style={{ backgroundColor: surface.scale[300] }}
                                />
                                <span
                                  className="w-4 h-4 rounded border border-zinc-700"
                                  style={{ backgroundColor: surface.scale[900] }}
                                />
                              </div>
                              {selected && <Check className="w-3.5 h-3.5 text-orange-700 dark:text-orange-400" />}
                            </div>
                            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {surface.name}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 line-clamp-1">
                              {surface.description}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Default Workspace Mode
                    </label>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(
                        [
                          { key: 'light', label: 'Light Mode', desc: 'Bright daylight canvas', Icon: Sun },
                          { key: 'dark', label: 'Dark Mode', desc: 'Low-glare dark canvas', Icon: Moon },
                          { key: 'system', label: 'System Sync', desc: 'Match OS appearance', Icon: Monitor },
                        ] as const
                      ).map(({ key, label, desc, Icon }) => {
                        const selected = activeMode === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            disabled={!canAdminWrite}
                            onClick={() => updateThemeDraft({ theme_mode: key }, true)}
                            className={`text-left p-3 rounded-xl border transition-all disabled:opacity-60 ${
                              selected
                                ? 'border-orange-600 bg-orange-50/70 dark:bg-orange-950/25 ring-1 ring-orange-600/30'
                                : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 hover:border-zinc-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-2">
                              <Icon
                                className={`w-4 h-4 ${
                                  selected
                                    ? 'text-orange-700 dark:text-orange-400'
                                    : 'text-zinc-500 dark:text-zinc-400'
                                }`}
                              />
                              {selected && <Check className="w-3.5 h-3.5 text-orange-700 dark:text-orange-400" />}
                            </div>
                            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {label}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 line-clamp-1">
                              {desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {canAdminWrite && (
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium"
              >
                Save System Settings
              </button>
            </div>
          )}

          <div className="pt-5 border-t border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Database Backup, Sample Data &amp; Purge
                </h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Export full JSON/SQL backups, download the Northwind Traders sample database from GitHub, or purge operational records.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setTab('database');
                loadDbSummary();
              }}
              className="self-start sm:self-center inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Open Database Tools</span>
            </button>
          </div>
        </form>
      )}

      {/* DATABASE BACKUP, NORTHWIND SAMPLE LOADER & PURGE TAB */}
      {tab === 'database' && canAdminRead && (
        <div className="space-y-6">
          {/* Live Database Footprint */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    Database Footprint &amp; Record Counts
                  </h3>
                  {dbSummary && (
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-mono uppercase bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                      {dbSummary.dialect}
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Live operational record counts across ERP modules before taking a backup, importing Northwind data, or purging.
                </p>
              </div>
              <button
                type="button"
                onClick={loadDbSummary}
                disabled={dbLoadingSummary}
                className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${dbLoadingSummary ? 'animate-spin' : ''}`} />
                <span>Refresh Counts</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                {
                  label: 'Total Core Records',
                  value: dbSummary?.totalBusinessRecords ?? 0,
                  sub: 'Across operational tables',
                },
                {
                  label: 'CRM Parties & Contacts',
                  value: (dbSummary?.counts.thirdParties ?? 0) + (dbSummary?.counts.contacts ?? 0),
                  sub: `${dbSummary?.counts.thirdParties ?? 0} companies · ${dbSummary?.counts.contacts ?? 0} contacts`,
                },
                {
                  label: 'Catalog & Warehouses',
                  value: (dbSummary?.counts.products ?? 0) + (dbSummary?.counts.warehouses ?? 0),
                  sub: `${dbSummary?.counts.products ?? 0} products · ${dbSummary?.counts.warehouses ?? 0} sites`,
                },
                {
                  label: 'Orders & Invoices',
                  value:
                    (dbSummary?.counts.salesOrders ?? 0) +
                    (dbSummary?.counts.purchaseOrders ?? 0) +
                    (dbSummary?.counts.invoices ?? 0),
                  sub: `${dbSummary?.counts.salesOrders ?? 0} SO · ${dbSummary?.counts.invoices ?? 0} inv`,
                },
                {
                  label: 'HR, Projects & Support',
                  value:
                    (dbSummary?.counts.employees ?? 0) +
                    (dbSummary?.counts.projects ?? 0) +
                    (dbSummary?.counts.tickets ?? 0),
                  sub: `${dbSummary?.counts.employees ?? 0} staff · ${dbSummary?.counts.projects ?? 0} proj`,
                },
                {
                  label: 'Users & Audit Trail',
                  value: (dbSummary?.counts.users ?? 0) + (dbSummary?.counts.auditLogs ?? 0),
                  sub: `${dbSummary?.counts.users ?? 0} users · ${dbSummary?.counts.auditLogs ?? 0} logs`,
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50"
                >
                  <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    {stat.label}
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono text-zinc-900 dark:text-zinc-100">
                    {stat.value.toLocaleString()}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {stat.sub}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Load Microsoft Northwind Sample Database Card (Full-Width Reference Layout) */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200/70 dark:border-orange-900/50 text-orange-700 dark:text-orange-400 flex items-center justify-center shrink-0">
                  <PackageCheck className="w-5 h-5" />
                </div>
                <div className="max-w-3xl">
                  <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    Load Microsoft Northwind Sample Database
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                    Populates the classic <span className="font-medium text-zinc-700 dark:text-zinc-300">Northwind Traders</span> dataset from Microsoft&apos;s SQL Server Samples repository (Products across 8 categories, Suppliers, Customers, Multi-Month Orders &amp; Invoices, Warehouses, Purchase Orders, Employees, and Shippers) so you can end-to-end test every workflow and analytics report.
                  </p>
                </div>
              </div>

              {canAdminWrite && (
                <button
                  type="button"
                  disabled={northwindLoading}
                  onClick={handleDownloadNorthwindFromGithub}
                  className="self-start md:self-center inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-semibold shrink-0 disabled:opacity-60 shadow-xs"
                >
                  <Database className="w-4 h-4 shrink-0" />
                  <span>
                    {northwindLoading ? 'Loading Northwind Sample...' : 'Load Northwind Sample'}
                  </span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Catalog &amp; Suppliers
                </div>
                <div className="mt-1 text-xs sm:text-[13px] font-semibold font-mono text-zinc-900 dark:text-zinc-100">
                  77 Northwind SKUs · 29 Vendors · 8 Categories
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Customers &amp; Orders
                </div>
                <div className="mt-1 text-xs sm:text-[13px] font-semibold font-mono text-zinc-900 dark:text-zinc-100">
                  91 Customers · 830 Orders &amp; 809 Invoices
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Fulfillment &amp; ERP
                </div>
                <div className="mt-1 text-xs sm:text-[13px] font-semibold font-mono text-zinc-900 dark:text-zinc-100">
                  3 Shipper Warehouses · 9 Staff · POs &amp; Shipments
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 text-xs">
              <label className="inline-flex items-center gap-2 text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={northwindReplace}
                  onChange={(e) => setNorthwindReplace(e.target.checked)}
                  disabled={!canAdminWrite}
                  className="rounded border-zinc-300 text-orange-600"
                />
                <span>Clear existing operational business data before loading Northwind</span>
              </label>

              <a
                href="https://github.com/microsoft/sql-server-samples/tree/master/samples/databases/northwind-pubs"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 hover:text-orange-700 dark:hover:text-orange-400 hover:underline truncate"
              >
                Source: microsoft/sql-server-samples · northwind-pubs/instnwnd.sql
              </a>
            </div>
          </div>

          {/* Backup & Restore Database Card */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-orange-700 dark:text-orange-400 shrink-0">
                    <HardDriveDownload className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      Backup &amp; Restore Database
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Export a complete snapshot of all ERP modules, chart of accounts, currencies, and settings with SHA-256 verification. Passwords, MFA secrets, and active tokens are automatically redacted from exports.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={downloadingFormat !== null}
                    onClick={() => handleDownloadBackup('json')}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium disabled:opacity-60"
                  >
                    <FileJson className="w-4 h-4 shrink-0" />
                    <span>
                      {downloadingFormat === 'json' ? 'Exporting JSON...' : 'Download Backup (.json)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={downloadingFormat !== null}
                    onClick={() => handleDownloadBackup('sql')}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100 text-xs font-medium disabled:opacity-60"
                  >
                    <FileCode2 className="w-4 h-4 shrink-0" />
                    <span>
                      {downloadingFormat === 'sql' ? 'Exporting SQL...' : 'Download SQL Dump (.sql)'}
                    </span>
                  </button>
                </div>
              </div>

              {canAdminWrite && (
                <div className="lg:pl-6 lg:border-l border-t lg:border-t-0 pt-4 lg:pt-0 border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div>
                    <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Restore from JSON Backup Snapshot
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Upload a previously downloaded <span className="font-mono">.json</span> backup file to restore business records and configuration cleanly.
                    </p>
                  </div>

                  <label className="flex flex-col items-center justify-center gap-1.5 px-4 py-4 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-950/40 hover:border-orange-500 cursor-pointer transition-colors">
                    <Upload className="w-4 h-4 text-zinc-500" />
                    <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      {restorePreview ? restorePreview.fileName : 'Choose KSCAT-ERP Backup File (.json)'}
                    </span>
                    <span className="text-[11px] text-zinc-500">Max file size 9 MB</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => {
                        handleRestoreFileChange(e.target.files?.[0] ?? null);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {restorePreview && (
                    <div className="p-3.5 rounded-xl border border-orange-200 dark:border-orange-900/50 bg-orange-50/60 dark:bg-orange-950/20 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {restorePreview.fileName}
                        </span>
                        <span className="font-mono text-[11px] text-orange-700 dark:text-orange-400 shrink-0">
                          {restorePreview.totalRows.toLocaleString()} rows
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-600 dark:text-zinc-400 space-y-0.5">
                        <div>Exported: {restorePreview.exportedAt}</div>
                        {restorePreview.checksumSha256 && (
                          <div className="font-mono truncate">
                            SHA-256: {restorePreview.checksumSha256}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setRestorePreview(null)}
                          className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={restoringDb}
                          onClick={handleConfirmRestore}
                          className="px-3.5 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium disabled:opacity-60"
                        >
                          {restoringDb ? 'Restoring Snapshot...' : 'Confirm Restore Snapshot'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Danger Zone: Purge Whole Database */}
          {canAdminWrite && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/15 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-red-100 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-red-900 dark:text-red-200">
                    Danger Zone · Purge Whole Database
                  </h3>
                  <p className="text-xs text-red-700/90 dark:text-red-300/80 mt-0.5 max-w-2xl">
                    Permanently deletes all ERP operational records across CRM, Inventory, Sales, Purchasing, Invoices, Projects, Manufacturing, HR/Payroll, Treasury, and Support, and resets General Ledger account balances to <span className="font-mono">0.00</span>. System settings, RBAC roles, security policy, and your active admin login remain intact.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPurgeConfirmInput('');
                  setPurgeIncludeAudit(false);
                  setPurgeIncludeUsers(false);
                  setPurgeModalOpen(true);
                }}
                className="self-start sm:self-center inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Purge Whole Database...</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* OPTIONAL ERP MODULES MANAGER TAB */}
      {tab === 'modules' && canAdminRead && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Optional Application Modules
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Enable or disable Dolibarr ERP functional modules organization-wide. Disabled modules hide immediately from workspace navigation.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-6">
            {modules.map((m) => (
              <div
                key={m.module_key}
                className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-zinc-500">{m.category}</span>
                    <StatusText status={m.enabled === 1 ? 'active' : 'inactive'} />
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {m.name}
                  </div>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{m.description}</p>
                </div>
                <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
                  <span className="font-mono text-[11px] text-zinc-400">{m.module_key}</span>
                  {m.locked === 1 ? (
                    <span className="text-[11px] font-medium text-zinc-500">Core Locked</span>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAdminWrite}
                      onClick={() => handleToggleModule(m)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                        m.enabled === 1
                          ? 'border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                          : 'bg-orange-700 text-white hover:bg-orange-800'
                      }`}
                    >
                      {m.enabled === 1 ? 'Disable' : 'Enable'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* INTEGRATIONS HUB TAB */}
      {tab === 'integrations' && canAdminRead && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                LDAP / Active Directory Connectivity
              </h3>
              <p className="text-xs text-zinc-500">
                Directory bind settings for enterprise user synchronization. Secrets are write-only.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-medium mb-1">LDAP Host</label>
                <input
                  type="text"
                  value={ldapCfg.host}
                  onChange={(e) => setLdapCfg({ ...ldapCfg, host: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Port</label>
                <input
                  type="number"
                  value={ldapCfg.port}
                  onChange={(e) => setLdapCfg({ ...ldapCfg, port: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Base DN</label>
              <input
                type="text"
                value={ldapCfg.baseDn}
                onChange={(e) => setLdapCfg({ ...ldapCfg, baseDn: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Bind DN</label>
                <input
                  type="text"
                  value={ldapCfg.bindDn}
                  onChange={(e) => setLdapCfg({ ...ldapCfg, bindDn: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Bind Secret {ldapCfg.hasBindSecret ? '(Configured)' : '(Not set)'}
                </label>
                <input
                  type="password"
                  value={ldapCfg.bindPassword}
                  onChange={(e) => setLdapCfg({ ...ldapCfg, bindPassword: e.target.value })}
                  placeholder="Enter to update"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={ldapCfg.enabled}
                  onChange={(e) => setLdapCfg({ ...ldapCfg, enabled: e.target.checked })}
                />
                <span>Enable LDAP Sync</span>
              </label>
              {canManageRoles && (
                <button
                  type="button"
                  onClick={() => handleSaveIntegration('ldap', ldapCfg, 'LDAP')}
                  className="px-3.5 py-1.5 rounded-lg bg-orange-700 text-white text-xs font-medium"
                >
                  Save LDAP
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Payment Platforms (Stripe, PayPal, Paybox)
              </h3>
              <p className="text-xs text-zinc-500">
                Enable customer portal online payment processors on validated invoices.
              </p>
            </div>
            <div className="space-y-2.5 text-xs">
              <label className="flex items-center justify-between p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                <span>Stripe Payments ({payCfg.stripeMode})</span>
                <input
                  type="checkbox"
                  checked={payCfg.stripeEnabled}
                  onChange={(e) => setPayCfg({ ...payCfg, stripeEnabled: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                <span>PayPal Express Checkout</span>
                <input
                  type="checkbox"
                  checked={payCfg.paypalEnabled}
                  onChange={(e) => setPayCfg({ ...payCfg, paypalEnabled: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                <span>Paybox / Verifone Gateway</span>
                <input
                  type="checkbox"
                  checked={payCfg.payboxEnabled}
                  onChange={(e) => setPayCfg({ ...payCfg, payboxEnabled: e.target.checked })}
                />
              </label>
            </div>
            <div className="flex justify-end">
              {canManageRoles && (
                <button
                  type="button"
                  onClick={() => handleSaveIntegration('payment_gateways', payCfg, 'Payment gateways')}
                  className="px-3.5 py-1.5 rounded-lg bg-orange-700 text-white text-xs font-medium"
                >
                  Save Gateways
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Click-to-Dial &amp; Inbound Email Collector
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Set the link protocol used when clicking phone numbers and configure the target mailbox for ingested support emails.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Dial URI Scheme</label>
                <select
                  value={dialCfg.scheme}
                  onChange={(e) => setDialCfg({ ...dialCfg, scheme: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                >
                  <option value="tel:">tel: (Standard Telephony)</option>
                  <option value="sip:">sip: (VoIP / Asterisk)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Collector IMAP Mailbox</label>
                <input
                  type="text"
                  value={collectorCfg.mailbox}
                  onChange={(e) => setCollectorCfg({ ...collectorCfg, mailbox: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              {canManageRoles && (
                <>
                  <button
                    type="button"
                    onClick={() => handleSaveIntegration('click_to_dial', dialCfg, 'Click-to-Dial')}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
                  >
                    Save Telephony
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveIntegration('email_collector', collectorCfg, 'Email Collector')}
                    className="px-3.5 py-1.5 rounded-lg bg-orange-700 text-white text-xs font-medium"
                  >
                    Save Collector
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Organization Social Platforms
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Store official company social links referenced on outbound customer communications and public documents.
              </p>
            </div>
            <div className="space-y-2.5">
              <input
                type="url"
                value={socialCfg.linkedin}
                onChange={(e) => setSocialCfg({ ...socialCfg, linkedin: e.target.value })}
                placeholder="LinkedIn https://..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="url"
                value={socialCfg.x}
                onChange={(e) => setSocialCfg({ ...socialCfg, x: e.target.value })}
                placeholder="X / Twitter https://..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
              <input
                type="url"
                value={socialCfg.github}
                onChange={(e) => setSocialCfg({ ...socialCfg, github: e.target.value })}
                placeholder="GitHub https://..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="flex justify-end">
              {canManageRoles && (
                <button
                  type="button"
                  onClick={() => handleSaveIntegration('social', socialCfg, 'Social platforms')}
                  className="px-3.5 py-1.5 rounded-lg bg-orange-700 text-white text-xs font-medium"
                >
                  Save Social Links
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SYSTEM AUDIT LOG TAB */}
      {tab === 'audit' && canAuditRead && (
        <SystemAuditLogView permissions={permissions} onNotify={onNotify} />
      )}

      {/* Create / Edit Team User Modal */}
      <Modal
        open={userModal}
        onClose={() => {
          setUserModal(false);
          setEditingUser(null);
        }}
        title={editingUser ? `Edit User · ${editingUser.username}` : 'Create Team User'}
        subtitle={
          editingUser
            ? 'Update user profile details, role assignment, or password.'
            : 'Provision an account with a specific RBAC role.'
        }
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Full Name
              </label>
              <input
                type="text"
                required
                value={uFullName}
                onChange={(e) => setUFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Username
              </label>
              <input
                type="text"
                required
                value={uUsername}
                onChange={(e) => setUUsername(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Email Address
            </label>
            <input
              type="email"
              required
              value={uEmail}
              onChange={(e) => setUEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                {editingUser ? 'New Password (Optional)' : 'Initial Password'}
              </label>
              <input
                type="password"
                required={!editingUser}
                minLength={policy?.min_password_length ?? 10}
                value={uPassword}
                placeholder={editingUser ? 'Leave blank to keep current password' : undefined}
                onChange={(e) => setUPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Assign Role
              </label>
              <select
                required
                disabled={editingUser?.id === currentUser.id}
                value={uRoleId}
                onChange={(e) => setURoleId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 disabled:opacity-60"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {editingUser && editingUser.id !== currentUser.id && (
            <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={uIsActive}
                onChange={(e) => setUIsActive(e.target.checked)}
                className="rounded border-zinc-300 text-orange-600"
              />
              <span>Account active (allow login)</span>
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setUserModal(false);
                setEditingUser(null);
              }}
              className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium"
            >
              {editingUser ? 'Save Changes' : 'Create User'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Role Modal */}
      <Modal
        open={roleModal}
        onClose={() => {
          setRoleModal(false);
          setEditingRole(null);
        }}
        title={editingRole ? `Edit Role · ${editingRole.name}` : 'New Custom RBAC Role'}
        subtitle={
          editingRole
            ? 'Update role name, description, or MFA enforcement policy.'
            : 'Create a role and configure its module permissions in the matrix.'
        }
      >
        <form onSubmit={handleSaveRole} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Role Name
            </label>
            <input
              type="text"
              required
              value={rName}
              onChange={(e) => setRName(e.target.value)}
              placeholder="e.g. Regional Auditor"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Description
            </label>
            <input
              type="text"
              value={rDesc}
              onChange={(e) => setRDesc(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={rMfa}
              onChange={(e) => setRMfa(e.target.checked)}
              className="rounded border-zinc-300 text-orange-600"
            />
            <span>Require TOTP MFA for users with this role</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setRoleModal(false);
                setEditingRole(null);
              }}
              className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-medium"
            >
              {editingRole ? 'Save Role' : 'Create Role'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Purge Whole Database Safeguard Modal */}
      <Modal
        open={purgeModalOpen}
        onClose={() => {
          if (!purgingDb) {
            setPurgeModalOpen(false);
            setPurgeConfirmInput('');
          }
        }}
        title="Purge Whole Database"
        subtitle="Irreversible cleanup of operational ERP business records."
      >
        <form onSubmit={handleConfirmPurgeDatabase} className="space-y-4">
          <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200 space-y-2">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>All operational data will be permanently erased.</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              This clears CRM companies &amp; contacts, products &amp; stock, sales/purchase orders, invoices, journal entries, bank accounts, employees, projects, manufacturing, tickets, and CRM web forms, and resets GL balances to zero.
            </p>
            <div className="pt-1">
              <button
                type="button"
                disabled={downloadingFormat !== null}
                onClick={() => handleDownloadBackup('json')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-zinc-900 text-red-800 dark:text-red-200 text-[11px] font-medium hover:bg-red-50 dark:hover:bg-zinc-800"
              >
                <FileJson className="w-3.5 h-3.5" />
                <span>
                  {downloadingFormat === 'json' ? 'Exporting Backup...' : 'Download JSON Backup First'}
                </span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={purgeIncludeAudit}
                onChange={(e) => setPurgeIncludeAudit(e.target.checked)}
                className="rounded border-zinc-300 text-red-600"
              />
              <span>Also clear existing System Audit Logs (records a fresh purge event afterward)</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={purgeIncludeUsers}
                onChange={(e) => setPurgeIncludeUsers(e.target.checked)}
                className="rounded border-zinc-300 text-red-600"
              />
              <span>Also remove other user accounts (keeps your active admin session logged in)</span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Type <span className="font-mono font-bold text-red-600 dark:text-red-400">PURGE DATABASE</span> to confirm
            </label>
            <input
              type="text"
              required
              autoComplete="off"
              value={purgeConfirmInput}
              onChange={(e) => setPurgeConfirmInput(e.target.value)}
              placeholder="PURGE DATABASE"
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={purgingDb}
              onClick={() => {
                setPurgeModalOpen(false);
                setPurgeConfirmInput('');
              }}
              className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={purgingDb || purgeConfirmInput.trim() !== 'PURGE DATABASE'}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              {purgingDb ? 'Purging Database...' : 'Confirm Purge Database'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        itemLabel={deleteTarget?.label ?? ''}
        warning={deleteTarget?.warning}
        loading={deleting}
        error={deleteError}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteError('');
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
