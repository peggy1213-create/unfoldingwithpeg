// Build and publish the dev site (env.staging in wrangler.jsonc).
import { execSync } from "node:child_process";

const env = {
  ...process.env,
  CLOUDFLARE_ENV: "staging",
  // Cloudflare's published always-pass Turnstile test site key: the live
  // widget only works on studiounfolding.cc.
  PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  // The resources section is off in production (src/utils/flags.ts).
  PUBLIC_RESOURCES: "1",
  // So emailed report and confirmation links open the dev site.
  PUBLIC_SITE_ORIGIN: "https://dev.studiounfolding.cc",
};
const run = (command) => execSync(command, { stdio: "inherit", env });

run("npm run build");
run("npx wrangler deploy");
