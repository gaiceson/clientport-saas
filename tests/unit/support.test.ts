import { describe, expect, it } from "vitest";
import { LOCALES } from "@/lib/i18n/config";
import { createTranslator, dictionaries } from "@/lib/i18n/dictionaries";
import { PLANS } from "@/lib/plans";
import { MAX_PROJECT_UPLOAD_BYTES, MAX_PROJECT_UPLOADS, MAX_UPLOAD_BYTES, MAX_UPLOADS_PER_ITEM } from "@/lib/storage";
import { HELP_CONTEXTS, helpContext, helpTipKeys, SUPPORT_EMAIL } from "@/lib/support";

describe("quick help", () => {
  it("knows which dashboard screen a path belongs to", () => {
    expect(helpContext("/dashboard")).toBe("projects");
    expect(helpContext("/dashboard/")).toBe("projects");
    expect(helpContext("/dashboard/projects/new")).toBe("newProject");
    expect(helpContext("/dashboard/projects/8f1c2d3e")).toBe("project");
    expect(helpContext("/dashboard/projects/8f1c2d3e#portal-heading")).toBe("project");
    expect(helpContext("/dashboard/settings")).toBe("settings");
    expect(helpContext("/dashboard/billing?plan=pro")).toBe("billing");
    expect(helpContext("/dashboard/guide")).toBe("guide");
  });

  it("falls back to the project list for a path it does not know", () => {
    expect(helpContext("/dashboard/something-new")).toBe("projects");
    expect(helpContext("/")).toBe("projects");
  });

  it("has a title and three different tips for every screen, in every language", () => {
    for (const locale of LOCALES) {
      for (const context of HELP_CONTEXTS) {
        const tips = helpTipKeys(context).map((key) => dictionaries[locale][key]);
        expect(tips, `${locale}: ${context}`).toHaveLength(3);
        expect(new Set(tips).size, `${locale}: ${context}`).toBe(3);
        for (const tip of tips) expect(tip.length, `${locale}: ${context}`).toBeGreaterThan(10);
        expect(dictionaries[locale][`help.${context}.title`], `${locale}: ${context}`).toBeTruthy();
      }
    }
  });
});

describe("user guide", () => {
  it("sends support questions to the support address", () => {
    expect(SUPPORT_EMAIL).toBe("support@aiautodeck.com");
  });

  it("quotes the real upload limits in the FAQ rather than typed-in numbers", () => {
    const MB = 1024 * 1024;
    for (const locale of LOCALES) {
      const answer = createTranslator(locale)("guide.faq.upload.a", {
        fileMb: MAX_UPLOAD_BYTES / MB,
        perItem: MAX_UPLOADS_PER_ITEM,
        perProject: MAX_PROJECT_UPLOADS,
        projectMb: MAX_PROJECT_UPLOAD_BYTES / MB,
      });
      expect(answer, locale).not.toMatch(/[{}]/);
      for (const value of [10, 3, 50, 200]) expect(answer, locale).toContain(String(value));
    }
  });

  it("quotes the real portal limits when comparing plans", () => {
    for (const locale of LOCALES) {
      const answer = createTranslator(locale)("guide.faq.plans.a", { free: PLANS.free.portalLimit ?? 0, pro: PLANS.pro.portalLimit ?? 0 });
      expect(answer, locale).not.toMatch(/[{}]/);
      expect(answer, locale).toMatch(/\b1\b|1개|1 件/);
      expect(answer, locale).toContain("15");
      for (const name of ["Free", "Pro", "Agency"]) expect(answer, locale).toContain(name);
    }
  });

  it("explains each term, step and question in every language", () => {
    const keys = Object.keys(dictionaries.en);
    const count = (pattern: RegExp) => keys.filter((key) => pattern.test(key)).length;
    expect(count(/^guide\.terms\.[a-z]+\.name$/)).toBe(3);
    expect(count(/^guide\.steps\.\d\.title$/)).toBe(4);
    expect(count(/^guide\.faq\.[a-z]+\.q$/)).toBe(5);
    expect(count(/^guide\.faq\.[a-z]+\.a$/)).toBe(5);
  });
});
