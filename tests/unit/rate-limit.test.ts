import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/billing/route";
import { rateLimits } from "@/db/schema";
import { MAX_WEBHOOK_BODY_BYTES, readTextBody } from "@/lib/http";
import { clientIp, consume, resetLimit } from "@/lib/rate-limit";
import { LOGIN_LIMIT, login, signup, SIGNUP_LIMIT } from "@/lib/services/accounts";
import { ServiceError } from "@/lib/services/errors";
import { setup } from "./helpers";

const rejectsWith = async (promise: Promise<unknown>, code: string) => {
  await expect(promise).rejects.toBeInstanceOf(ServiceError);
  await expect(promise).rejects.toMatchObject({ code });
};

const MINUTE = 60_000;
const start = new Date("2026-06-01T09:00:00Z");
const after = (ms: number) => new Date(start.getTime() + ms);
const password = "correct horse battery"; // what tests/unit/helpers.ts signs accounts up with

describe("fixed-window rate limiter", () => {
  it("allows up to the limit, then refuses until the window ends", async () => {
    const { db } = await setup();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      expect(await consume(db, "k", 3, 60, start)).toMatchObject({ allowed: true, count: attempt });
    }
    const refused = await consume(db, "k", 3, 60, after(30_000));
    expect(refused).toMatchObject({ allowed: false, count: 4 });
    // The window is fixed: it still ends 60 s after the first attempt, however many follow.
    expect(refused.resetAt).toEqual(after(60_000));
    expect((await consume(db, "k", 3, 60, after(59_999))).allowed).toBe(false);
    expect(await consume(db, "k", 3, 60, after(60_000))).toMatchObject({ allowed: true, count: 1 });
  });

  it("counts keys separately and can be reset", async () => {
    const { db } = await setup();
    await consume(db, "a", 1, 60, start);
    expect((await consume(db, "b", 1, 60, start)).allowed).toBe(true);
    expect((await consume(db, "a", 1, 60, start)).allowed).toBe(false);
    await resetLimit(db, "a");
    expect((await consume(db, "a", 1, 60, start)).allowed).toBe(true);
  });

  it("counts every one of several simultaneous attempts", async () => {
    const { db } = await setup();
    const results = await Promise.all(Array.from({ length: 5 }, () => consume(db, "burst", 3, 60, start)));
    expect(results.map((result) => result.count).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(results.filter((result) => result.allowed)).toHaveLength(3);
  });

  it("removes finished windows so the table does not grow", async () => {
    const { db } = await setup();
    await consume(db, "old-1", 5, 60, start);
    await consume(db, "old-2", 5, 60, start);
    await consume(db, "fresh", 5, 60, after(2 * MINUTE));
    expect((await db.select().from(rateLimits)).map((row) => row.key)).toEqual(["fresh"]);
  });

  it("takes the client address from the first X-Forwarded-For entry", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-forwarded-for": " 2001:db8::1 " }))).toBe("2001:db8::1");
    expect(clientIp(new Headers())).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "" }))).toBe("unknown");
  });
});

describe("login throttling", () => {
  it("locks an email after 10 attempts in 15 minutes, even for the right password", async () => {
    const { db, user } = await setup();
    for (let attempt = 0; attempt < LOGIN_LIMIT.perEmail; attempt += 1) {
      await rejectsWith(login(db, { email: user.email, password: "wrong", ip: `198.51.100.${attempt}` }, start), "invalidCredentials");
    }
    const blocked = login(db, { email: user.email, password, ip: "198.51.100.99" }, after(MINUTE));
    await rejectsWith(blocked, "tooManyAttempts");
    await expect(blocked).rejects.toMatchObject({ detail: { minutes: 14 } });

    // Other accounts are unaffected, and the lock ends with the window.
    await rejectsWith(login(db, { email: "someone@example.com", password: "wrong", ip: "198.51.100.99" }, after(MINUTE)), "invalidCredentials");
    expect((await login(db, { email: user.email, password, ip: "198.51.100.99" }, after(15 * MINUTE))).id).toBe(user.id);
  });

  it("treats differently cased or padded emails as the same account", async () => {
    const { db, user } = await setup();
    for (let attempt = 0; attempt < LOGIN_LIMIT.perEmail; attempt += 1) {
      const email = attempt % 2 ? user.email.toUpperCase() : ` ${user.email} `;
      await rejectsWith(login(db, { email, password: "wrong", ip: "198.51.100.1" }, start), "invalidCredentials");
    }
    await rejectsWith(login(db, { email: user.email, password, ip: "198.51.100.1" }, start), "tooManyAttempts");
  });

  it("clears the email counter after a successful login", async () => {
    const { db, user } = await setup();
    for (let round = 0; round < 3; round += 1) {
      for (let attempt = 0; attempt < LOGIN_LIMIT.perEmail - 1; attempt += 1) {
        await rejectsWith(login(db, { email: user.email, password: "wrong", ip: `203.0.113.${round}` }, start), "invalidCredentials");
      }
      expect((await login(db, { email: user.email, password, ip: `203.0.113.${round}` }, start)).id).toBe(user.id);
    }
  });

  it("locks an address after 30 attempts across different emails", async () => {
    const { db, user } = await setup();
    for (let attempt = 0; attempt < LOGIN_LIMIT.perIp; attempt += 1) {
      await rejectsWith(login(db, { email: `guess${attempt}@example.com`, password: "wrong", ip: "203.0.113.50" }, start), "invalidCredentials");
    }
    await rejectsWith(login(db, { email: user.email, password, ip: "203.0.113.50" }, start), "tooManyAttempts");
    // The same account from another address still gets in.
    expect((await login(db, { email: user.email, password, ip: "203.0.113.51" }, start)).id).toBe(user.id);
  });
});

describe("signup throttling", () => {
  const account = (n: number) => ({ agencyName: `Agency ${n}`, name: "Owner", email: `owner${n}@example.com`, password: "long enough" });

  it("allows 5 signups per address per hour", async () => {
    const { db } = await setup();
    for (let n = 0; n < SIGNUP_LIMIT.perIp; n += 1) {
      expect((await signup(db, { ...account(n), ip: "203.0.113.9" }, start)).user.email).toBe(`owner${n}@example.com`);
    }
    await rejectsWith(signup(db, { ...account(5), ip: "203.0.113.9" }, after(59 * MINUTE)), "tooManyAttempts");
    expect((await signup(db, { ...account(6), ip: "203.0.113.10" }, start)).agency.planTier).toBe("free");
    expect((await signup(db, { ...account(7), ip: "203.0.113.9" }, after(60 * MINUTE))).user.email).toBe("owner7@example.com");
  });

  it("refuses every signup when ALLOW_SIGNUP=false, without creating anything or spending the allowance", async () => {
    const { db } = await setup();
    const closed = { ALLOW_SIGNUP: "false" };
    await rejectsWith(signup(db, { ...account(0), ip: "203.0.113.9" }, start, closed), "signupClosed");
    await rejectsWith(login(db, { email: "owner0@example.com", password: "long enough", ip: "203.0.113.9" }, start), "invalidCredentials");
    expect((await db.select().from(rateLimits)).map((row) => row.key)).not.toContain("signup:ip:203.0.113.9");
    // Existing accounts keep working, and reopening signup needs nothing but the flag.
    expect((await signup(db, { ...account(0), ip: "203.0.113.9" }, start, {})).user.email).toBe("owner0@example.com");
  });

  it("does not count submissions that fail validation", async () => {
    const { db } = await setup();
    for (let n = 0; n < SIGNUP_LIMIT.perIp + 3; n += 1) {
      await rejectsWith(signup(db, { ...account(n), password: "short", ip: "203.0.113.9" }, start), "weakPassword");
    }
    expect((await signup(db, { ...account(0), ip: "203.0.113.9" }, start)).user.email).toBe("owner0@example.com");
  });
});

describe("request body cap", () => {
  const request = (init: RequestInit & { duplex?: "half" }) => new Request("http://localhost/api/webhooks/billing", { method: "POST", ...init });
  const stream = (bytes: number, chunk = 64 * 1024) =>
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (bytes <= 0) return controller.close();
        const size = Math.min(chunk, bytes);
        bytes -= size;
        controller.enqueue(new Uint8Array(size).fill(97));
      },
    });

  it("returns the body when it fits", async () => {
    expect(await readTextBody(request({ body: '{"ok":"한글"}' }), 100)).toBe('{"ok":"한글"}');
    expect(await readTextBody(request({}), 100)).toBe("");
    expect(await readTextBody(request({ body: "x".repeat(100) }), 100)).toHaveLength(100);
  });

  it("refuses on the declared Content-Length without reading the body", async () => {
    const body = stream(10);
    const result = await readTextBody(request({ body, duplex: "half", headers: { "content-length": "101" } }), 100);
    expect(result).toBeNull();
    expect(body.locked).toBe(false);
  });

  it("refuses a body that turns out larger than the limit when no length was declared", async () => {
    expect(await readTextBody(request({ body: stream(101), duplex: "half" }), 100)).toBeNull();
    expect(await readTextBody(request({ body: stream(100), duplex: "half" }), 100)).toHaveLength(100);
  });
});

describe("billing webhook size limit", () => {
  afterEach(() => vi.unstubAllEnvs());
  const post = (body: string) =>
    POST(new Request("http://localhost/api/webhooks/billing?provider=stripe", { method: "POST", body, headers: { "stripe-signature": "t=1,v1=00" } }));

  it("answers 413 for a body over 1 MB", async () => {
    const response = await post("x".repeat(MAX_WEBHOOK_BODY_BYTES + 1));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "payload_too_large" });
  });

  it("lets a body of exactly 1 MB through to the signature check", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_unit_test");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const response = await post("x".repeat(MAX_WEBHOOK_BODY_BYTES));
    warn.mockRestore();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "invalid_signature" });
  });
});
