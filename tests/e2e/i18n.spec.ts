import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { BASE_URL, LANGUAGE_MENU, PORTAL_URL_PATTERN } from "./env";

/** One recognisable piece of text per screen, in each language. */
const LANGUAGES = [
  {
    code: "en",
    hero: "One link where your client",
    pricing: "Pricing",
    perMonth: "per month",
    login: "Log in to ClientPort",
    signup: "Create your agency account",
    projects: "Projects",
    settings: "Settings",
    milestones: "Milestones",
    progress: "0 of 9 steps complete",
    unavailable: "This portal link is not available",
  },
  {
    code: "ko",
    hero: "링크 하나",
    pricing: "요금제",
    perMonth: "월",
    login: "ClientPort 로그인",
    signup: "에이전시 계정 만들기",
    projects: "프로젝트",
    settings: "설정",
    milestones: "마일스톤",
    progress: "9단계 중 0단계 완료",
    unavailable: "이 포털 링크는 사용할 수 없습니다",
  },
  {
    code: "ja",
    hero: "リンクひとつで",
    pricing: "料金",
    perMonth: "/ 月",
    login: "ClientPort にログイン",
    signup: "エージェンシーアカウントを作成",
    projects: "プロジェクト",
    settings: "設定",
    milestones: "マイルストーン",
    progress: "9 ステップ中 0 ステップ完了",
    unavailable: "このポータルリンクは利用できません",
  },
  {
    code: "es",
    hero: "Un solo enlace",
    pricing: "Precios",
    perMonth: "al mes",
    login: "Inicia sesión en ClientPort",
    signup: "Crea la cuenta de tu agencia",
    projects: "Proyectos",
    settings: "Ajustes",
    milestones: "Hitos",
    progress: "0 de 9 pasos completados",
    unavailable: "Este enlace al portal no está disponible",
  },
] as const;
type Language = (typeof LANGUAGES)[number];
const [EN, KO, JA, ES] = LANGUAGES;
/** The order the task names: start in English, then Korean, Japanese, Spanish. */
const SWITCH_ORDER = [KO, JA, ES] as const;

const MOBILE = { width: 375, height: 740 };
const ACCOUNT = { agency: "Lingua Studio", name: "Mina", email: `mina-${Date.now()}@lingua.test`, password: "four-languages-1" };
const PROJECT = { client: "Sakura Foods", name: "Sakura site" };

const menu = (page: Page) => page.locator(LANGUAGE_MENU);

/** Picks a language in the header menu. Nothing else: no button to press, no page to load. */
async function choose(page: Page, language: Language) {
  await menu(page).selectOption(language.code);
}

/** Where the choice is kept: the `lang` cookie, the `lang` localStorage entry, and the document's `lang`. */
const saved = (page: Page) =>
  page.evaluate(() => ({
    cookie:
      document.cookie
        .split("; ")
        .find((entry) => entry.startsWith("lang="))
        ?.slice("lang=".length) ?? null,
    stored: window.localStorage.getItem("lang"),
    documentLang: document.documentElement.lang,
  }));

async function expectSaved(page: Page, language: Language) {
  await expect.poll(() => saved(page)).toEqual({ cookie: language.code, stored: language.code, documentLang: language.code });
  await expect(menu(page)).toHaveValue(language.code);
}

/** The language lives in the cookie, never in the address. */
function expectPath(page: Page, pathname: string) {
  expect(new URL(page.url()).pathname).toBe(pathname);
}

/** Fails with the widest offenders named, so a too-long translation is easy to find. */
async function expectNoSidewaysScroll(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((element) => element.getBoundingClientRect().right > viewport + 0.5 && !element.closest(".overflow-x-auto"))
      .slice(0, 5)
      .map((element) => `${element.tagName.toLowerCase()}.${element.className} "${(element.textContent ?? "").trim().slice(0, 40)}"`);
    return { overflow: document.documentElement.scrollWidth - viewport, offenders };
  });
  expect(result, label).toEqual({ overflow: 0, offenders: [] });
}

async function expectMenuInsideHeader(page: Page, label: string) {
  await expect(menu(page), label).toBeVisible();
  const box = await menu(page).boundingBox();
  expect(box, label).not.toBeNull();
  expect(box!.x, label).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, label).toBeLessThanOrEqual(MOBILE.width);
  // A header control, not something that wrapped far down the page.
  expect(box!.y, label).toBeLessThan(140);
}

async function setLanguageCookie(context: BrowserContext, language: Language) {
  await context.addCookies([{ name: "lang", value: language.code, url: BASE_URL }]);
}

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByRole("textbox").first().fill(ACCOUNT.email);
  await page.locator('input[type="password"]').fill(ACCOUNT.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe.configure({ mode: "serial" });

let projectPath = "";
let portalUrl = "";

test("the landing page switches EN → KO → JA → ES the moment a language is picked, and keeps it after a reload", async ({ page }) => {
  await page.goto("/");
  const hero = page.getByRole("heading", { level: 1 });
  await expect(hero).toContainText(EN.hero);
  await expect(menu(page)).toHaveValue("en");
  await expect(menu(page).locator("option")).toHaveText(["English", "한국어", "日本語", "Español"]);
  // English is the default, so nothing has been stored yet.
  expect(await saved(page)).toMatchObject({ cookie: null, stored: null });

  for (const language of [...SWITCH_ORDER, EN]) {
    await choose(page, language);
    await expect(hero, language.code).toContainText(language.hero);
    await expect(page.getByRole("heading", { name: language.pricing, exact: true })).toBeVisible();
    await expectSaved(page, language);
    expectPath(page, "/");

    // Plan names and dollar prices read the same in every language.
    const pricing = page.locator("section").filter({ has: page.getByRole("heading", { name: language.pricing, exact: true }) });
    await expect(pricing.getByRole("heading", { level: 3 })).toHaveText(["Free", "Pro", "Agency"]);
    await expect(pricing.locator("p").filter({ hasText: language.perMonth })).toHaveText([/^\$0/, /^\$49/, /^\$99/]);

    await page.reload();
    await expect(hero, `${language.code} after reload`).toContainText(language.hero);
    await expectSaved(page, language);
  }
});

test("the choice follows the visitor to signup and login, and each has its own menu", async ({ page }) => {
  await page.goto("/");
  await choose(page, JA);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(JA.hero);

  await page.getByRole("link", { name: "最初のポータルを作成" }).click();
  await expect(page.getByRole("heading", { name: JA.signup, level: 1 })).toBeVisible();
  expectPath(page, "/signup");

  await choose(page, ES);
  await expect(page.getByRole("heading", { name: ES.signup, level: 1 })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Nombre de la agencia" })).toBeVisible();

  // Back to the landing page, which was rendered in Japanese before the switch: it catches up.
  await page.goBack();
  expectPath(page, "/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(ES.hero);
  await expectSaved(page, ES);
  await page.goForward();
  await expect(page.getByRole("heading", { name: ES.signup, level: 1 })).toBeVisible();

  await page.getByRole("link", { name: "Inicia sesión" }).click();
  await expect(page.getByRole("heading", { name: ES.login, level: 1 })).toBeVisible();
  expectPath(page, "/login");

  await choose(page, KO);
  await expect(page.getByRole("heading", { name: KO.login, level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: KO.login, level: 1 })).toBeVisible();

  // A failed login is answered by the server in the chosen language too.
  await page.getByRole("textbox", { name: "업무용 이메일" }).fill("nobody@lingua.test");
  await page.getByLabel("비밀번호").fill("not-the-password");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByRole("form", { name: KO.login }).getByRole("alert")).toHaveText("이메일 또는 비밀번호가 올바르지 않습니다.");
});

test("localStorage puts the language back when the cookie has been cleared", async ({ page, context }) => {
  await page.goto("/login");
  await choose(page, JA);
  await expect(page.getByRole("heading", { name: JA.login, level: 1 })).toBeVisible();
  await expectSaved(page, JA);

  await context.clearCookies();
  await page.reload();
  // The server answers in English (no cookie); the page then restores Japanese by itself.
  await expect(page.getByRole("heading", { name: JA.login, level: 1 })).toBeVisible();
  await expectSaved(page, JA);
});

test("the dashboard switches through all four languages and creates a project in the chosen one", async ({ page }) => {
  await page.goto("/signup");
  await page.getByRole("textbox", { name: "Agency name" }).fill(ACCOUNT.agency);
  await page.getByRole("textbox", { name: "Your name" }).fill(ACCOUNT.name);
  await page.getByRole("textbox", { name: "Work email" }).fill(ACCOUNT.email);
  await page.getByLabel("Password").fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: EN.projects, level: 1 })).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Main" });
  for (const language of [...SWITCH_ORDER, EN, JA]) {
    await choose(page, language);
    await expect(page.getByRole("heading", { name: language.projects, level: 1 }), language.code).toBeVisible();
    await expect(nav.getByRole("link")).toContainText([language.projects, language.settings]);
    await expectSaved(page, language);
    await page.reload();
    await expect(page.getByRole("heading", { name: language.projects, level: 1 }), `${language.code} after reload`).toBeVisible();
    expectPath(page, "/dashboard");
  }

  // Still in Japanese: the template list, and the project it creates, are in Japanese.
  await page.getByRole("link", { name: "新規プロジェクト" }).first().click();
  await expect(page.getByRole("heading", { name: "新規プロジェクト", level: 1 })).toBeVisible();
  await expect(page.locator('select[name="currency"]')).toHaveValue("JPY");
  await page.getByRole("textbox", { name: "クライアントの会社名" }).fill(PROJECT.client);
  await page.getByRole("textbox", { name: "プロジェクト名" }).fill(PROJECT.name);
  await page.getByRole("radio", { name: /Web サイト制作/ }).check();
  await page.getByRole("button", { name: "プロジェクトを作成" }).click();

  await expect(page.getByRole("heading", { name: PROJECT.name, level: 1 })).toBeVisible();
  projectPath = new URL(page.url()).pathname;
  await expect(page.getByTestId("checklist-item")).toHaveCount(5);
  await expect(page.getByTestId("checklist-item").first()).toContainText("ロゴファイルをアップロード");
  await expect(page.getByRole("heading", { name: "オンボーディングチェックリスト" })).toBeVisible();
  await expect(page.getByTestId("link-state")).toHaveText("有効");
  portalUrl = await page.getByRole("textbox", { name: "クライアントポータルのリンク" }).inputValue();
  expect(portalUrl).toMatch(PORTAL_URL_PATTERN);

  // Onboarding, milestone and invoice panels of the project, in Spanish.
  await choose(page, ES);
  await expect(page.getByRole("heading", { name: "Lista de onboarding" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hitos", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Facturas", exact: true })).toBeVisible();
  await expect(page.getByTestId("link-state")).toHaveText("Activo");
  expectPath(page, projectPath);
});

test("the client portal switches through all four languages on its own, without an account", async ({ browser }) => {
  // A separate browser with no cookies and no storage, as the agency's client would have.
  const context = await browser.newContext();
  const client = await context.newPage();
  await client.goto(portalUrl);

  await expect(client.getByRole("heading", { name: PROJECT.name, level: 1 })).toBeVisible();
  await expect(client.getByTestId("portal-progress")).toContainText(EN.progress);
  await expect(menu(client)).toHaveValue("en");
  const path = new URL(portalUrl).pathname;

  for (const language of [...SWITCH_ORDER, EN, ES]) {
    await choose(client, language);
    await expect(client.getByTestId("portal-progress"), language.code).toContainText(language.progress);
    await expect(client.getByRole("link", { name: language.milestones })).toBeVisible();
    await expectSaved(client, language);
    await client.reload();
    await expect(client.getByTestId("portal-progress"), `${language.code} after reload`).toContainText(language.progress);
    expectPath(client, path);
  }

  // In Spanish: the other two tabs, and the server's answer to a submitted item.
  await client.getByRole("link", { name: ES.milestones }).click();
  await expect(client.getByText("Todavía no está listo para revisar.").first()).toBeVisible();
  await client.getByRole("link", { name: "Facturas" }).click();
  await expect(client.getByText("Calendario de pagos de este proyecto.")).toBeVisible();
  await client.getByRole("link", { name: "Onboarding" }).click();
  await client.getByRole("button", { name: "Marcar como hecho" }).click();
  await expect(client.getByTestId("portal-progress")).toContainText("1 de 9 pasos completados");

  // A link that does not work still offers the menu.
  await client.goto(`/p/${"x".repeat(43)}`);
  await expect(client.getByRole("heading", { name: ES.unavailable, level: 1 })).toBeVisible();
  await choose(client, JA);
  await expect(client.getByRole("heading", { name: JA.unavailable, level: 1 })).toBeVisible();
  await context.close();
});

test("legal pages keep the English original for Japanese and Spanish readers", async ({ page, context }) => {
  for (const language of [JA, ES]) {
    await setLanguageCookie(context, language);
    await page.goto("/refund");
    await expect(page.getByRole("heading", { name: "Refund Policy", level: 1 })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("within 7 days of the charge");
    await expect(page.getByRole("main")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("legal-english-only")).toBeVisible();
    await expect(menu(page)).toHaveValue(language.code);
  }
  // The footer around it is still in the reader's language.
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Política de reembolsos" })).toHaveAttribute("href", "/refund");

  await setLanguageCookie(context, EN);
  await page.goto("/terms");
  await expect(page.getByRole("heading", { name: "Terms of Service", level: 1 })).toBeVisible();
  await expect(page.getByTestId("legal-english-only")).toHaveCount(0);
});

test.describe("on a 375px phone", () => {
  test.use({ viewport: MOBILE });

  test("no screen scrolls sideways in any language, and the language menu stays in the header", async ({ page, context, browser }) => {
    test.setTimeout(240_000);

    await test.step("public pages", async () => {
      for (const language of LANGUAGES) {
        await setLanguageCookie(context, language);
        for (const path of ["/", "/login", "/signup", "/terms", "/privacy", "/refund"]) {
          const label = `${language.code} ${path}`;
          await page.goto(path);
          await expectMenuInsideHeader(page, label);
          await expect(page.getByRole("contentinfo"), label).toBeVisible();
          await expectNoSidewaysScroll(page, label);
        }
      }
    });

    await test.step("switching on the phone itself works and is kept", async () => {
      await setLanguageCookie(context, EN);
      await page.goto("/");
      for (const language of SWITCH_ORDER) {
        await choose(page, language);
        await expect(page.getByRole("heading", { level: 1 })).toContainText(language.hero);
        await expectNoSidewaysScroll(page, `${language.code} / after switching`);
      }
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toContainText(ES.hero);
      // The phone header shows the short code; the full names are in the menu.
      await expect(page.locator(".lang-switch")).toContainText("es");
    });

    await test.step("dashboard", async () => {
      await setLanguageCookie(context, EN);
      await logIn(page);
      for (const language of LANGUAGES) {
        await setLanguageCookie(context, language);
        for (const path of ["/dashboard", "/dashboard/projects/new", projectPath, "/dashboard/settings", "/dashboard/billing"]) {
          const label = `${language.code} ${path}`;
          await page.goto(path);
          await expectMenuInsideHeader(page, label);
          await expect(page.getByRole("main").getByRole("heading", { level: 1 }), label).toBeVisible();
          await expectNoSidewaysScroll(page, label);
        }
      }
    });

    await test.step("client portal", async () => {
      const clientContext = await browser.newContext({ viewport: MOBILE });
      const client = await clientContext.newPage();
      for (const language of LANGUAGES) {
        await setLanguageCookie(clientContext, language);
        for (const tab of ["onboarding", "milestones", "invoices"]) {
          const label = `${language.code} portal ${tab}`;
          await client.goto(`${portalUrl}?tab=${tab}`);
          await expectMenuInsideHeader(client, label);
          await expect(client.getByTestId("portal-progress"), label).toBeVisible();
          await expectNoSidewaysScroll(client, label);
        }
        await client.goto(`/p/${"x".repeat(43)}`);
        await expectMenuInsideHeader(client, `${language.code} portal unavailable`);
        await expectNoSidewaysScroll(client, `${language.code} portal unavailable`);
      }
      await clientContext.close();
    });
  });
});
