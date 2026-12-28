import { expect, test, type Page } from "@playwright/test";
import { BASE_URL } from "./env";

/** A checklist item or milestone card, found by its heading. */
const card = (page: Page, title: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

/** What the empty dashboard says, per language. */
const ONBOARDING = {
  en: {
    heading: "No projects yet",
    intro: "Give each client one private portal link",
    steps: ["Create a project", "Send the client portal link", "Track progress, collect files, get approvals"],
    create: "Create your first project",
    sample: "Try a sample portal",
  },
  ko: {
    heading: "아직 프로젝트가 없습니다",
    intro: "고객별 전용 포털 링크를 만들어 진행 단계, 자료 요청, 승인까지 카톡·메일 없이 한곳에서 공유하세요.",
    steps: ["프로젝트 생성", "고객 포털 링크 전달", "단계별 진행 · 자료 수령 · 승인 완료"],
    create: "첫 프로젝트 만들기",
    sample: "샘플 포털 체험하기",
  },
  ja: {
    heading: "プロジェクトはまだありません",
    intro: "クライアントごとに専用ポータルのリンクを作成し",
    steps: ["プロジェクトを作成", "クライアントポータルのリンクを送る", "進行管理・資料の受け取り・承認まで完了"],
    create: "最初のプロジェクトを作成",
    sample: "サンプルポータルを試す",
  },
  es: {
    heading: "Aún no hay proyectos",
    intro: "Crea un enlace de portal privado para cada cliente",
    steps: ["Crea un proyecto", "Envía el enlace del portal al cliente", "Sigue el avance, recibe archivos y cierra aprobaciones"],
    create: "Crea tu primer proyecto",
    sample: "Probar un portal de ejemplo",
  },
} as const;

test("a new agency is shown how the product works, and can try a sample portal in one click", async ({ page, context, browser }) => {
  await test.step("sign up", async () => {
    await page.goto("/signup");
    await page.getByRole("textbox", { name: "Agency name" }).fill("Onboard Studio");
    await page.getByRole("textbox", { name: "Your name" }).fill("Noa");
    await page.getByRole("textbox", { name: "Work email" }).fill("noa@onboard.test");
    await page.getByLabel("Password").fill("a-long-password");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  const onboarding = page.getByTestId("onboarding");

  await test.step("the empty dashboard leads with the three steps instead of four zeros", async () => {
    await expect(onboarding.getByRole("heading", { name: ONBOARDING.en.heading })).toBeVisible();
    await expect(page.getByTestId("dashboard-stats")).toHaveCount(0);
    await expect(page.getByTestId("project-row")).toHaveCount(0);

    await expect(page.getByTestId("onboarding-intro")).toContainText(ONBOARDING.en.intro);
    await expect(onboarding.getByTestId("onboarding-step").getByRole("heading")).toHaveText([...ONBOARDING.en.steps]);
    await expect(onboarding.getByRole("link", { name: ONBOARDING.en.create })).toHaveAttribute("href", "/dashboard/projects/new");
    await expect(onboarding.getByRole("button", { name: ONBOARDING.en.sample })).toBeEnabled();

    // The card is the first thing on the page: nothing but the page title sits above it.
    const [title, cardBox] = await Promise.all([page.getByRole("heading", { level: 1 }).boundingBox(), onboarding.boundingBox()]);
    expect(cardBox!.y - (title!.y + title!.height)).toBeLessThan(60);
  });

  await test.step("it reads the same way in all four languages, also on a 375px phone", async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const [code, text] of Object.entries(ONBOARDING)) {
      await context.addCookies([{ name: "lang", value: code, url: BASE_URL }]);
      await page.goto("/dashboard");
      await expect(onboarding.getByRole("heading", { name: text.heading }), code).toBeVisible();
      await expect(page.getByTestId("onboarding-intro"), code).toContainText(text.intro);
      await expect(onboarding.getByTestId("onboarding-step").getByRole("heading"), code).toHaveText([...text.steps]);
      await expect(onboarding.getByRole("link", { name: text.create }), code).toBeVisible();
      await expect(onboarding.getByRole("button", { name: text.sample }), code).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${code} sideways scroll`).toBe(true);
    }
    await context.addCookies([{ name: "lang", value: "en", url: BASE_URL }]);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/dashboard");
  });

  await test.step("one click creates the sample and opens the agency's view of it", async () => {
    await onboarding.getByRole("button", { name: ONBOARDING.en.sample }).click();
    await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample · Website redesign");

    const banner = page.getByTestId("sample-banner");
    await expect(banner.getByRole("heading")).toHaveText("This is a sample project");
    await expect(page.getByTestId("link-state")).toHaveText("Active");
    await expect(card(page, "Wireframes").getByTestId("milestone-status")).toHaveText("Awaiting approval");
    // One of nine steps is done already: the written answer.
    await expect(page.getByTestId("project-progress")).toContainText("11%");
  });

  const projectUrl = page.url();

  await test.step("the client portal opens from the banner, with no login, and what the client does comes back", async () => {
    const link = page.getByTestId("sample-open-portal");
    await expect(link).toHaveAttribute("target", "_blank");
    const href = await link.getAttribute("href");
    expect(href).toMatch(/^\/p\/[A-Za-z0-9_-]{43}$/);

    // A separate browser with no cookies: this is what the agency's client would see.
    const clientContext = await browser.newContext();
    const client = await clientContext.newPage();
    await client.goto(href!);
    await expect(client.getByRole("heading", { level: 1 })).toContainText("Sample · Website redesign");
    await client.getByRole("link", { name: /Milestones/ }).click();
    const wireframes = card(client, "Wireframes");
    await expect(wireframes).toHaveAttribute("data-status", "in_review");
    await expect(wireframes).toContainText("Wireframes for the home and services pages.");
    await client.getByRole("form", { name: "Approve: Wireframes" }).getByRole("button", { name: "Approve" }).click();
    await expect(wireframes).toHaveAttribute("data-status", "approved");
    await clientContext.close();

    await page.reload();
    await expect(card(page, "Wireframes").getByTestId("milestone-status")).toHaveText("Approved");
  });

  await test.step("with a project the dashboard goes back to numbers and a list", async () => {
    await page.goto("/dashboard");
    await expect(page.getByTestId("dashboard-stats")).toBeVisible();
    await expect(onboarding).toHaveCount(0);
    const row = page.getByTestId("project-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Sample · Website redesign");
    await expect(row.getByText("Sample", { exact: true })).toBeVisible();
  });

  await test.step("on the Free plan the sample makes room for the first real project", async () => {
    await page.goto("/dashboard/projects/new");
    await page.getByRole("textbox", { name: "Client company name" }).fill("Real Client");
    await page.getByRole("textbox", { name: "Project name" }).fill("Real website");
    await page.getByRole("radio", { name: /Website build/ }).check();
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]{36}$/);
    expect(page.url()).not.toBe(projectUrl);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Real website");
    await expect(page.getByTestId("sample-banner")).toHaveCount(0);

    await page.goto("/dashboard");
    const rows = page.getByTestId("project-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "Sample · Website redesign" })).toContainText("Archived");
    await expect(rows.filter({ hasText: "Real website" })).toContainText("Active");

    // The archived sample no longer advertises a portal.
    await page.goto(projectUrl);
    await expect(page.getByTestId("sample-banner")).toHaveCount(0);
  });
});
