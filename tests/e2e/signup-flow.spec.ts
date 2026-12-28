import { expect, test, type BrowserContext, type Locator } from "@playwright/test";
import { BASE_URL } from "./env";

const MOBILE = { width: 375, height: 812 };
const korean = (context: BrowserContext) => context.addCookies([{ name: "lang", value: "ko", url: BASE_URL }]);

/** Words of the element that are drawn across more than one line, i.e. broken in the middle. */
const brokenWords = (element: Locator) =>
  element.evaluate((node) => {
    const broken: string[] = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      for (const match of (text.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, match.index);
        range.setEnd(text, match.index + match[0].length);
        const lines = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)));
        if (lines.size > 1) broken.push(match[0]);
      }
    }
    return broken;
  });

test.describe("Korean landing page on a 375px phone", () => {
  test.use({ viewport: MOBILE });

  test("the hero reads at a glance and no word is cut in half", async ({ page, context }) => {
    await korean(context);
    await page.goto("/");

    const badge = page.getByTestId("hero-badge");
    const title = page.getByRole("heading", { level: 1 });
    const subtitle = page.getByTestId("hero-subtitle");
    await expect(badge).toHaveText("외주·에이전시 전용 고객 포털");
    await expect(title).toHaveText("자료 요청 · 시안 승인 · 잔금 안내까지, 링크 하나로.");
    await expect(subtitle).toContainText("고객은 가입 없이 링크만 열면 됩니다.");

    const style = await title.evaluate((node) => {
      const computed = getComputedStyle(node);
      return { size: Number.parseFloat(computed.fontSize), wordBreak: computed.wordBreak, overflowWrap: computed.overflowWrap };
    });
    expect(style.size).toBeGreaterThanOrEqual(28);
    expect(style.size).toBeLessThanOrEqual(32);
    expect(style).toMatchObject({ wordBreak: "keep-all", overflowWrap: "break-word" });

    // Every word sits whole on one line, in the hero and in the rest of the page.
    for (const block of [badge, title, subtitle, page.getByRole("main")]) expect(await brokenWords(block)).toEqual([]);

    // The badge comes first, then the title, then the subtitle, all inside the screen.
    const boxes = await Promise.all([badge, title, subtitle].map((part) => part.boundingBox()));
    expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y);
    expect(boxes[1]!.y + boxes[1]!.height).toBeLessThanOrEqual(boxes[2]!.y);
    for (const box of boxes) expect(box!.x + box!.width).toBeLessThanOrEqual(MOBILE.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test("the pricing section names the payment method and every plan has a start button", async ({ page, context }) => {
    await korean(context);
    await page.goto("/");
    await expect(page.getByTestId("pricing-payment")).toHaveText(/^\S+ 글로벌 안전 결제 \(신용카드 · Apple Pay 지원\)$/);
    await expect(page.getByRole("link", { name: "Free 시작하기" })).toHaveAttribute("href", "/signup");
    await expect(page.getByRole("link", { name: "Pro 시작하기" })).toHaveAttribute("href", "/signup?plan=pro");
    await expect(page.getByRole("link", { name: "Agency 시작하기" })).toHaveAttribute("href", "/signup?plan=agency");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});

test.describe("social login", () => {
  test("Google, Microsoft, GitHub and Kakao buttons sit above the email form on the login and signup pages", async ({ page, context }) => {
    const buttons = page.getByTestId("social-login").getByRole("link");
    for (const path of ["/login", "/signup"]) {
      await page.goto(path);
      await expect(buttons, path).toHaveText(["Continue with Google", "Continue with Microsoft", "Continue with GitHub", "Continue with Kakao"]);
      for (const [index, provider] of ["google", "microsoft", "github", "kakao"].entries()) {
        await expect(buttons.nth(index), path).toHaveAttribute("href", `/api/auth/oauth/${provider}`);
      }
      await expect(buttons.nth(0), path).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(buttons.nth(1), path).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(buttons.nth(2), path).toHaveCSS("background-color", "rgb(36, 41, 47)");
      await expect(buttons.nth(3), path).toHaveCSS("background-color", "rgb(254, 229, 0)");

      // One under the other, all of them above the first field of the form.
      const boxes = await Promise.all((await buttons.all()).map((button) => button.boundingBox()));
      const firstField = await page.getByRole("textbox").first().boundingBox();
      for (const [index, box] of boxes.entries()) {
        if (index > 0) expect(box!.y, path).toBeGreaterThanOrEqual(boxes[index - 1]!.y + boxes[index - 1]!.height);
        expect(box!.y + box!.height, path).toBeLessThan(firstField!.y);
      }
    }

    // The old warning is gone from the signup form.
    await expect(page.getByTestId("signup-no-recovery")).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText(/password reset|email verification/i);

    // Korean readers get Kakao first; the plan in the link rides along on every button.
    await korean(context);
    await page.goto("/signup?plan=agency");
    await expect(buttons).toHaveText(["카카오 로그인", "Google 로그인", "Microsoft 로그인", "GitHub 로그인"]);
    for (const [index, provider] of ["kakao", "google", "microsoft", "github"].entries()) {
      await expect(buttons.nth(index)).toHaveAttribute("href", `/api/auth/oauth/${provider}?plan=agency`);
    }
    await expect(buttons.first()).toHaveCSS("background-color", "rgb(254, 229, 0)");
    await expect(page.getByRole("main")).not.toContainText("비밀번호 재설정");
    await page.goto("/login");
    await expect(buttons.first()).toHaveText("카카오 로그인");
  });

  test("every login and signup field shows an example in the reader's language", async ({ page, context }) => {
    const examples = {
      en: { agency: "Acme Studio", name: "Jane Smith", email: "name@company.com", password: "Your password", newPassword: "At least 8 characters" },
      ko: { agency: "(주)오토덱", name: "홍길동", email: "name@company.com", password: "비밀번호 입력", newPassword: "8자 이상 입력" },
      ja: { agency: "株式会社オートデック", name: "山田 太郎", email: "name@company.com", password: "パスワードを入力", newPassword: "8文字以上で入力" },
      es: { agency: "Estudio Acme", name: "María García", email: "nombre@empresa.com", password: "Tu contraseña", newPassword: "Mínimo 8 caracteres" },
    };
    const placeholders = () => page.locator("form input:not([type=hidden])").evaluateAll((inputs) => inputs.map((input) => input.getAttribute("placeholder")));
    for (const [code, example] of Object.entries(examples)) {
      await context.addCookies([{ name: "lang", value: code, url: BASE_URL }]);
      await page.goto("/signup");
      expect(await placeholders(), `${code} /signup`).toEqual([example.agency, example.name, example.email, example.newPassword]);
      await page.goto("/login");
      expect(await placeholders(), `${code} /login`).toEqual([example.email, example.password]);
    }
    // An example is not a value: the fields are still empty and still required.
    for (const field of await page.locator("form input:not([type=hidden])").all()) {
      await expect(field).toHaveValue("");
      await expect(field).toHaveAttribute("required", "");
    }
  });

  test("starting a login sends the browser to the provider with a state it also keeps in a cookie", async ({ request }) => {
    for (const [provider, authorize] of [
      ["google", "https://accounts.google.com/o/oauth2/v2/auth"],
      ["microsoft", "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"],
      ["github", "https://github.com/login/oauth/authorize"],
      ["kakao", "https://kauth.kakao.com/oauth/authorize"],
    ] as const) {
      const response = await request.get(`/api/auth/oauth/${provider}?plan=pro`, { maxRedirects: 0 });
      expect(response.status(), provider).toBe(307);
      const target = new URL(response.headers().location);
      expect(target.origin + target.pathname, provider).toBe(authorize);
      expect(target.searchParams.get("redirect_uri"), provider).toBe(`${BASE_URL}/api/auth/oauth/${provider}/callback`);
      expect(target.searchParams.get("response_type")).toBe("code");
      expect(target.searchParams.get("client_id"), provider).toBe(`e2e-${provider}-${provider === "kakao" ? "rest-api-key" : "client-id"}`);
      expect(target.toString(), provider).not.toContain("secret");
      const state = target.searchParams.get("state")!;
      expect(state.length, provider).toBeGreaterThanOrEqual(43);

      const cookie = response.headers()["set-cookie"];
      expect(cookie, provider).toContain(`cp_oauth_state=${provider}.${state}.pro`);
      expect(cookie, provider).toMatch(/HttpOnly/i);
      expect(cookie, provider).toMatch(/SameSite=lax/i);
      expect(cookie, provider).toMatch(/Path=\/api\/auth\/oauth/i);
    }
    expect((await request.get("/api/auth/oauth/facebook", { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get("/api/auth/oauth/facebook/callback?code=x&state=y", { maxRedirects: 0 })).status()).toBe(404);
  });

  test("a callback without the matching state is refused and signs nobody in", async ({ page, context }) => {
    await page.goto("/api/auth/oauth/google/callback?code=anything&state=forged");
    await expect(page).toHaveURL(/\/login\?error=oauthState&provider=Google$/);
    await expect(page.getByTestId("auth-notice")).toHaveText("The Google sign-in request expired. Please start again.");

    for (const [provider, name] of [
      ["microsoft", "Microsoft"],
      ["github", "GitHub"],
    ]) {
      await page.goto(`/api/auth/oauth/${provider}/callback?code=anything&state=forged`);
      await expect(page).toHaveURL(new RegExp(`/login\\?error=oauthState&provider=${name}$`));
      await expect(page.getByTestId("auth-notice")).toHaveText(`The ${name} sign-in request expired. Please start again.`);
    }

    // Even a state that this browser was really given does not survive a second use.
    const started = await page.request.get("/api/auth/oauth/kakao?plan=pro", { maxRedirects: 0 });
    const state = new URL(started.headers().location).searchParams.get("state")!;
    await page.goto(`/api/auth/oauth/kakao/callback?error=access_denied&state=${state}`);
    await expect(page).toHaveURL(/\/login\?error=oauthCancelled&provider=Kakao&plan=pro$/);
    await expect(page.getByTestId("auth-notice")).toHaveText("Kakao sign-in was cancelled. Try again or use your email.");
    await expect(page.getByTestId("selected-plan")).toContainText("Pro plan selected ($49/month)");
    await page.goto(`/api/auth/oauth/kakao/callback?error=access_denied&state=${state}`);
    await expect(page).toHaveURL(/\/login\?error=oauthState&provider=Kakao$/);

    const cookies = await context.cookies();
    expect(cookies.map((cookie) => cookie.name)).not.toContain("cp_session");
    expect(cookies.map((cookie) => cookie.name)).not.toContain("cp_oauth_state");

    // The notice is chosen from a fixed list; nothing typed into the address bar is shown.
    await page.goto("/login?error=oauthFailed&provider=%3Cb%3EEvil%3C%2Fb%3E");
    await expect(page.getByRole("heading", { name: "Log in to ClientPort" })).toBeVisible();
    await expect(page.getByTestId("auth-notice")).toHaveCount(0);
    await page.goto("/login?error=somethingElse&provider=Google");
    await expect(page.getByRole("heading", { name: "Log in to ClientPort" })).toBeVisible();
    await expect(page.getByTestId("auth-notice")).toHaveCount(0);
  });
});

test("choosing Pro on the landing page leads through signup straight to checkout", async ({ page, context }) => {
  await korean(context);
  await page.goto("/");
  await page.getByRole("link", { name: "Pro 시작하기" }).click();
  await expect(page).toHaveURL(/\/signup\?plan=pro$/);
  await expect(page.getByTestId("selected-plan")).toContainText("Pro 플랜($49/월)을 선택했습니다.");
  // Changing one's mind about having an account keeps the plan.
  await expect(page.getByRole("link", { name: "로그인", exact: true })).toHaveAttribute("href", "/login?plan=pro");

  await page.getByRole("textbox", { name: "에이전시 이름" }).fill("Plan Studio");
  await page.getByRole("textbox", { name: "이름", exact: true }).fill("Hana");
  await page.getByRole("textbox", { name: "업무용 이메일" }).fill("hana@plan.test");
  await page.getByLabel("비밀번호").fill("a-long-password");
  await page.getByRole("button", { name: "계정 만들기" }).click();

  await expect(page).toHaveURL(/\/dashboard\/billing\?plan=pro$/);
  await expect(page.getByTestId("current-plan")).toHaveText("Free");
  const banner = page.getByTestId("selected-plan-banner");
  await expect(banner.getByRole("heading")).toHaveText("Pro 플랜 결제를 이어서 진행하세요");
  const checkout = new URL((await banner.getByRole("link", { name: "결제 계속하기" }).getAttribute("href"))!);
  expect(checkout.origin + checkout.pathname).toBe("https://checkout.example.test/pro");
  expect(checkout.searchParams.get("prefilled_email")).toBe("hana@plan.test");
  expect(checkout.searchParams.get("client_reference_id")).toBeTruthy();
  await expect(page.getByTestId("plan-card-pro")).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("plan-card-pro")).toContainText("선택한 플랜");
  await expect(page.getByTestId("plan-card-agency")).not.toHaveAttribute("data-selected", "true");

  // Already signed in: the same kind of link skips the form.
  await page.goto("/signup?plan=agency");
  await expect(page).toHaveURL(/\/dashboard\/billing\?plan=agency$/);
  await expect(page.getByTestId("selected-plan-banner").getByRole("heading")).toHaveText("Agency 플랜 결제를 이어서 진행하세요");

  // Logging in with a plan in the link ends at checkout too; an unknown plan is ignored.
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/login?plan=agency");
  await page.getByRole("textbox", { name: "업무용 이메일" }).fill("hana@plan.test");
  await page.getByLabel("비밀번호").fill("a-long-password");
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/billing\?plan=agency$/);
  await page.goto("/dashboard/billing?plan=enterprise");
  await expect(page.getByTestId("current-plan")).toHaveText("Free");
  await expect(page.getByTestId("selected-plan-banner")).toHaveCount(0);
});
