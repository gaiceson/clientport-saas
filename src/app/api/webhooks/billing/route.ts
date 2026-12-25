import { getDb } from "@/db";
import { normalizeBillingEvent } from "@/lib/billing/events";
import { detectProvider, verifyWebhook, WEBHOOK_SECRET_ENV } from "@/lib/billing/signature";
import { MAX_WEBHOOK_BODY_BYTES, readTextBody } from "@/lib/http";
import { applyBillingEvent } from "@/lib/services/billing";

/**
 * One endpoint for Stripe, Polar and Creem subscription webhooks.
 *
 * The provider is taken from `?provider=` or inferred from its signature
 * header. Nothing is read from the payload until the signature checks out.
 */
export async function POST(request: Request): Promise<Response> {
  // The signature covers the exact bytes sent, so read the raw body before any parsing.
  // The endpoint is public and unauthenticated until that check, hence the size cap.
  const body = await readTextBody(request, MAX_WEBHOOK_BODY_BYTES);
  if (body === null) return Response.json({ error: "payload_too_large" }, { status: 413 });
  const provider = detectProvider(request.headers, new URL(request.url).searchParams.get("provider"));
  if (!provider) return Response.json({ error: "unknown_provider" }, { status: 400 });

  const secret = process.env[WEBHOOK_SECRET_ENV[provider]];
  if (!secret) {
    // Fail closed: without a secret there is no way to tell a real event from a forged one.
    console.error(`[billing] ${WEBHOOK_SECRET_ENV[provider]} is not set; rejecting ${provider} webhook`);
    return Response.json({ error: "provider_not_configured" }, { status: 503 });
  }

  const verification = verifyWebhook(provider, body, request.headers, secret);
  if (!verification.ok) {
    console.warn(`[billing] rejected ${provider} webhook: ${verification.reason}`);
    return Response.json({ error: "invalid_signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const event = normalizeBillingEvent(provider, payload, { deliveryId: request.headers.get("webhook-id") });
  if (!event) return Response.json({ error: "unrecognized_event" }, { status: 400 });

  const result = await applyBillingEvent(await getDb(), event);
  if (result.status === "unmatched") {
    console.warn(`[billing] ${provider} event ${event.eventId} (${event.type}) could not be matched: ${result.reason}`);
  }
  // 200 for everything that was understood, including duplicates and ignored
  // event types, so the provider does not keep retrying them.
  return Response.json({ received: true, ...result });
}
