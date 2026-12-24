import { describe, expect, it } from "vitest";
import { createTranslator, dictionaries } from "@/lib/i18n/dictionaries";
import { canActivatePortal, hasCustomBranding, isPlanTier, PLANS, remainingPortals } from "@/lib/plans";
import { expiryFromPreset, generatePortalToken, isExpiryPreset, linkState, TOKEN_PATTERN } from "@/lib/portal-links";
import { computeProgress, isOverdue, pendingClientActions } from "@/lib/progress";
import { getTemplate, splitBudget, TEMPLATES } from "@/lib/templates";
import { formatMoney, isHexColor, parseAmountToMinor, readableTextOn, safeHttpUrl } from "@/lib/validation";
import { DAY } from "./helpers";

describe("plans", () => {
  it("prices and limits match the published plans", () => {
    expect(PLANS.free).toMatchObject({ priceMonthly: 0, portalLimit: 1, customBranding: false });
    expect(PLANS.pro).toMatchObject({ priceMonthly: 49, portalLimit: 15, customBranding: false });
    expect(PLANS.agency).toMatchObject({ priceMonthly: 99, portalLimit: null, customBranding: true });
  });

  it("free allows exactly one active portal", () => {
    expect(canActivatePortal("free", 0)).toBe(true);
    expect(canActivatePortal("free", 1)).toBe(false);
  });

  it("pro allows up to fifteen", () => {
    expect(canActivatePortal("pro", 14)).toBe(true);
    expect(canActivatePortal("pro", 15)).toBe(false);
  });

  it("agency is unlimited", () => {
    expect(canActivatePortal("agency", 10_000)).toBe(true);
    expect(remainingPortals("agency", 10_000)).toBeNull();
  });

  it("remaining never goes negative after a downgrade", () => {
    expect(remainingPortals("free", 5)).toBe(0);
    expect(remainingPortals("pro", 4)).toBe(11);
  });

  it("only the agency plan includes custom branding", () => {
    expect([hasCustomBranding("free"), hasCustomBranding("pro"), hasCustomBranding("agency")]).toEqual([false, false, true]);
  });

  it("recognises plan tiers", () => {
    expect(isPlanTier("pro")).toBe(true);
    expect(isPlanTier("enterprise")).toBe(false);
    expect(isPlanTier(undefined)).toBe(false);
  });
});

describe("progress", () => {
  const item = (id: string, status: "pending" | "done") => ({ id, title: id, status });
  const milestone = (id: string, status: "upcoming" | "in_review" | "approved" | "revision_requested") => ({ id, title: id, status });

  it("is zero for an empty project instead of NaN", () => {
    expect(computeProgress([], []).overall).toEqual({ done: 0, total: 0, percent: 0 });
  });

  it("counts done items and approved milestones as equal steps", () => {
    const progress = computeProgress(
      [item("a", "done"), item("b", "pending")],
      [milestone("m1", "approved"), milestone("m2", "in_review")],
    );
    expect(progress.onboarding).toEqual({ done: 1, total: 2, percent: 50 });
    expect(progress.delivery).toEqual({ done: 1, total: 2, percent: 50 });
    expect(progress.overall).toEqual({ done: 2, total: 4, percent: 50 });
  });

  it("does not count a revision request as progress", () => {
    expect(computeProgress([], [milestone("m", "revision_requested")]).overall.percent).toBe(0);
  });

  it("rounds to whole percentages", () => {
    expect(computeProgress([item("a", "done"), item("b", "pending"), item("c", "pending")], []).overall.percent).toBe(33);
  });

  it("lists what the client still owes: open items, approvals and due invoices", () => {
    const pending = pendingClientActions(
      [item("logo", "pending"), item("brief", "done")],
      [milestone("design", "in_review"), milestone("launch", "upcoming"), milestone("wire", "revision_requested")],
      [
        { id: "i1", label: "Deposit", status: "due" },
        { id: "i2", label: "Final", status: "scheduled" },
        { id: "i3", label: "Old", status: "paid" },
      ],
    );
    expect(pending.map((action) => `${action.kind}:${action.title}`)).toEqual(["checklist:logo", "approval:design", "payment:Deposit"]);
  });

  it("flags only unpaid invoices past their due date as overdue", () => {
    const now = new Date("2026-06-15T00:00:00Z");
    const past = new Date(now.getTime() - DAY);
    const future = new Date(now.getTime() + DAY);
    expect(isOverdue({ status: "due", dueDate: past }, now)).toBe(true);
    expect(isOverdue({ status: "due", dueDate: future }, now)).toBe(false);
    expect(isOverdue({ status: "paid", dueDate: past }, now)).toBe(false);
    expect(isOverdue({ status: "due", dueDate: null }, now)).toBe(false);
  });
});

describe("portal links", () => {
  const now = new Date("2026-06-15T12:00:00Z");

  it("generates distinct URL-safe 256-bit tokens", () => {
    const tokens = new Set(Array.from({ length: 200 }, generatePortalToken));
    expect(tokens.size).toBe(200);
    for (const token of tokens) expect(token).toMatch(TOKEN_PATTERN);
  });

  it("is active with no expiry", () => {
    expect(linkState({ expiresAt: null, revokedAt: null }, now)).toBe("active");
  });

  it("expires at the exact expiry instant", () => {
    expect(linkState({ expiresAt: new Date(now.getTime() + 1), revokedAt: null }, now)).toBe("active");
    expect(linkState({ expiresAt: now, revokedAt: null }, now)).toBe("expired");
  });

  it("reports revoked even when it has also expired", () => {
    expect(linkState({ expiresAt: new Date(0), revokedAt: new Date(1) }, now)).toBe("revoked");
  });

  it("turns presets into dates", () => {
    expect(expiryFromPreset("never", now)).toBeNull();
    expect(expiryFromPreset("7", now)?.getTime()).toBe(now.getTime() + 7 * DAY);
    expect(expiryFromPreset("90", now)?.getTime()).toBe(now.getTime() + 90 * DAY);
    expect(isExpiryPreset("30")).toBe(true);
    expect(isExpiryPreset("365")).toBe(false);
  });
});

describe("templates", () => {
  it("ships the three built-in templates", () => {
    expect(TEMPLATES.map((template) => template.key)).toEqual(["web", "branding", "consulting"]);
  });

  it.each(TEMPLATES)("$key has content in both languages and invoices that total 100%", (template) => {
    expect(template.checklist.length).toBeGreaterThan(0);
    expect(template.milestones.length).toBeGreaterThan(0);
    expect(template.invoices.reduce((sum, invoice) => sum + invoice.percent, 0)).toBe(100);
    expect(template.invoices.map((invoice) => invoice.kind)).toEqual(["deposit", "interim", "final"]);
    for (const text of [template.name, template.summary, ...template.checklist.map((i) => i.title), ...template.milestones.map((m) => m.title)]) {
      expect(text.en.trim()).not.toBe("");
      expect(text.ko.trim()).not.toBe("");
    }
  });

  it("returns undefined for an unknown key", () => {
    expect(getTemplate("nope")).toBeUndefined();
  });

  it("splits a budget without losing a cent to rounding", () => {
    expect(splitBudget(100_000, [30, 40, 30])).toEqual([30_000, 40_000, 30_000]);
    const parts = splitBudget(1001, [30, 40, 30]);
    expect(parts).toEqual([300, 400, 301]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1001);
    expect(splitBudget(0, [30, 40, 30])).toEqual([0, 0, 0]);
  });
});

describe("validation", () => {
  it("accepts only http(s) links", () => {
    expect(safeHttpUrl("https://figma.com/file/abc")).toBe("https://figma.com/file/abc");
    expect(safeHttpUrl("  http://example.com  ")).toBe("http://example.com/");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,<script>")).toBeNull();
    expect(safeHttpUrl("figma.com/file")).toBeNull();
    expect(safeHttpUrl("")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });

  it("validates hex colors", () => {
    expect(isHexColor("#0B5D4B")).toBe(true);
    expect(isHexColor("#fff")).toBe(false);
    expect(isHexColor("red; background:url(x)")).toBe(false);
  });

  it("picks readable text for a brand color", () => {
    expect(readableTextOn("#0B5D4B")).toBe("#ffffff");
    expect(readableTextOn("#000000")).toBe("#ffffff");
    expect(readableTextOn("#FFD400")).toBe("#111111");
    expect(readableTextOn("#ffffff")).toBe("#111111");
  });

  it("parses amounts into minor units per currency", () => {
    expect(parseAmountToMinor("1,250.50", "USD")).toBe(125_050);
    expect(parseAmountToMinor("1500", "USD")).toBe(150_000);
    expect(parseAmountToMinor("500000", "KRW")).toBe(500_000);
    expect(parseAmountToMinor("-5", "USD")).toBeNull();
    expect(parseAmountToMinor("12.345", "USD")).toBeNull();
    expect(parseAmountToMinor("abc", "USD")).toBeNull();
  });

  it("formats money for each locale", () => {
    expect(formatMoney(125_050, "USD", "en")).toBe("$1,250.50");
    expect(formatMoney(500_000, "KRW", "ko")).toBe("₩500,000");
  });
});

describe("i18n", () => {
  it("has the same keys in English and Korean, none empty", () => {
    expect(Object.keys(dictionaries.ko).sort()).toEqual(Object.keys(dictionaries.en).sort());
    for (const [key, value] of Object.entries(dictionaries.ko)) expect(value.trim(), key).not.toBe("");
  });

  it("uses the same placeholders in both languages", () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const key of Object.keys(dictionaries.en) as (keyof typeof dictionaries.en)[]) {
      expect(placeholders(dictionaries.ko[key]), key).toEqual(placeholders(dictionaries.en[key]));
    }
  });

  it("interpolates variables", () => {
    expect(createTranslator("en")("portal.progress", { done: 2, total: 5 })).toBe("2 of 5 steps complete");
    expect(createTranslator("ko")("portal.progress", { done: 2, total: 5 })).toBe("5단계 중 2단계 완료");
  });
});
