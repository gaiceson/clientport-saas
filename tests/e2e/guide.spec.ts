import { expect, test, type Locator, type Page } from "@playwright/test";
import { BASE_URL } from "./env";

const SUPPORT_EMAIL = "support@aiautodeck.com";
const MOBILE = { width: 375, height: 740 };

/** What the guide and the support menu say, per language. */
const GUIDE = {
  en: {
    guide: "User guide",
    contact: "Contact us",
    help: "Help",
    fullGuide: "See the full user guide →",
    terms: ["Portal link", "Milestone", "Feedback request"],
    steps: ["Set your brand and logo", "Create a project", "Add milestones and files", "Share the portal link"],
    go: "Go there →",
    preview: "A client who receives the link sees a progress page like this, with no sign-up.",
    legal: ["Terms of Service", "Privacy Policy", "Refund Policy"],
  },
  ko: {
    guide: "이용 가이드",
    contact: "문의하기",
    help: "도움말",
    fullGuide: "전체 이용 가이드 보기 →",
    terms: ["포털 링크", "마일스톤", "피드백 요청"],
    steps: ["브랜드·로고 설정", "프로젝트 생성", "마일스톤·파일 등록", "포털 링크 공유"],
    go: "바로 이동 →",
    preview: "링크를 받은 고객은 별도 가입 없이 이런 진행현황 화면을 봅니다.",
    legal: ["이용약관", "개인정보처리방침", "환불 정책"],
  },
  ja: {
    guide: "ご利用ガイド",
    contact: "お問い合わせ",
    help: "ヘルプ",
    fullGuide: "ご利用ガイドをすべて見る →",
    terms: ["ポータルリンク", "マイルストーン", "フィードバック依頼"],
    steps: ["ブランドとロゴを設定", "プロジェクトを作成", "マイルストーンとファイルを登録", "ポータルリンクを共有"],
    go: "移動する →",
    preview: "リンクを受け取ったクライアントは、登録なしでこのような進捗画面を見ます。",
    legal: null,
  },
  es: {
    guide: "Guía de uso",
    contact: "Contacto",
    help: "Ayuda",
    fullGuide: "Ver la guía completa →",
    terms: ["Enlace del portal", "Hito", "Solicitud de feedback"],
    steps: ["Configura tu marca y logotipo", "Crea un proyecto", "Añade hitos y archivos", "Comparte el enlace del portal"],
    go: "Ir ahora →",
    preview: "El cliente que recibe el enlace ve una página de progreso como esta, sin registrarse.",
    legal: null,
  },
} as const;

type Code = keyof typeof GUIDE;
const CODES = Object.keys(GUIDE) as Code[];

async function expectNoSidewaysScroll(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, label).toBe(0);
}

/** The element lies inside the screen, left to right. */
async function expectInsideScreen(page: Page, target: Locator, label: string) {
  const box = await target.boundingBox();
  expect(box, label).not.toBeNull();
  expect(box!.x, label).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, label).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test("the dashboard offers a user guide, a contact dialog and quick help in four languages", async ({ page, context }) => {
  const sidebar = page.getByTestId("sidebar");
  const support = page.getByTestId("support-nav");
  const dialog = page.getByTestId("contact-dialog");
  const panel = page.getByTestId("help-panel");
  const tips = page.getByTestId("help-tip");

  await test.step("sign up", async () => {
    await page.goto("/signup");
    await page.getByRole("textbox", { name: "Agency name" }).fill("Helpful Studio");
    await page.getByRole("textbox", { name: "Your name" }).fill("Gil");
    await page.getByRole("textbox", { name: "Work email" }).fill("gil@guide.test");
    await page.getByLabel("Password").fill("a-long-password");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  await test.step("the sidebar has a support area under the main menu", async () => {
    await expect(sidebar.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["Projects", "Settings", "Plan and billing"]);
    await expect(sidebar.getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
    await expect(support.getByRole("link", { name: GUIDE.en.guide })).toHaveAttribute("href", "/dashboard/guide");
    await expect(support.getByRole("button", { name: GUIDE.en.contact })).toBeVisible();

    // The support area sits below the main menu, with the small legal links last.
    const mainBox = await sidebar.getByRole("navigation", { name: "Main" }).boundingBox();
    const supportBox = await support.boundingBox();
    const legal = sidebar.getByTestId("support-legal");
    const legalBox = await legal.boundingBox();
    expect(supportBox!.y).toBeGreaterThan(mainBox!.y + mainBox!.height - 1);
    expect(legalBox!.y).toBeGreaterThan(supportBox!.y + supportBox!.height - 1);
    await expect(legal.getByRole("link")).toHaveText([...GUIDE.en.legal]);
    for (const [index, path] of ["/terms", "/privacy", "/refund"].entries()) {
      await expect(legal.getByRole("link").nth(index)).toHaveAttribute("href", path);
    }
  });

  await test.step("“Contact us” opens a dialog with the support address", async () => {
    await expect(dialog).toBeHidden();
    await support.getByRole("button", { name: GUIDE.en.contact }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: GUIDE.en.contact })).toBeVisible();
    await expect(dialog.getByTestId("support-email")).toHaveText(SUPPORT_EMAIL);
    await expect(dialog.getByTestId("support-email")).toHaveAttribute("href", `mailto:${SUPPORT_EMAIL}`);
    await expect(dialog.getByRole("link", { name: "Write an email" })).toHaveAttribute("href", `mailto:${SUPPORT_EMAIL}`);
    await expect(dialog.getByRole("button", { name: "Copy address" })).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();

    await support.getByRole("button", { name: GUIDE.en.contact }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  await test.step("“?” shows three tips for the page you are on", async () => {
    const help = page.getByTestId("help-button");
    const tipsOn: Record<string, string[]> = {};
    for (const [path, screen] of [
      ["/dashboard", "projects"],
      ["/dashboard/projects/new", "newProject"],
      ["/dashboard/settings", "settings"],
      ["/dashboard/billing", "billing"],
    ] as const) {
      await page.goto(path);
      await expect(panel).toHaveCount(0);
      await help.click();
      await expect(panel).toBeVisible();
      await expect(help).toHaveAttribute("aria-expanded", "true");
      await expect(panel).toHaveAttribute("data-context", screen);
      await expect(tips).toHaveCount(3);
      tipsOn[screen] = await tips.allTextContents();
      await expect(panel.getByTestId("help-guide-link")).toHaveText(GUIDE.en.fullGuide);
    }
    // Every page has its own three tips.
    expect(new Set(Object.values(tipsOn).flat()).size).toBe(12);
    expect(tipsOn.settings.join(" ")).toContain("Agency plan");

    // Escape closes the panel; the link in it leads to the guide.
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await help.click();
    await panel.getByTestId("help-guide-link").click();
    await expect(page).toHaveURL(/\/dashboard\/guide$/);
    await expect(page.getByRole("heading", { name: GUIDE.en.guide, level: 1 })).toBeVisible();
    await expect(panel).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: GUIDE.en.guide })).toHaveAttribute("aria-current", "page");
  });

  await test.step("the guide has its four parts", async () => {
    await page.goto("/dashboard/guide");
    await expect(page.getByTestId("guide-term").locator("dt")).toHaveText([...GUIDE.en.terms]);

    const steps = page.getByTestId("guide-step");
    await expect(steps.getByRole("heading")).toHaveText([...GUIDE.en.steps]);
    await expect(page.getByTestId("guide-step-go-1")).toHaveAttribute("href", "/dashboard/settings");
    await expect(page.getByTestId("guide-step-go-2")).toHaveAttribute("href", "/dashboard/projects/new");
    // Without a project, the two steps that happen on a project page lead to creating one.
    await expect(page.getByTestId("guide-step-go-3")).toHaveAttribute("href", "/dashboard/projects/new");
    await expect(page.getByTestId("guide-step-go-4")).toHaveAttribute("href", "/dashboard/projects/new");
    await expect(steps.nth(2)).toContainText("Create a project first.");
    await expect(steps.nth(0)).not.toContainText("Create a project first.");

    const preview = page.getByTestId("guide-preview");
    await expect(preview).toContainText(GUIDE.en.preview);
    await expect(preview.getByRole("figure")).toBeVisible();

    const faq = page.getByTestId("guide-faq");
    await expect(faq.locator("details")).toHaveCount(5);
    const answers = {
      access: "There is no account, login or password.",
      upload: "up to 10 MB per file, and each item keeps its 3 most recent files. A project holds up to 50 files and 200 MB in total.",
      team: "Not yet. Each agency currently has a single login.",
      plans: "1 on Free, 15 on Pro and unlimited on Agency.",
      data: "Archiving a project does not delete it.",
    };
    for (const [id, answer] of Object.entries(answers)) {
      const entry = page.getByTestId(`guide-faq-${id}`);
      await expect(entry.getByText(answer)).toBeHidden();
      await entry.locator("summary").click();
      await expect(entry.getByText(answer)).toBeVisible();
    }
    await expect(page.getByTestId("guide-faq-plans").getByRole("link", { name: "Plan and billing" })).toHaveAttribute("href", "/dashboard/billing");
    await expect(page.getByTestId("guide-faq-data").getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");

    await page.getByTestId("guide-contact").getByRole("button", { name: GUIDE.en.contact }).click();
    const guideDialog = page.getByTestId("guide-contact").getByTestId("contact-dialog");
    await expect(guideDialog.getByTestId("support-email")).toHaveText(SUPPORT_EMAIL);
    await page.keyboard.press("Escape");
    await expect(guideDialog).toBeHidden();
  });

  await test.step("all four languages, on a desktop and on a phone", async () => {
    for (const code of CODES) {
      const copy = GUIDE[code];
      await context.addCookies([{ name: "lang", value: code, url: BASE_URL }]);

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/dashboard/guide");
      await expect(page.getByRole("heading", { name: copy.guide, level: 1 }), code).toBeVisible();
      await expect(support.getByRole("link", { name: copy.guide }), code).toBeVisible();
      await expect(support.getByRole("button", { name: copy.contact }), code).toBeVisible();
      await expect(sidebar.getByTestId("support-legal").getByRole("link"), code).toHaveCount(3);
      if (copy.legal) await expect(sidebar.getByTestId("support-legal").getByRole("link"), code).toHaveText([...copy.legal]);
      await expect(page.getByTestId("guide-term").locator("dt"), code).toHaveText([...copy.terms]);
      await expect(page.getByTestId("guide-step").getByRole("heading"), code).toHaveText([...copy.steps]);
      await expect(page.getByTestId("guide-step-go-1"), code).toHaveText(copy.go);
      await expect(page.getByTestId("guide-preview"), code).toContainText(copy.preview);
      await expect(page.getByTestId("guide-faq").locator("details"), code).toHaveCount(5);
      await expectNoSidewaysScroll(page, `${code} desktop`);

      await page.setViewportSize(MOBILE);
      await page.goto("/dashboard/guide");
      await expect(page.getByRole("heading", { name: copy.guide, level: 1 }), code).toBeVisible();
      // On a phone the menu is a row under the header, and the legal links move below the page.
      await expect(support.getByRole("link", { name: copy.guide }), code).toBeVisible();
      await expect(support.getByRole("button", { name: copy.contact }), code).toBeVisible();
      await expect(sidebar.getByTestId("support-legal"), code).toBeHidden();
      await expect(page.getByTestId("support-legal").last(), code).toBeVisible();
      for (const entry of await page.getByTestId("guide-faq").locator("summary").all()) await entry.click();
      await expectNoSidewaysScroll(page, `${code} phone`);

      await page.getByTestId("help-button").click();
      await expect(panel, code).toBeVisible();
      await expect(page.getByTestId("help-button"), code).toHaveAccessibleName(copy.help);
      await expect(tips, code).toHaveCount(3);
      await expect(panel.getByTestId("help-guide-link"), code).toHaveText(copy.fullGuide);
      await expectInsideScreen(page, panel, `${code} help panel`);
      await expectNoSidewaysScroll(page, `${code} phone, help open`);
      await page.keyboard.press("Escape");

      await support.getByRole("button", { name: copy.contact }).click();
      await expect(dialog.first(), code).toBeVisible();
      await expect(dialog.first().getByTestId("support-email"), code).toHaveText(SUPPORT_EMAIL);
      await expectInsideScreen(page, dialog.first(), `${code} contact dialog`);
      await page.keyboard.press("Escape");
    }
    await context.addCookies([{ name: "lang", value: "en", url: BASE_URL }]);
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await test.step("with a project, steps 3 and 4 open it at the right section", async () => {
    await page.goto("/dashboard");
    await page.getByTestId("onboarding").getByRole("button", { name: "Try a sample portal" }).click();
    await expect(page).toHaveURL(/\/dashboard\/projects\/[^/]+$/);
    const projectPath = new URL(page.url()).pathname;

    await page.getByTestId("help-button").click();
    await expect(panel).toHaveAttribute("data-context", "project");
    await expect(tips.first()).toContainText("Copy the client portal link");

    await page.goto("/dashboard/guide");
    await expect(page.getByTestId("guide-step-go-3")).toHaveAttribute("href", `${projectPath}#milestones-heading`);
    await expect(page.getByTestId("guide-step-go-4")).toHaveAttribute("href", `${projectPath}#portal-heading`);
    await expect(page.getByTestId("guide-step").nth(2)).not.toContainText("Create a project first.");
    await page.getByTestId("guide-step-go-4").click();
    await expect(page).toHaveURL(new RegExp(`${projectPath}#portal-heading$`));
    await expect(page.getByTestId("portal-url").locator("visible=true")).toBeVisible();
  });
});
