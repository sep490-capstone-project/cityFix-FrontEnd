import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { SettingsTab } from '../admin/AdminSettings';
import { getAccessToken, decodeJwt } from '../services';

interface AppState {
  currentPage: 'dashboard' | 'tickets' | 'other-tickets' | 'ticket-detail' | 'analytics' | 'users' | 'settings' | 'steps' | 'workflows' | 'jurisdiction-zones' | 'ai-prompts';
  selectedTicketId: string | null;
  settingsTab: SettingsTab;
  userEmail: string;
  userRole: 'STAFF' | 'MANAGER' | 'ADMIN';
  userId: string;
}

function resolveInitialUserFromToken(): Pick<AppState, 'userEmail' | 'userRole' | 'userId'> {
  try {
    const token = getAccessToken();
    if (!token) return { userEmail: '', userRole: 'ADMIN', userId: '' };
    const decoded = decodeJwt(token);
    if (!decoded) return { userEmail: '', userRole: 'ADMIN', userId: '' };
    const email = decoded.sub || decoded.email || '';
    const roleCandidate =
      decoded.role ||
      (Array.isArray(decoded.roles) ? decoded.roles[0] : decoded.roles) ||
      decoded.roleName ||
      (Array.isArray(decoded.authorities) ? decoded.authorities[0] : decoded.authorities) ||
      decoded['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] ||
      decoded.scope ||
      '';
    const rawRole = String(roleCandidate).toUpperCase();
    const userRole: AppState['userRole'] = rawRole.includes('MANAGER')
      ? 'MANAGER'
      : rawRole.includes('STAFF')
      ? 'STAFF'
      : 'ADMIN';
    const userId = decoded.userId || decoded.sub || '';
    return { userEmail: email, userRole, userId };
  } catch {
    return { userEmail: '', userRole: 'ADMIN', userId: '' };
  }
}

const initialUser = resolveInitialUserFromToken();

const initialState: AppState = {
  currentPage: 'dashboard',
  selectedTicketId: null,
  settingsTab: 'categories',
  userEmail: initialUser.userEmail,
  userRole: initialUser.userRole,
  userId: initialUser.userId,
};

export const appSlice = createSlice({
  name: 'app',
  initialState,
  reducers: {
    setCurrentPage: (
      state,
      action: PayloadAction<{ page: AppState['currentPage']; id?: string }>
    ) => {
      state.currentPage = action.payload.page;
      if (action.payload.id) {
        state.selectedTicketId = action.payload.id;
      }
    },
    setSettingsTab: (state, action: PayloadAction<SettingsTab>) => {
      state.settingsTab = action.payload;
    },
    setUserInfo: (
      state,
      action: PayloadAction<{ email: string; role: 'STAFF' | 'MANAGER' | 'ADMIN'; userId: string }>
    ) => {
      state.userEmail = action.payload.email;
      state.userRole = action.payload.role;
      state.userId = action.payload.userId;
    },
    resetUser: (state) => {
      state.userEmail = '';
      state.userRole = 'ADMIN';
      state.userId = '';
      state.currentPage = 'dashboard';
      state.selectedTicketId = null;
    },
  },
});

export const { setCurrentPage, setSettingsTab, setUserInfo, resetUser } = appSlice.actions;
export default appSlice.reducer;
