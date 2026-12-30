import type { MessageKey } from "@/lib/i18n/dictionaries";

/** Where the dashboard's "Contact us" dialog sends people. */
export const SUPPORT_EMAIL = "support@aiautodeck.com";

/** The dashboard screens that have their own quick-help tips. */
export const HELP_CONTEXTS = ["projects", "newProject", "project", "settings", "billing", "guide"] as const;
export type HelpContext = (typeof HELP_CONTEXTS)[number];

/** Which screen a dashboard path belongs to. Unknown paths fall back to the project list. */
export function helpContext(pathname: string): HelpContext {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, "");
  if (path === "/dashboard/projects/new") return "newProject";
  if (/^\/dashboard\/projects\/[^/]+$/.test(path)) return "project";
  if (path.startsWith("/dashboard/settings")) return "settings";
  if (path.startsWith("/dashboard/billing")) return "billing";
  if (path.startsWith("/dashboard/guide")) return "guide";
  return "projects";
}

/** The three tips shown for a screen, in order. */
export function helpTipKeys(context: HelpContext): MessageKey[] {
  return [`help.${context}.tip.1`, `help.${context}.tip.2`, `help.${context}.tip.3`];
}
