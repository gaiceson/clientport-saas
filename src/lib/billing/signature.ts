import { createHmac, timingSafeEqual } from "node:crypto";
import type { BillingProvider } from "@/db/schema";

/**
 * Webhook signature checks for the three supported billing providers.
 *
 * These follow each provider's published scheme but have only been exercised
 * against locally generated signatures. Send a real test event from each
 * provider's dashboard before relying on them in production.
 */

/** Reject signed timestamps further than this from now, to limit replay of captured requests. */
export const TIMESTAMP_TOLERANCE_SECONDS = 5 * 60;

export type HeaderReader = { get(name: string): string | null };

export type VerifyResult = { ok: true } | { ok: false; reason: string };

function hmac(key: string | Buffer, payload: string): Buffer {
  return createHmac("sha256", key).update(payload, "utf8").digest();
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

function withinTolerance(timestampSeconds: number, nowMs: number): boolean {
  return Number.isFinite(timestampSeconds) && Math.abs(nowMs / 1000 - timestampSeconds) <= TIMESTAMP_TOLERANCE_SECONDS;
}

/** Stripe: `Stripe-Signature: t=<unix>,v1=<hex>`, HMAC-SHA256 over `<t>.<body>`. */
export function verifyStripeSignature(body: string, header: string | null, secret: string, nowMs = Date.now()): VerifyResult {
  if (!header) return { ok: false, reason: "missing stripe-signature header" };
  const parts = header.split(",").map((part) => part.trim().split("="));
  const timestamp = parts.find(([key]) => key === "t")?.[1];
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
  if (!timestamp || signatures.length === 0) return { ok: false, reason: "malformed stripe-signature header" };
  if (!withinTolerance(Number(timestamp), nowMs)) return { ok: false, reason: "timestamp outside tolerance" };

  const expected = hmac(secret, `${timestamp}.${body}`);
  const matches = signatures.some((signature) => safeEqual(expected, Buffer.from(signature, "hex")));
  return matches ? { ok: true } : { ok: false, reason: "signature mismatch" };
}

/**
 * Polar: Standard Webhooks. `webhook-signature: v1,<base64>` over `<id>.<timestamp>.<body>`.
 *
 * The HMAC key depends on when the endpoint secret was generated: newer secrets
 * are spec-compliant (base64 after the `whsec_` prefix), older ones use the
 * UTF-8 bytes of the whole secret string. Both are tried, as Polar's SDKs do.
 */
export function verifyPolarSignature(body: string, headers: HeaderReader, secret: string, nowMs = Date.now()): VerifyResult {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const signatureHeader = headers.get("webhook-signature");
  if (!id || !timestamp || !signatureHeader) return { ok: false, reason: "missing webhook-* headers" };
  if (!withinTolerance(Number(timestamp), nowMs)) return { ok: false, reason: "timestamp outside tolerance" };

  const signed = `${id}.${timestamp}.${body}`;
  const keys = [Buffer.from(secret.replace(/^whsec_/, ""), "base64"), Buffer.from(secret, "utf8")];
  const candidates = signatureHeader
    .split(" ")
    .filter((entry) => entry.startsWith("v1,"))
    .map((entry) => Buffer.from(entry.slice(3), "base64"));

  const matches = keys.some((key) => {
    if (key.length === 0) return false;
    const expected = hmac(key, signed);
    return candidates.some((candidate) => safeEqual(expected, candidate));
  });
  return matches ? { ok: true } : { ok: false, reason: "signature mismatch" };
}

/** Creem: `creem-signature: <hex>`, HMAC-SHA256 over the raw body. No timestamp is signed. */
export function verifyCreemSignature(body: string, header: string | null, secret: string): VerifyResult {
  if (!header) return { ok: false, reason: "missing creem-signature header" };
  const matches = safeEqual(hmac(secret, body), Buffer.from(header.trim(), "hex"));
  return matches ? { ok: true } : { ok: false, reason: "signature mismatch" };
}

/** `?provider=` wins; otherwise the provider is inferred from which signature header is present. */
export function detectProvider(headers: HeaderReader, explicit?: string | null): BillingProvider | null {
  if (explicit === "stripe" || explicit === "polar" || explicit === "creem") return explicit;
  if (headers.get("stripe-signature")) return "stripe";
  if (headers.get("creem-signature")) return "creem";
  if (headers.get("webhook-signature")) return "polar";
  return null;
}

export const WEBHOOK_SECRET_ENV: Record<BillingProvider, string> = {
  stripe: "STRIPE_WEBHOOK_SECRET",
  polar: "POLAR_WEBHOOK_SECRET",
  creem: "CREEM_WEBHOOK_SECRET",
};

export function verifyWebhook(
  provider: BillingProvider,
  body: string,
  headers: HeaderReader,
  secret: string,
  nowMs = Date.now(),
): VerifyResult {
  if (provider === "stripe") return verifyStripeSignature(body, headers.get("stripe-signature"), secret, nowMs);
  if (provider === "polar") return verifyPolarSignature(body, headers, secret, nowMs);
  return verifyCreemSignature(body, headers.get("creem-signature"), secret);
}

/** Signing helpers, used by tests and for sending yourself a local test event. */
export const sign = {
  stripe(body: string, secret: string, timestampSeconds = Math.floor(Date.now() / 1000)): string {
    return `t=${timestampSeconds},v1=${hmac(secret, `${timestampSeconds}.${body}`).toString("hex")}`;
  },
  polar(body: string, secret: string, id: string, timestampSeconds = Math.floor(Date.now() / 1000)) {
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    return {
      "webhook-id": id,
      "webhook-timestamp": String(timestampSeconds),
      "webhook-signature": `v1,${hmac(key, `${id}.${timestampSeconds}.${body}`).toString("base64")}`,
    };
  },
  creem(body: string, secret: string): string {
    return hmac(secret, body).toString("hex");
  },
};
