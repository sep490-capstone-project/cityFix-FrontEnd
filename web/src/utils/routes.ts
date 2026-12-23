import type { SettingsTab } from '../admin/AdminSettings';

export type UserRole = 'STAFF' | 'MANAGER' | 'ADMIN';

export type AdminPage =
  | 'dashboard'
  | 'tickets'
  | 'other-tickets'
  | 'ticket-detail'
  | 'analytics'
  | 'users'
  | 'settings'
  | 'steps'
  | 'workflows'
  | 'jurisdiction-zones'
  | 'ai-prompts';

export type ManagerPage =
  | 'dashboard'
  | 'tickets'
  | 'ticket-detail'
  | 'dispatch'
  | 'staff'
  | 'profile';

export type StaffPage = 'dashboard' | 'tickets' | 'ticket-detail' | 'profile';

const VALID_ADMIN_PAGES: readonly AdminPage[] = [
  'dashboard',
  'tickets',
  'other-tickets',
  'ticket-detail',
  'analytics',
  'users',
  'settings',
  'steps',
  'workflows',
  'jurisdiction-zones',
  'ai-prompts',
];

const VALID_SETTINGS_TABS: readonly SettingsTab[] = [
  'categories',
  'subcategories',
  'specialties',
  'departments',
  'routing',
];

const VALID_MANAGER_PAGES: readonly ManagerPage[] = [
  'dashboard',
  'tickets',
  'ticket-detail',
  'dispatch',
  'staff',
  'profile',
];

const VALID_STAFF_PAGES: readonly StaffPage[] = [
  'dashboard',
  'tickets',
  'ticket-detail',
  'profile',
];

function safeDecode(segment?: string): string {
  if (!segment) return '';
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function getDefaultPathForRole(role: UserRole): string {
  if (role === 'MANAGER') return '/manager/dashboard';
  if (role === 'STAFF') return '/staff/dashboard';
  return '/dashboard';
}

export function buildAdminPath(
  page: AdminPage,
  options?: { ticketId?: string; settingsTab?: SettingsTab }
): string {
  if (page === 'ticket-detail' && options?.ticketId) {
    return `/ticket-detail/${encodeURIComponent(options.ticketId)}`;
  }
  if (page === 'settings') {
    const tab = options?.settingsTab && VALID_SETTINGS_TABS.includes(options.settingsTab)
      ? options.settingsTab
      : 'categories';
    return `/settings/${tab}`;
  }
  return `/${page}`;
}

export function parseAdminPath(pathname: string): {
  page: AdminPage;
  ticketId: string | null;
  settingsTab: SettingsTab;
  isValid: boolean;
} {
  const parts = pathname.split('/').filter(Boolean);
  const first = parts[0] as AdminPage | undefined;
  const second = parts[1];

  if (!first || !VALID_ADMIN_PAGES.includes(first)) {
    return {
      page: 'dashboard',
      ticketId: null,
      settingsTab: 'categories',
      isValid: false,
    };
  }

  if (first === 'ticket-detail') {
    const id = safeDecode(second);
    if (!id) {
      return {
        page: 'tickets',
        ticketId: null,
        settingsTab: 'categories',
        isValid: false,
      };
    }
    return {
      page: 'ticket-detail',
      ticketId: id,
      settingsTab: 'categories',
      isValid: true,
    };
  }

  if (first === 'settings') {
    if (!second) {
      return {
        page: 'settings',
        ticketId: null,
        settingsTab: 'categories',
        isValid: true,
      };
    }
    const isTabValid = VALID_SETTINGS_TABS.includes(second as SettingsTab);
    return {
      page: 'settings',
      ticketId: null,
      settingsTab: isTabValid ? (second as SettingsTab) : 'categories',
      isValid: isTabValid,
    };
  }

  return {
    page: first,
    ticketId: null,
    settingsTab: 'categories',
    isValid: parts.length === 1,
  };
}

export function buildManagerPath(page: ManagerPage, ticketId?: string): string {
  if (page === 'ticket-detail' && ticketId) {
    return `/manager/ticket-detail/${encodeURIComponent(ticketId)}`;
  }
  return `/manager/${page}`;
}

export function parseManagerPath(pathname: string): {
  page: ManagerPage;
  ticketId: string | null;
  isValid: boolean;
} {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'manager') {
    return { page: 'dashboard', ticketId: null, isValid: false };
  }

  const sub = parts[1] as ManagerPage | undefined;
  const third = parts[2];

  if (!sub || !VALID_MANAGER_PAGES.includes(sub)) {
    return { page: 'dashboard', ticketId: null, isValid: false };
  }

  if (sub === 'ticket-detail') {
    const id = safeDecode(third);
    if (!id) {
      return { page: 'tickets', ticketId: null, isValid: false };
    }
    return { page: 'ticket-detail', ticketId: id, isValid: true };
  }

  return { page: sub, ticketId: null, isValid: parts.length === 2 };
}

export function buildStaffPath(page: StaffPage, ticketId?: string): string {
  if (page === 'ticket-detail' && ticketId) {
    return `/staff/ticket-detail/${encodeURIComponent(ticketId)}`;
  }
  return `/staff/${page}`;
}

export function parseStaffPath(pathname: string): {
  page: StaffPage;
  ticketId: string | null;
  isValid: boolean;
} {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'staff') {
    return { page: 'dashboard', ticketId: null, isValid: false };
  }

  const sub = parts[1] as StaffPage | undefined;
  const third = parts[2];

  if (!sub || !VALID_STAFF_PAGES.includes(sub)) {
    return { page: 'dashboard', ticketId: null, isValid: false };
  }

  if (sub === 'ticket-detail') {
    const id = safeDecode(third);
    if (!id) {
      return { page: 'tickets', ticketId: null, isValid: false };
    }
    return { page: 'ticket-detail', ticketId: id, isValid: true };
  }

  return { page: sub, ticketId: null, isValid: parts.length === 2 };
}

export function isValidPathForRole(pathname: string, role: UserRole): boolean {
  if (role === 'MANAGER') return parseManagerPath(pathname).isValid;
  if (role === 'STAFF') return parseStaffPath(pathname).isValid;
  return parseAdminPath(pathname).isValid;
}
