import { createPasswordGate } from "./passwordgate";

/**
 * Login page and cookie session for /admin, the same form as the dev site's
 * gate. The login page sits at /admin/login so Cloudflare Access's /admin
 * rules cover it too. The cookie is scoped to /admin and signed with
 * ADMIN_PASSWORD under its own label, so it never opens the dev site and a
 * dev-site cookie never opens /admin. Basic auth is still accepted for curl.
 */
export const ADMIN_LOGIN_PATH = "/admin/login";

export const adminGate = createPasswordGate({
  loginPath: ADMIN_LOGIN_PATH,
  cookieName: "admin_gate",
  cookiePath: "/admin",
  cookieLabel: "admin-gate-v1",
  defaultNext: "/admin",
  pageTitle: "Admin login",
  heading: "Admin",
  subtitle: "請輸入管理密碼。 Enter the admin password to continue.",
  notConfiguredMessage: "Admin password is not configured.",
});
