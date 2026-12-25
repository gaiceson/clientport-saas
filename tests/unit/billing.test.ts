import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { agencies, billingEvents } from "@/db/schema";
import { normalizeBillingEvent, tierForProduct } from "@/lib/billing/events";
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

  it("returns null for payloads that are not events", () => {
    expect(normalizeBillingEvent("stripe", "nope")).toBeNull();
    expect(normalizeBillingEvent("creem", { foo: 1 })).toBeNull();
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
