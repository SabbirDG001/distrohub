import Keycloak from 'keycloak-js';

export type Role = 'super_admin' | 'warehouse_manager' | 'dealer' | 'delivery';

export const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL ?? 'http://localhost:8080',
  realm: 'distrohub',
  clientId: 'distrohub-frontend',
});

/** Sends the browser to Keycloak (Authorization Code + PKCE) unless it is already signed in. */
export const login = () => keycloak.init({ onLoad: 'login-required', pkceMethod: 'S256', checkLoginIframe: false });

export const logout = () => keycloak.logout({ redirectUri: `${window.location.origin}/` });

/** For display only: the backend checks the roles in the token on every request. */
export function currentUser() {
  const t = keycloak.tokenParsed!;
  return {
    name: t.preferred_username as string,
    roles: (t.realm_access?.roles ?? []) as string[],
    dealerId: (t.dealer_id ?? null) as number | null,
  };
}

export const hasRole = (...roles: Role[]) => roles.some((r) => currentUser().roles.includes(r));
