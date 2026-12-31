import { createPasswordGate } from "./passwordgate";

/**
 * Login page and cookie session for the dev site's password gate. The
 * mechanics live in passwordgate.ts; changing SITE_PASSWORD logs everyone out.
 */
export const devGate = createPasswordGate({
  loginPath: "/__login",
  cookieName: "dev_gate",
  cookiePath: "/",
  cookieLabel: "dev-site-gate-v1",
  defaultNext: "/",
  pageTitle: "Dev site login",
  heading: "Dev site",
  subtitle: "這是測試網站，請輸入密碼。 Enter the password to continue.",
  notConfiguredMessage: "Dev site password is not set.",
});
