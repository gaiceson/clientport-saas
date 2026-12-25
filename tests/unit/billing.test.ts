import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { agencies, billingEvents } from "@/db/schema";
import { checkoutUrl, resolveCheckoutProvider } from "@/lib/billing/checkout";
import { normalizeBillingEvent, tierForProduct } from "@/lib/billing/events";
import { billingPortalUrl } from "@/lib/env";
import {
  detectProvider,
  sign,
  verifyCreemSignature,
  verifyPolarSignature,
  verifyStripeSignature,
  verifyWebhook,
} from "@/lib/billing/signature";
import { applyBillingEvent } from "@/lib/services/billing";
import { newAccount, setup } from "./helpers";

const NOW_MS = Date.parse("2026-06-15T12:00:00Z");
const NOW_S = Math.floor(NOW_MS / 1000);
const headersOf = (values: Record<string, string>) => new Headers(values);

describe("stripe signature", () => {
  const secret = "whsec_test_stripe";
  const body = JSON.stringify({ id: "evt_1", type: "customer.subscription.updated" });

  it("accepts a correctly signed payload", () => {
    expect(verifyStripeSignature(body, sign.stripe(body, secret, NOW_S), secret, NOW_MS)).toEqual({ ok: true });
  });

  it("matches the documented construction: hex HMAC-SHA256 of `t.body`", () => {
    const expected = createHmac("sha256", secret).update(`${NOW_S}.${body}`).digest("hex");
    expect(sign.stripe(body, secret, NOW_S)).toBe(`t=${NOW_S},v1=${expected}`);
  });

  it("rejects a tampered body", () => {
    const header = sign.stripe(body, secret, NOW_S);
    expect(verifyStripeSignature(body.replace("evt_1", "evt_2"), header, secret, NOW_MS).ok).toBe(false);
  });

  it("rejects the wrong secret", () => {
    expect(verifyStripeSignature(body, sign.stripe(body, "other", NOW_S), secret, NOW_MS).ok).toBe(false);
  });

  it("rejects a replayed request outside the 5 minute window", () => {
    const stale = sign.stripe(body, secret, NOW_S - 301);
    expect(verifyStripeSignature(body, stale, secret, NOW_MS)).toEqual({ ok: false, reason: "timestamp outside tolerance" });
  });

  it("rejects missing and malformed headers", () => {
    expect(verifyStripeSignature(body, null, secret, NOW_MS).ok).toBe(false);
    expect(verifyStripeSignature(body, "garbage", secret, NOW_MS).ok).toBe(false);
    expect(verifyStripeSignature(body, `t=${NOW_S},v1=nothex`, secret, NOW_MS).ok).toBe(false);
  });

  it("accepts when any of several v1 signatures matches (secret rotation)", () => {
    const good = sign.stripe(body, secret, NOW_S).split(",v1=")[1];
    expect(verifyStripeSignature(body, `t=${NOW_S},v1=${"0".repeat(64)},v1=${good}`, secret, NOW_MS).ok).toBe(true);
  });
});

describe("polar signature (Standard Webhooks)", () => {
  const body = JSON.stringify({ type: "subscription.active", data: { id: "sub_1" } });

  it("accepts a spec-compliant secret (base64 key after whsec_)", () => {
    const secret = `whsec_${Buffer.from("polar-signing-key-32-bytes-long!!").toString("base64")}`;
    const headers = headersOf(sign.polar(body, secret, "msg_1", NOW_S));
    expect(verifyPolarSignature(body, headers, secret, NOW_MS)).toEqual({ ok: true });
  });

  it("accepts a legacy secret whose key is the raw secret string", () => {
    const secret = "polar_whs_legacy_secret";
    const signature = createHmac("sha256", Buffer.from(secret, "utf8")).update(`msg_2.${NOW_S}.${body}`).digest("base64");
    const headers = headersOf({ "webhook-id": "msg_2", "webhook-timestamp": String(NOW_S), "webhook-signature": `v1,${signature}` });
    expect(verifyPolarSignature(body, headers, secret, NOW_MS)).toEqual({ ok: true });
  });

  it("rejects a tampered body, a changed id and a stale timestamp", () => {
    const secret = `whsec_${Buffer.from("another-signing-key").toString("base64")}`;
    const signed = sign.polar(body, secret, "msg_3", NOW_S);
    expect(verifyPolarSignature(`${body} `, headersOf(signed), secret, NOW_MS).ok).toBe(false);
    expect(verifyPolarSignature(body, headersOf({ ...signed, "webhook-id": "msg_4" }), secret, NOW_MS).ok).toBe(false);
    expect(verifyPolarSignature(body, headersOf(sign.polar(body, secret, "msg_3", NOW_S - 3600)), secret, NOW_MS).ok).toBe(false);
  });

  it("rejects when headers are missing", () => {
    expect(verifyPolarSignature(body, headersOf({}), "whsec_abc", NOW_MS).ok).toBe(false);
  });
});

describe("creem signature", () => {
  const secret = "creem_secret";
  const body = JSON.stringify({ id: "evt_c1", eventType: "subscription.active" });

  it("accepts the hex HMAC-SHA256 of the raw body", () => {
    expect(sign.creem(body, secret)).toBe(createHmac("sha256", secret).update(body).digest("hex"));
    expect(verifyCreemSignature(body, sign.creem(body, secret), secret)).toEqual({ ok: true });
  });

  it("rejects a tampered body, wrong secret and missing header", () => {
    expect(verifyCreemSignature(`${body}x`, sign.creem(body, secret), secret).ok).toBe(false);
    expect(verifyCreemSignature(body, sign.creem(body, "wrong"), secret).ok).toBe(false);
    expect(verifyCreemSignature(body, null, secret).ok).toBe(false);
  });
});

describe("provider detection", () => {
  it("infers the provider from the signature header", () => {
    expect(detectProvider(headersOf({ "stripe-signature": "x" }))).toBe("stripe");
    expect(detectProvider(headersOf({ "creem-signature": "x" }))).toBe("creem");
    expect(detectProvider(headersOf({ "webhook-signature": "x" }))).toBe("polar");
    expect(detectProvider(headersOf({}))).toBeNull();
  });

  it("lets ?provider= override, ignoring unknown values", () => {
    expect(detectProvider(headersOf({ "stripe-signature": "x" }), "polar")).toBe("polar");
    expect(detectProvider(headersOf({ "stripe-signature": "x" }), "paypal")).toBe("stripe");
  });

  it("dispatches verification per provider", () => {
    const body = "{}";
    expect(verifyWebhook("stripe", body, headersOf({ "stripe-signature": sign.stripe(body, "s", NOW_S) }), "s", NOW_MS).ok).toBe(true);
    expect(verifyWebhook("creem", body, headersOf({ "creem-signature": sign.creem(body, "s") }), "s", NOW_MS).ok).toBe(true);
    expect(verifyWebhook("creem", body, headersOf({ "stripe-signature": sign.stripe(body, "s", NOW_S) }), "s", NOW_MS).ok).toBe(false);
  });
});

describe("event normalisation", () => {
  const env = {
    STRIPE_PRICE_PRO: "price_pro",
    STRIPE_PRICE_AGENCY: "price_agency",
    POLAR_PRODUCT_PRO: "polar_pro",
    POLAR_PRODUCT_AGENCY: "polar_agency",
    CREEM_PRODUCT_PRO: "prod_pro",
    CREEM_PRODUCT_AGENCY: "prod_agency",
  };

  it("maps configured product ids to plans", () => {
    expect(tierForProduct("stripe", "price_pro", env)).toBe("pro");
    expect(tierForProduct("polar", "polar_agency", env)).toBe("agency");
    expect(tierForProduct("creem", "unknown", env)).toBeNull();
    expect(tierForProduct("stripe", "price_pro", {})).toBeNull();
  });

  it("stripe: subscription update with a known price activates that plan", () => {
    const event = normalizeBillingEvent(
      "stripe",
      {
        id: "evt_1",
        type: "customer.subscription.updated",
        data: { object: { id: "sub_1", customer: "cus_1", status: "active", metadata: { agency_id: "a1" }, items: { data: [{ price: { id: "price_agency" } }] } } },
      },
      { env },
    );
    expect(event).toMatchObject({ action: "activate", planTier: "agency", agencyId: "a1", customerId: "cus_1", subscriptionId: "sub_1" });
  });

  it("stripe: checkout session carries the agency through client_reference_id", () => {
    const event = normalizeBillingEvent(
      "stripe",
      { id: "evt_2", type: "checkout.session.completed", data: { object: { mode: "subscription", client_reference_id: "a1", customer: "cus_1", subscription: "sub_1" } } },
      { env },
    );
    expect(event).toMatchObject({ action: "activate", agencyId: "a1", planTier: null, subscriptionId: "sub_1" });
  });

  it("stripe: deleted subscription cancels; past_due is left alone", () => {
    const object = { id: "sub_1", customer: "cus_1", status: "past_due", metadata: {}, items: { data: [] } };
    expect(normalizeBillingEvent("stripe", { id: "e", type: "customer.subscription.deleted", data: { object } }, { env })?.action).toBe("cancel");
    expect(normalizeBillingEvent("stripe", { id: "e", type: "customer.subscription.updated", data: { object } }, { env })?.action).toBe("ignore");
  });

  it("stripe: unrelated events are acknowledged and ignored", () => {
    expect(normalizeBillingEvent("stripe", { id: "e", type: "invoice.paid", data: { object: {} } }, { env })?.action).toBe("ignore");
  });

  it("polar: active subscription activates; canceled waits for revoked", () => {
    const data = { id: "sub_p", status: "active", product_id: "polar_pro", customer_id: "cust_p", metadata: { agency_id: "a2" } };
    expect(normalizeBillingEvent("polar", { type: "subscription.active", data }, { env, deliveryId: "msg_1" })).toMatchObject({
      eventId: "msg_1",
      action: "activate",
      planTier: "pro",
      agencyId: "a2",
    });
    expect(normalizeBillingEvent("polar", { type: "subscription.canceled", data }, { env, deliveryId: "msg_2" })?.action).toBe("ignore");
    expect(normalizeBillingEvent("polar", { type: "subscription.revoked", data }, { env, deliveryId: "msg_3" })?.action).toBe("cancel");
  });

  it("polar: needs the webhook-id header as the event id", () => {
    expect(normalizeBillingEvent("polar", { type: "subscription.active", data: {} }, { env })).toBeNull();
  });

  it("creem: reads product and customer whether expanded or bare ids", () => {
    const expanded = normalizeBillingEvent(
      "creem",
      { id: "evt_c", eventType: "subscription.paid", object: { id: "sub_c", product: { id: "prod_agency" }, customer: { id: "cust_c" }, metadata: { agency_id: "a3" } } },
      { env },
    );
    expect(expanded).toMatchObject({ action: "activate", planTier: "agency", customerId: "cust_c", agencyId: "a3" });
    const bare = normalizeBillingEvent(
      "creem",
      { id: "evt_d", eventType: "subscription.expired", object: { id: "sub_c", product: "prod_agency", customer: "cust_c" } },
      { env },
    );
    expect(bare).toMatchObject({ action: "cancel", customerId: "cust_c", subscriptionId: "sub_c" });
  });

  it("falls back to metadata.plan_tier, but never lets metadata grant 'free' or an unknown tier", () => {
    const withTier = (plan_tier: string) =>
      normalizeBillingEvent("creem", { id: "e", eventType: "subscription.active", object: { id: "s", metadata: { plan_tier } } }, { env: {} });
    expect(withTier("pro")?.planTier).toBe("pro");
    expect(withTier("free")?.planTier).toBeNull();
    expect(withTier("enterprise")?.planTier).toBeNull();
  });

  it("ignores metadata.plan_tier once product ids are configured, so an edited checkout URL cannot buy a higher plan", () => {
    const creem = (product: string, plan_tier: string) =>
      normalizeBillingEvent(
        "creem",
        { id: "e", eventType: "subscription.paid", object: { id: "s", product, metadata: { agency_id: "a1", plan_tier } } },
        { env },
      );
    // Paid for Pro, URL edited to say agency: Pro is what was bought.
    expect(creem("prod_pro", "agency")?.planTier).toBe("pro");
    // Some other product in the same store, with our metadata pasted onto its link: no plan at all.
    expect(creem("prod_ebook", "agency")).toMatchObject({ action: "activate", agencyId: "a1", planTier: null });
    // One id is enough to switch the fallback off.
    const partial = { CREEM_PRODUCT_PRO: "prod_pro" };
    expect(
      normalizeBillingEvent("creem", { id: "e", eventType: "subscription.paid", object: { id: "s", product: "prod_x", metadata: { plan_tier: "agency" } } }, { env: partial })
        ?.planTier,
    ).toBeNull();
  });

  it("polar: finds the agency from reference_id and the customer's external id when agency_id is absent", () => {
    const polar = (data: Record<string, unknown>) =>
      normalizeBillingEvent("polar", { type: "subscription.active", data: { id: "sub_p", status: "active", product_id: "polar_pro", ...data } }, { env, deliveryId: "m" });
    expect(polar({ metadata: { reference_id: "a-link" } })?.agencyId).toBe("a-link");
    expect(polar({ metadata: { referenceId: "a-adapter" } })?.agencyId).toBe("a-adapter");
    expect(polar({ metadata: {}, customer: { id: "cust_p", external_id: "a-external" } })).toMatchObject({ agencyId: "a-external", customerId: "cust_p" });
    expect(polar({ metadata: {}, external_customer_id: "a-checkout" })?.agencyId).toBe("a-checkout");
    expect(polar({ metadata: {}, customer_external_id: "a-legacy" })?.agencyId).toBe("a-legacy");
    // Our own metadata wins over every fallback.
    expect(polar({ metadata: { agency_id: "a-meta", reference_id: "a-link" }, customer: { external_id: "a-external" } })?.agencyId).toBe("a-meta");
    expect(polar({ metadata: {} })?.agencyId).toBeNull();
  });

  it("returns null for payloads that are not events", () => {
    expect(normalizeBillingEvent("stripe", "nope")).toBeNull();
    expect(normalizeBillingEvent("creem", { foo: 1 })).toBeNull();
  });
});

describe("checkout links", () => {
  const agency = { id: "3f0c9a52-7d1e-4b8a-9c11-2f6e5d4c3b2a", email: "owner+billing@studio.example" };
  const creemEnv = { CHECKOUT_URL_PRO: "https://www.creem.io/payment/prod_pro", CHECKOUT_URL_AGENCY: "https://www.creem.io/payment/prod_agency" };
  const params = (url: string | null) => Object.fromEntries(new URL(url!).searchParams);

  it("creem: passes the agency and plan as metadata[...] and adds no email parameter", () => {
    const url = checkoutUrl("agency", agency, creemEnv)!;
    expect(url.startsWith("https://www.creem.io/payment/prod_agency?")).toBe(true);
    expect(params(url)).toEqual({ "metadata[agency_id]": agency.id, "metadata[plan_tier]": "agency" });
    expect(params(checkoutUrl("pro", agency, creemEnv))).toMatchObject({ "metadata[plan_tier]": "pro" });
    // Test-mode links live under the same host.
    expect(params(checkoutUrl("pro", agency, { CHECKOUT_URL_PRO: "https://www.creem.io/test/payment/prod_pro" }))).toHaveProperty("metadata[agency_id]");
  });

  it("polar: passes the agency as reference_id and prefills the email, URL-encoded", () => {
    const url = checkoutUrl("pro", agency, { CHECKOUT_URL_PRO: "https://buy.polar.sh/polar_cl_abc123" })!;
    expect(params(url)).toEqual({ reference_id: agency.id, customer_email: agency.email });
    expect(url).toContain("customer_email=owner%2Bbilling%40studio.example");
  });

  it("stripe: keeps client_reference_id and prefilled_email", () => {
    const url = checkoutUrl("pro", agency, { CHECKOUT_URL_PRO: "https://buy.stripe.com/test_abc" })!;
    expect(params(url)).toEqual({ client_reference_id: agency.id, prefilled_email: agency.email });
  });

  it("keeps query parameters already on the configured link", () => {
    const url = checkoutUrl("pro", agency, { CHECKOUT_URL_PRO: "https://www.creem.io/payment/prod_pro?discount_code=LAUNCH" });
    expect(params(url)).toEqual({ discount_code: "LAUNCH", "metadata[agency_id]": agency.id, "metadata[plan_tier]": "pro" });
  });

  it("returns null when the plan has no usable link", () => {
    expect(checkoutUrl("pro", agency, {})).toBeNull();
    expect(checkoutUrl("agency", agency, { CHECKOUT_URL_PRO: "https://buy.stripe.com/x" })).toBeNull();
    expect(checkoutUrl("pro", agency, { CHECKOUT_URL_PRO: "javascript:alert(1)" })).toBeNull();
    expect(checkoutUrl("pro", agency, { CHECKOUT_URL_PRO: "creem.io/payment/prod_pro" })).toBeNull();
  });

  it("picks the provider from BILLING_PROVIDER, then the link's host, then the only configured webhook secret", () => {
    const custom = new URL("https://pay.studio.example/pro");
    expect(resolveCheckoutProvider(new URL("https://www.creem.io/payment/p"), {})).toBe("creem");
    expect(resolveCheckoutProvider(new URL("https://buy.polar.sh/polar_cl_x"), {})).toBe("polar");
    expect(resolveCheckoutProvider(new URL("https://buy.stripe.com/x"), {})).toBe("stripe");
    expect(resolveCheckoutProvider(new URL("https://notcreem.io/x"), {})).toBe("stripe");
    // BILLING_PROVIDER wins even over a recognisable host (a custom checkout domain, for instance).
    expect(resolveCheckoutProvider(new URL("https://buy.stripe.com/x"), { BILLING_PROVIDER: " Creem " })).toBe("creem");
    expect(resolveCheckoutProvider(custom, { BILLING_PROVIDER: "polar" })).toBe("polar");
    expect(resolveCheckoutProvider(custom, { BILLING_PROVIDER: "paypal", CREEM_WEBHOOK_SECRET: "s" })).toBe("creem");
    expect(resolveCheckoutProvider(custom, { POLAR_WEBHOOK_SECRET: "s" })).toBe("polar");
    expect(resolveCheckoutProvider(custom, { POLAR_WEBHOOK_SECRET: "s", CREEM_WEBHOOK_SECRET: "s" })).toBe("stripe");
    expect(resolveCheckoutProvider(custom, {})).toBe("stripe");
    expect(params(checkoutUrl("pro", agency, { CHECKOUT_URL_PRO: custom.toString(), BILLING_PROVIDER: "creem" }))).toHaveProperty("metadata[agency_id]");
  });

  it("offers the fixed Creem customer portal link as the place to manage a subscription", () => {
    const env = { BILLING_PORTAL_URL: "https://creem.io/my-orders/login" };
    expect(billingPortalUrl("pro", env)).toBe("https://creem.io/my-orders/login");
    expect(billingPortalUrl("agency", env)).toBe("https://creem.io/my-orders/login");
    expect(billingPortalUrl("free", env)).toBeNull();
  });
});

describe("a checkout link's parameters come back in the webhook and upgrade the right agency", () => {
  const productEnv = { CREEM_PRODUCT_PRO: "prod_pro", CREEM_PRODUCT_AGENCY: "prod_agency", POLAR_PRODUCT_PRO: "polar_pro", STRIPE_PRICE_PRO: "price_pro" };
  const planOf = async (db: Db, id: string) => (await db.select().from(agencies).where(eq(agencies.id, id)))[0].planTier;
  /** What a provider does with a link's `metadata[key]=value` parameters: they become the checkout's metadata object. */
  const metadataFrom = (url: string) =>
    Object.fromEntries([...new URL(url).searchParams].flatMap(([key, value]) => (/^metadata\[(.+)\]$/.test(key) ? [[key.slice(9, -1), value]] : [])));

  it("creem: checkout.completed, then a renewal that carries only the subscription", async () => {
    const { db, agency, user } = await setup();
    const link = checkoutUrl("agency", { id: agency.id, email: user.email }, { CHECKOUT_URL_AGENCY: "https://www.creem.io/payment/prod_agency" })!;
    const metadata = metadataFrom(link);
    expect(metadata).toEqual({ agency_id: agency.id, plan_tier: "agency" });

    const completed = normalizeBillingEvent(
      "creem",
      {
        id: "evt_checkout",
        eventType: "checkout.completed",
        object: {
          id: "ch_1",
          object: "checkout",
          product: { id: "prod_agency", object: "product" },
          customer: { id: "cust_1", object: "customer", email: user.email },
          subscription: { id: "sub_1", object: "subscription", product: "prod_agency", customer: "cust_1", status: "active", metadata },
          status: "completed",
          metadata,
        },
      },
      { env: productEnv },
    )!;
    expect(completed).toMatchObject({ action: "activate", agencyId: agency.id, planTier: "agency", customerId: "cust_1", subscriptionId: "sub_1" });
    expect(await applyBillingEvent(db, completed)).toEqual({ status: "applied", agencyId: agency.id, planTier: "agency" });

    // Creem copies checkout metadata onto the subscription; later events are also matched by the stored subscription id.
    const paid = normalizeBillingEvent(
      "creem",
      { id: "evt_paid", eventType: "subscription.paid", object: { id: "sub_1", object: "subscription", product: { id: "prod_agency" }, customer: { id: "cust_1" }, metadata } },
      { env: productEnv },
    )!;
    expect(await applyBillingEvent(db, paid)).toMatchObject({ status: "applied", planTier: "agency" });
    const expired = normalizeBillingEvent(
      "creem",
      { id: "evt_expired", eventType: "subscription.expired", object: { id: "sub_1", product: "prod_agency", customer: "cust_1" } },
      { env: productEnv },
    )!;
    expect(await applyBillingEvent(db, expired)).toMatchObject({ status: "applied", planTier: "free" });
    expect(await planOf(db, agency.id)).toBe("free");
  });

  it("creem: without product ids the plan comes from metadata[plan_tier]", async () => {
    const { db, agency, user } = await setup();
    const metadata = metadataFrom(checkoutUrl("pro", { id: agency.id, email: user.email }, { CHECKOUT_URL_PRO: "https://www.creem.io/payment/prod_pro" })!);
    const event = normalizeBillingEvent(
      "creem",
      { id: "evt_1", eventType: "subscription.active", object: { id: "sub_1", product: "prod_pro", customer: "cust_1", metadata } },
      { env: {} },
    )!;
    expect(await applyBillingEvent(db, event)).toEqual({ status: "applied", agencyId: agency.id, planTier: "pro" });
  });

  it("polar: reference_id from the link arrives as metadata.reference_id on the subscription", async () => {
    const { db, agency, user } = await setup();
    const link = new URL(checkoutUrl("pro", { id: agency.id, email: user.email }, { CHECKOUT_URL_PRO: "https://buy.polar.sh/polar_cl_abc" })!);
    const event = normalizeBillingEvent(
      "polar",
      {
        type: "subscription.active",
        data: {
          id: "sub_p",
          status: "active",
          product_id: "polar_pro",
          customer_id: "cust_p",
          customer: { id: "cust_p", email: link.searchParams.get("customer_email"), external_id: null },
          metadata: { reference_id: link.searchParams.get("reference_id") },
        },
      },
      { env: productEnv, deliveryId: "msg_1" },
    )!;
    expect(event).toMatchObject({ action: "activate", agencyId: agency.id, planTier: "pro" });
    expect(await applyBillingEvent(db, event)).toEqual({ status: "applied", agencyId: agency.id, planTier: "pro" });
  });

  it("stripe: client_reference_id links the checkout, and the subscription event sets the plan", async () => {
    const { db, agency, user } = await setup();
    const link = new URL(checkoutUrl("pro", { id: agency.id, email: user.email }, { CHECKOUT_URL_PRO: "https://buy.stripe.com/test_abc" })!);
    const session = normalizeBillingEvent(
      "stripe",
      {
        id: "evt_cs",
        type: "checkout.session.completed",
        data: { object: { mode: "subscription", client_reference_id: link.searchParams.get("client_reference_id"), customer: "cus_1", subscription: "sub_1" } },
      },
      { env: productEnv },
    )!;
    expect(await applyBillingEvent(db, session)).toEqual({ status: "unmatched", reason: "plan" });
    const subscription = normalizeBillingEvent(
      "stripe",
      {
        id: "evt_sub",
        type: "customer.subscription.created",
        data: { object: { id: "sub_1", customer: "cus_1", status: "active", metadata: {}, items: { data: [{ price: { id: "price_pro" } }] } } },
      },
      { env: productEnv },
    )!;
    expect(await applyBillingEvent(db, subscription)).toEqual({ status: "applied", agencyId: agency.id, planTier: "pro" });
  });
});

describe("applying billing events", () => {
  const event = (overrides: Partial<Parameters<typeof applyBillingEvent>[1]>) => ({
    provider: "stripe" as const,
    eventId: "evt_1",
    type: "customer.subscription.updated",
    action: "activate" as const,
    agencyId: null,
    customerId: "cus_1",
    subscriptionId: "sub_1",
    planTier: "pro" as const,
    ...overrides,
  });
  const tierOf = async (db: Awaited<ReturnType<typeof setup>>["db"], id: string) =>
    (await db.select().from(agencies).where(eq(agencies.id, id)))[0];

  it("upgrades the agency and stores the billing ids", async () => {
    const { db, agency } = await setup();
    const result = await applyBillingEvent(db, event({ agencyId: agency.id }));
    expect(result).toEqual({ status: "applied", agencyId: agency.id, planTier: "pro" });
    expect(await tierOf(db, agency.id)).toMatchObject({
      planTier: "pro",
      billingProvider: "stripe",
      billingCustomerId: "cus_1",
      billingSubscriptionId: "sub_1",
    });
  });

  it("applies a redelivered event only once", async () => {
    const { db, agency } = await setup();
    await applyBillingEvent(db, event({ agencyId: agency.id, planTier: "agency" }));
    await db.update(agencies).set({ planTier: "free" }).where(eq(agencies.id, agency.id));
    expect(await applyBillingEvent(db, event({ agencyId: agency.id, planTier: "agency" }))).toEqual({ status: "duplicate" });
    expect((await tierOf(db, agency.id)).planTier).toBe("free");
  });

  it("applies an event once when the same delivery arrives twice at the same time", async () => {
    const { db, agency } = await setup();
    const delivery = event({ agencyId: agency.id, planTier: "agency" });
    const results = await Promise.all([applyBillingEvent(db, delivery), applyBillingEvent(db, delivery), applyBillingEvent(db, delivery)]);

    expect(results.filter((result) => result.status === "applied")).toEqual([{ status: "applied", agencyId: agency.id, planTier: "agency" }]);
    expect(results.filter((result) => result.status === "duplicate")).toEqual([{ status: "duplicate" }, { status: "duplicate" }]);
    expect(await db.select().from(billingEvents)).toMatchObject([{ provider: "stripe", eventId: "evt_1", agencyId: agency.id }]);
  });

  it("claims the delivery before reading anything, so a duplicate never reaches the agency", async () => {
    const { db, agency } = await setup();
    await applyBillingEvent(db, event({ agencyId: agency.id }));

    // A database that refuses every read and update: a replay must be answered from the insert alone.
    const writeOnly = new Proxy(db, {
      get(target, property, receiver) {
        if (property === "select" || property === "update") throw new Error(`unexpected ${String(property)}`);
        return Reflect.get(target, property, receiver);
      },
    }) as Db;
    expect(await applyBillingEvent(writeOnly, event({ agencyId: agency.id, planTier: "agency" }))).toEqual({ status: "duplicate" });
    expect((await tierOf(db, agency.id)).planTier).toBe("pro");
  });

  it("the same event id from another provider is a different delivery", async () => {
    const { db, agency } = await setup();
    await applyBillingEvent(db, event({ agencyId: agency.id }));
    const fromPolar = await applyBillingEvent(db, event({ provider: "polar", agencyId: agency.id, planTier: "agency" }));
    expect(fromPolar).toMatchObject({ status: "applied", planTier: "agency" });
  });

  it("releases the claim when applying fails, so the provider's retry is processed", async () => {
    const { db, agency } = await setup();
    let failing = true;
    const flaky = new Proxy(db, {
      get(target, property, receiver) {
        if (property === "update" && failing) throw new Error("database unavailable");
        return Reflect.get(target, property, receiver);
      },
    }) as Db;

    await expect(applyBillingEvent(flaky, event({ agencyId: agency.id }))).rejects.toThrow("database unavailable");
    expect(await db.select().from(billingEvents)).toEqual([]);
    expect((await tierOf(db, agency.id)).planTier).toBe("free");

    failing = false;
    expect(await applyBillingEvent(flaky, event({ agencyId: agency.id }))).toMatchObject({ status: "applied", planTier: "pro" });
  });

  it("records which agency each delivery was for", async () => {
    const { db, agency } = await setup();
    await applyBillingEvent(db, event({ agencyId: agency.id }));
    await applyBillingEvent(db, event({ eventId: "evt_ignored", agencyId: agency.id, action: "ignore" }));
    await applyBillingEvent(db, event({ eventId: "evt_lost", agencyId: "missing", customerId: "cus_x", subscriptionId: "sub_x" }));
    const rows = await db.select({ eventId: billingEvents.eventId, agencyId: billingEvents.agencyId }).from(billingEvents);
    expect(rows.sort((a, b) => a.eventId.localeCompare(b.eventId))).toEqual([
      { eventId: "evt_1", agencyId: agency.id },
      { eventId: "evt_ignored", agencyId: null },
      { eventId: "evt_lost", agencyId: null },
    ]);
  });

  it("matches later events by subscription id when metadata is absent", async () => {
    const { db, agency } = await setup();
    await applyBillingEvent(db, event({ agencyId: agency.id }));
    const upgrade = await applyBillingEvent(db, event({ eventId: "evt_2", planTier: "agency" }));
    expect(upgrade).toMatchObject({ status: "applied", planTier: "agency" });
    const cancel = await applyBillingEvent(db, event({ eventId: "evt_3", action: "cancel", planTier: null }));
    expect(cancel).toMatchObject({ status: "applied", planTier: "free" });
    expect((await tierOf(db, agency.id)).planTier).toBe("free");
  });

  it("links a checkout without a plan, then applies the subscription event that follows", async () => {
    const { db, agency } = await setup();
    const checkout = await applyBillingEvent(db, event({ agencyId: agency.id, planTier: null, type: "checkout.session.completed" }));
    expect(checkout).toEqual({ status: "unmatched", reason: "plan" });
    expect((await tierOf(db, agency.id)).planTier).toBe("free");
    await applyBillingEvent(db, event({ eventId: "evt_2" }));
    expect((await tierOf(db, agency.id)).planTier).toBe("pro");
  });

  it("does not let an old subscription's cancellation downgrade a newer one", async () => {
    const { db, agency } = await setup();
    await applyBillingEvent(db, event({ agencyId: agency.id, subscriptionId: "sub_new", planTier: "agency" }));
    const stale = await applyBillingEvent(db, event({ eventId: "evt_old", agencyId: agency.id, action: "cancel", subscriptionId: "sub_old", planTier: null }));
    expect(stale).toEqual({ status: "ignored" });
    expect((await tierOf(db, agency.id)).planTier).toBe("agency");
  });

  it("never touches another agency, and reports events it cannot match", async () => {
    const { db, agency } = await setup();
    const other = await newAccount(db);
    await applyBillingEvent(db, event({ agencyId: agency.id }));
    expect((await tierOf(db, other.agency.id)).planTier).toBe("free");
    expect(await applyBillingEvent(db, event({ eventId: "evt_x", agencyId: "missing", customerId: "cus_x", subscriptionId: "sub_x" }))).toEqual({
      status: "unmatched",
      reason: "agency",
    });
  });

  it("records ignored events without changing anything", async () => {
    const { db, agency } = await setup();
    expect(await applyBillingEvent(db, event({ agencyId: agency.id, action: "ignore" }))).toEqual({ status: "ignored" });
    expect((await tierOf(db, agency.id)).planTier).toBe("free");
  });
});
