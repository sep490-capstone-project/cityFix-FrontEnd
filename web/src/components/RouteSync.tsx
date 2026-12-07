import { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getDefaultPathForRole, isValidPathForRole, UserRole } from '../utils/routes';

/**
 * Single-direction route guard:
 * - Never fights browser Back / Forward on valid routes for the current auth state & role.
 * - Only normalizes invalid/unauthorized URLs via `replace: true` (e.g. `/` -> role dashboard,
 *   unauthenticated protected URL -> `/login`, authenticated `/login` -> role dashboard).
 */
export default function RouteSync({
  isAuthenticated,
  userRole,
}: {
  isAuthenticated: boolean;
  userRole: UserRole;
}) {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const path = location.pathname;

    if (!isAuthenticated) {
      if (path !== '/login' && path !== '/register') {
        navigate('/login', { replace: true });
      }
      return;
    }

    // Authenticated: redirect auth/root/invalid paths to the current role's home path
    if (path === '/' || path === '/login' || path === '/register' || !isValidPathForRole(path, userRole)) {
      const target = getDefaultPathForRole(userRole);
      if (path !== target) {
        navigate(target, { replace: true });
      }
    }
  }, [isAuthenticated, userRole, location.pathname, navigate]);

  return null;
}
