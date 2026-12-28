import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import {
  authorizationUrl,
  createOAuthState,
  isOAuthProvider,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_MAX_AGE_SECONDS,
  OAUTH_STATE_PATH,
  oauthConfig,
} from "@/lib/auth/oauth";
import { secureCookies } from "@/lib/auth/session";
import { paidTierFromParam } from "@/lib/plans";

/**
 * Starts a login with Google, Microsoft, GitHub or Kakao: remembers a fresh `state` in a cookie and
 * sends the visitor to the provider. `?plan=pro` rides along in the cookie so
 * the visitor ends up at checkout afterwards. 404 for a provider that is not
 * configured.
 */
export async function GET(request: NextRequest, context: RouteContext<"/api/auth/oauth/[provider]">): Promise<Response> {
  const { provider } = await context.params;
  const config = isOAuthProvider(provider) ? oauthConfig(provider) : null;
  if (!config) return new Response("Not found", { status: 404 });

  const { state, cookieValue } = createOAuthState(config.provider, paidTierFromParam(request.nextUrl.searchParams.get("plan")));
  (await cookies()).set(OAUTH_STATE_COOKIE, cookieValue, {
    httpOnly: true,
    // Lax, not Strict: the cookie has to come back on the provider's redirect to the callback.
    sameSite: "lax",
    secure: secureCookies(),
    path: OAUTH_STATE_PATH,
    maxAge: OAUTH_STATE_MAX_AGE_SECONDS,
  });
  return NextResponse.redirect(authorizationUrl(config, state));
}
