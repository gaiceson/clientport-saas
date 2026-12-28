import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { isOAuthProvider, OAUTH_STATE_COOKIE, OAUTH_STATE_PATH, oauthConfig } from "@/lib/auth/oauth";
import { getBaseUrl, startSession } from "@/lib/auth/session";
import { getI18n } from "@/lib/i18n/server";
import { postAuthPath } from "@/lib/plans";
import { clientIp } from "@/lib/rate-limit";
import { completeOAuthCallback } from "@/lib/services/oauth-login";

/**
 * Where Google or Kakao sends the visitor back. On success the visitor is
 * signed in and goes to the dashboard, or to checkout when they came for a paid
 * plan. Every failure goes back to the login page with a reason it can show.
 */
export async function GET(request: NextRequest, context: RouteContext<"/api/auth/oauth/[provider]/callback">): Promise<Response> {
  const { provider } = await context.params;
  const config = isOAuthProvider(provider) ? oauthConfig(provider) : null;
  if (!config) return new Response("Not found", { status: 404 });

  const store = await cookies();
  const stateCookie = store.get(OAUTH_STATE_COOKIE)?.value;
  // One attempt per state, whatever happens next.
  store.delete({ name: OAUTH_STATE_COOKIE, path: OAUTH_STATE_PATH });

  const { t } = await getI18n();
  const result = await completeOAuthCallback(await getDb(), {
    config,
    query: request.nextUrl.searchParams,
    stateCookie,
    ip: clientIp(request.headers),
    agencyName: (name) => t("auth.oauth.defaultAgency", { name }),
  });

  // Redirects are built from APP_URL: behind a proxy, request.url can carry an internal host.
  const base = await getBaseUrl();
  if (!result.ok) {
    const login = new URL("/login", base);
    login.searchParams.set("error", result.code);
    for (const [key, value] of Object.entries(result.detail)) login.searchParams.set(key, String(value));
    if (result.plan) login.searchParams.set("plan", result.plan);
    return NextResponse.redirect(login);
  }
  await startSession(result.user.id);
  return NextResponse.redirect(new URL(postAuthPath(result.plan), base));
}
