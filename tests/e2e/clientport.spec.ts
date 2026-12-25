import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { sign } from "../../src/lib/billing/signature";
import { ADMIN, SERVER_ENV } from "./env";

/** A checklist item or milestone card, found by its heading. */
const card = (page: Page, title: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

const expectProgress = (page: Page, done: number, total = 9) =>
  expect(page.getByRole("progressbar", { name: `${done} of ${total} steps complete` })).toBeVisible();

async function login(page: Page) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Work email" }).fill(ADMIN.email);
  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
}

async function createProject(page: Page, input: { client: string; name: string; budget?: string }) {
  await page.goto("/dashboard/projects/new");
  await page.getByRole("textbox", { name: "Client company name" }).fill(input.client);
  await page.getByRole("textbox", { name: "Project name" }).fill(input.name);
  await page.getByRole("radio", { name: /Website build/ }).check();
  if (input.budget) await page.getByRole("textbox", { name: /Project budget/ }).fill(input.budget);
  await page.getByRole("button", { name: "Create project" }).click();
}

async function sendStripeEvent(request: APIRequestContext, event: object, secret = SERVER_ENV.STRIPE_WEBHOOK_SECRET) {
  const body = JSON.stringify(event);
  return request.post("/api/webhooks/billing", {
    data: body,
    headers: { "content-type": "application/json", "stripe-signature": sign.stripe(body, secret) },
  });
}

test.describe.configure({ mode: "serial" });

test("the dashboard requires a login", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByRole("textbox", { name: "Work email" }).fill(ADMIN.email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("form", { name: "Log in to ClientPort" }).getByRole("alert")).toHaveText("Email or password is incorrect.");
  await expect(page).toHaveURL(/\/login$/);
});

test("admin creates a project, the client completes onboarding and approves, and plan limits apply", async ({ page, browser, request }) => {
  // The client gets a separate browser context with no cookies: the link alone must be enough.
  const clientContext = await browser.newContext();
  const client = await clientContext.newPage();
  let portalUrl = "";
  let projectUrl = "";

  await test.step("admin logs in to an empty dashboard", async () => {
    await login(page);
    await expect(page.getByRole("heading", { name: "No projects yet" })).toBeVisible();
  });

  await test.step("admin creates a project from the website template", async () => {
    await createProject(page, { client: "Acme Inc.", name: "Acme website", budget: "10000" });
    await expect(page.getByRole("heading", { name: "Acme website", level: 1 })).toBeVisible();
    projectUrl = page.url();
    expect(projectUrl).toMatch(/\/dashboard\/projects\/[0-9a-f-]{36}$/);

    await expect(page.getByTestId("link-state")).toHaveText("Active");
    portalUrl = await page.getByRole("textbox", { name: "Client portal link" }).inputValue();
    expect(portalUrl).toMatch(/^http:\/\/localhost:3100\/p\/[A-Za-z0-9_-]{43}$/);

    await expect(page.getByTestId("checklist-item")).toHaveCount(5);
    await expect(page.getByTestId("milestone")).toHaveCount(4);
    await expect(page.getByTestId("invoice")).toHaveCount(3);
    await expect(page.getByTestId("project-progress")).toContainText("0%");
  });

  await test.step("client opens the portal link without logging in", async () => {
    await client.goto(portalUrl);
    await expect(client.getByRole("heading", { name: "Acme website", level: 1 })).toBeVisible();
    await expect(client.getByTestId("portal-agency")).toHaveText("Northwind Studio");
    await expect(client.getByText("Prepared for Acme Inc.")).toBeVisible();
    await expectProgress(client, 0);
    expect(await clientContext.cookies()).toEqual([]);
    // Free plan: ClientPort styling, not the agency's.
    await expect(client.getByTestId("portal")).toHaveAttribute("data-branded", "false");
  });

  await test.step("client completes the onboarding checklist and progress updates each time", async () => {
    const logo = client.getByRole("form", { name: "Upload your logo files" });
    await logo.locator('input[type="file"]').setInputFiles({ name: "acme-logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg>acme</svg>") });
    await logo.getByRole("button", { name: "Upload file", exact: true }).click();
    await expect(card(client, "Upload your logo files")).toHaveAttribute("data-status", "done");
    await expectProgress(client, 1);

    const registration = client.getByRole("form", { name: "Upload your business registration" });
    await registration.locator('input[type="file"]').setInputFiles({ name: "registration.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") });
    await registration.getByRole("button", { name: "Upload file", exact: true }).click();
    await expectProgress(client, 2);

    const about = client.getByRole("form", { name: "Describe your business in a few sentences" });
    await about.getByRole("textbox", { name: "Your answer" }).fill("We sell industrial anvils to coyotes.");
    await about.getByRole("button", { name: "Save answer" }).click();
    await expectProgress(client, 3);

    const access = client.getByRole("form", { name: "Share domain and hosting access" });
    await access.getByRole("textbox", { name: "Your answer" }).fill("Registrar is Gandi. Ask it@acme.test for delegate access.");
    await access.getByRole("button", { name: "Save answer" }).click();
    await expectProgress(client, 4);

    await client.getByRole("form", { name: "Confirm the sitemap we sent" }).getByRole("button", { name: "Mark as done" }).click();
    await expectProgress(client, 5);
    await expect(client.getByTestId("portal-progress").filter({ visible: true })).toContainText("56%");
    await expect(client.locator('[data-testid="portal-item"][data-status="done"]').filter({ visible: true })).toHaveCount(5);
  });

  await test.step("the uploaded file downloads through the portal link only", async () => {
    const link = client.getByRole("link", { name: "acme-logo.svg" });
    const href = await link.getAttribute("href");
    const [download] = await Promise.all([client.waitForEvent("download"), link.click()]);
    expect(download.suggestedFilename()).toBe("acme-logo.svg");

    const fileId = href!.match(/\/api\/files\/([0-9a-f-]{36})/)![1];
    expect((await request.get(`/api/files/${fileId}`)).status()).toBe(404); // no token, no session
    expect((await request.get(`/api/files/${fileId}?token=${"x".repeat(43)}`)).status()).toBe(404);
    const viaToken = await request.get(href!);
    expect(viaToken.status()).toBe(200);
    expect(viaToken.headers()["content-disposition"]).toContain("attachment");
    expect(await viaToken.text()).toBe("<svg>acme</svg>");
  });

  await test.step("admin sees the client's answers and files", async () => {
    await page.goto(projectUrl);
    await expect(page.getByTestId("project-progress")).toContainText("56%");
    await expect(page.getByTestId("checklist-item").filter({ hasText: "Done" })).toHaveCount(5);
    await expect(page.getByText("We sell industrial anvils to coyotes.")).toBeVisible();
    await expect(page.getByRole("link", { name: "registration.pdf" })).toBeVisible();
  });

  await test.step("admin sends two milestones for approval", async () => {
    const wireframes = page.getByRole("form", { name: "Wireframes" });
    await wireframes.getByRole("textbox", { name: "Deliverable link" }).fill("https://figma.com/file/acme-wireframes");
    await wireframes.getByRole("textbox", { name: "Note to client" }).fill("Homepage and pricing page.");
    await wireframes.getByRole("button", { name: "Request approval" }).click();
    await expect(card(page, "Wireframes").getByTestId("milestone-status")).toHaveText("Awaiting approval");

    const design = page.getByRole("form", { name: "Visual design" });
    await design.getByRole("textbox", { name: "Note to client" }).fill("Two color directions attached.");
    await design.getByRole("button", { name: "Request approval" }).click();
    await expect(card(page, "Visual design").getByTestId("milestone-status")).toHaveText("Awaiting approval");

    // A milestone with nothing to review cannot be sent.
    await page.getByRole("form", { name: "Staging site" }).getByRole("button", { name: "Request approval" }).click();
    await expect(page.getByRole("form", { name: "Staging site" }).getByRole("alert")).toHaveText(
      "Add a deliverable link or a note before requesting approval.",
    );
  });

  await test.step("the dashboard lists what is waiting on the client", async () => {
    await page.goto("/dashboard");
    const waiting = page.getByRole("region", { name: "Waiting on client" });
    await expect(waiting.getByRole("listitem")).toHaveCount(2);
    await expect(waiting.getByRole("listitem").filter({ hasText: "Wireframes" })).toContainText("Approval");
    await expect(page.getByTestId("project-row")).toHaveCount(1);
  });

  await test.step("client approves one milestone and requests a revision on the other", async () => {
    await client.getByRole("link", { name: /Milestones/ }).click();
    const wireframes = card(client, "Wireframes");
    await expect(wireframes).toHaveAttribute("data-status", "in_review");
    await expect(wireframes.getByText("Homepage and pricing page.")).toBeVisible();
    await expect(wireframes.getByRole("link", { name: "Open deliverable" })).toHaveAttribute("href", "https://figma.com/file/acme-wireframes");

    await client.getByRole("form", { name: "Approve: Wireframes" }).getByRole("button", { name: "Approve" }).click();
    await expect(wireframes).toHaveAttribute("data-status", "approved");
    await expect(wireframes.getByText(/You approved this on/)).toBeVisible();
    await expectProgress(client, 6);

    const revision = client.getByRole("form", { name: "Request revision: Visual design" });
    await revision.getByRole("textbox", { name: "What should change?" }).fill("Please try the darker palette on the hero.");
    await revision.getByRole("button", { name: "Request revision" }).click();
    await expect(card(client, "Visual design")).toHaveAttribute("data-status", "revision_requested");
    await expect(card(client, "Visual design").getByText("Please try the darker palette on the hero.")).toBeVisible();
    await expectProgress(client, 6); // a revision request is not progress

    await expect(card(client, "Staging site")).toHaveAttribute("data-status", "upcoming");
    await expect(card(client, "Staging site").getByRole("button")).toHaveCount(0);
  });

  await test.step("admin sees both decisions with the client's comment", async () => {
    await page.goto(projectUrl);
    await expect(card(page, "Wireframes").getByTestId("milestone-status")).toHaveText("Approved");
    await expect(card(page, "Wireframes").getByTestId("milestone-history")).toContainText("Approved by client");
    await expect(card(page, "Visual design").getByTestId("milestone-status")).toHaveText("Revision requested");
    await expect(card(page, "Visual design").getByTestId("milestone-history")).toContainText("Please try the darker palette on the hero.");
    await expect(page.getByTestId("project-progress")).toContainText("67%");
  });

  await test.step("admin marks the deposit due with a payment link and the client sees it", async () => {
    const deposit = page.getByRole("form", { name: "Deposit" });
    await expect(deposit.getByRole("textbox", { name: "Amount" })).toHaveValue("3000.00");
    await deposit.getByRole("combobox", { name: "Status" }).selectOption("due");
    await deposit.getByRole("textbox", { name: "Payment link" }).fill("https://buy.stripe.com/test_acme_deposit");
    await deposit.getByRole("button", { name: "Save invoice" }).click();
    await expect(deposit.getByRole("status")).toHaveText("Saved.");

    await client.getByRole("link", { name: /Invoices/ }).click();
    const row = client.getByRole("listitem").filter({ has: client.getByRole("heading", { name: "Deposit", exact: true }) });
    await expect(row).toContainText("$3,000.00");
    await expect(row).toContainText("Due");
    await expect(row.getByRole("link", { name: "Pay now" })).toHaveAttribute("href", "https://buy.stripe.com/test_acme_deposit");
    const interim = client.getByRole("listitem").filter({ has: client.getByRole("heading", { name: "Interim payment", exact: true }) });
    await expect(interim).toContainText("$4,000.00");
    await expect(interim.getByRole("link", { name: "Pay now" })).toHaveCount(0);
  });

  let agencyId = "";

  await test.step("the Free plan blocks a second active portal", async () => {
    await createProject(page, { client: "Globex", name: "Globex website" });
    await expect(page.getByRole("form", { name: "New project" }).getByRole("alert")).toContainText(
      "Your plan allows 1 active portal(s) and all are in use.",
    );
    await expect(page).toHaveURL(/\/dashboard\/projects\/new$/);

    await page.goto("/dashboard/billing");
    await expect(page.getByTestId("current-plan")).toHaveText("Free");
    await expect(page.getByTestId("portal-usage")).toHaveText("1 of 1 active portals in use");
    // Nothing to manage or cancel on the Free plan.
    await expect(page.getByRole("link", { name: "Manage or cancel subscription" })).toHaveCount(0);

    const upgradeHref = await page.getByRole("link", { name: "Upgrade to Pro" }).getAttribute("href");
    const checkout = new URL(upgradeHref!);
    expect(checkout.origin + checkout.pathname).toBe(SERVER_ENV.CHECKOUT_URL_PRO);
    agencyId = checkout.searchParams.get("client_reference_id")!;
    expect(agencyId).toMatch(/^[0-9a-f-]{36}$/);
  });

  const subscription = (id: string, priceId: string) => ({
    id,
    type: "customer.subscription.updated",
    data: { object: { id: "sub_e2e", customer: "cus_e2e", status: "active", metadata: {}, items: { data: [{ price: { id: priceId } }] } } },
  });

  await test.step("the billing webhook rejects forged events and applies signed ones", async () => {
    const forged = await sendStripeEvent(request, subscription("evt_forged", SERVER_ENV.STRIPE_PRICE_AGENCY), "whsec_wrong_secret");
    expect(forged.status()).toBe(401);
    const unsigned = await request.post("/api/webhooks/billing", { data: subscription("evt_unsigned", SERVER_ENV.STRIPE_PRICE_AGENCY) });
    expect(unsigned.status()).toBe(400);
    await page.reload();
    await expect(page.getByTestId("current-plan")).toHaveText("Free");

    // Checkout completes first and ties the Stripe customer to the agency...
    const checkout = await sendStripeEvent(request, {
      id: "evt_checkout",
      type: "checkout.session.completed",
      data: { object: { mode: "subscription", client_reference_id: agencyId, customer: "cus_e2e", subscription: "sub_e2e" } },
    });
    expect(checkout.status()).toBe(200);
    // ...then the subscription event names the price, which sets the plan.
    const activated = await sendStripeEvent(request, subscription("evt_sub_pro", SERVER_ENV.STRIPE_PRICE_PRO));
    expect(await activated.json()).toMatchObject({ received: true, status: "applied", planTier: "pro", agencyId });
    const replay = await sendStripeEvent(request, subscription("evt_sub_pro", SERVER_ENV.STRIPE_PRICE_PRO));
    expect(await replay.json()).toMatchObject({ received: true, status: "duplicate" });

    await page.reload();
    await expect(page.getByTestId("current-plan")).toHaveText("Pro");
    await expect(page.getByTestId("portal-usage")).toHaveText("1 of 15 active portals in use");
    await expect(page.getByRole("link", { name: "Manage or cancel subscription" })).toHaveAttribute("href", SERVER_ENV.BILLING_PORTAL_URL);
    await expect(page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: "Refund Policy" })).toHaveAttribute("href", "/refund");
  });

  await test.step("on Pro the second project is created", async () => {
    await createProject(page, { client: "Globex", name: "Globex website" });
    await expect(page.getByRole("heading", { name: "Globex website", level: 1 })).toBeVisible();
    await page.goto("/dashboard");
    await expect(page.getByTestId("project-row")).toHaveCount(2);
  });

  await test.step("reissuing the link locks out the old URL", async () => {
    await page.goto(projectUrl);
    const linkForm = page.getByRole("form", { name: "Client portal link" });
    await linkForm.getByRole("combobox", { name: "Link expiry" }).selectOption("30");
    await linkForm.getByRole("button", { name: "Reissue link" }).click();
    await expect(linkForm.getByRole("status")).toHaveText("New link issued. The previous link no longer works.");
    await expect(page.getByText(/^Expires /)).toBeVisible();

    const newPortalUrl = await page.getByRole("textbox", { name: "Client portal link" }).inputValue();
    expect(newPortalUrl).not.toBe(portalUrl);

    await client.goto(portalUrl);
    await expect(client.getByRole("heading", { name: "This portal link is not available" })).toBeVisible();
    await expect(client.getByTestId("portal-unavailable")).toHaveAttribute("data-reason", "revoked");
    await expect(client.getByText("Acme website")).toHaveCount(0);

    await client.goto(newPortalUrl);
    await expect(client.getByRole("heading", { name: "Acme website", level: 1 })).toBeVisible();
    await expectProgress(client, 6);
    portalUrl = newPortalUrl;
  });

  await test.step("custom branding is locked on Pro and applies on Agency", async () => {
    await page.goto("/dashboard/settings");
    await expect(page.getByTestId("branding-locked")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Brand color" })).toBeDisabled();

    const upgraded = await sendStripeEvent(request, subscription("evt_sub_agency", SERVER_ENV.STRIPE_PRICE_AGENCY));
    expect(await upgraded.json()).toMatchObject({ status: "applied", planTier: "agency" });

    await page.reload();
    await expect(page.getByTestId("branding-locked")).toHaveCount(0);
    await page.getByRole("textbox", { name: "Brand color" }).fill("#7A1F5C");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("form", { name: "Settings" }).getByRole("status")).toHaveText("Saved.");

    await client.reload();
    const portal = client.getByTestId("portal");
    await expect(portal).toHaveAttribute("data-branded", "true");
    expect(await portal.evaluate((element) => getComputedStyle(element).getPropertyValue("--brand").trim())).toBe("#7A1F5C");
    await expect(client.getByText("Client portal by ClientPort")).toHaveCount(0);
  });

  await test.step("the portal switches to Korean", async () => {
    await client.getByRole("button", { name: "KO" }).click();
    await expect(client.getByRole("link", { name: /온보딩/ })).toBeVisible();
    await expectKoreanProgress(client);
    await client.getByRole("button", { name: "EN" }).click();
    await expect(client.getByRole("link", { name: /Onboarding/ })).toBeVisible();
  });

  await clientContext.close();
});

async function expectKoreanProgress(page: Page) {
  await expect(page.getByRole("progressbar", { name: "9단계 중 6단계 완료" })).toBeVisible();
}

test("an unknown portal token shows an unavailable page, not an error", async ({ page }) => {
  const response = await page.goto(`/p/${"A".repeat(43)}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "This portal link is not available" })).toBeVisible();
  await expect(page.getByTestId("portal-unavailable")).toHaveAttribute("data-reason", "not_found");
  expect(response?.headers()["x-robots-tag"]).toContain("noindex");
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
});

test("terms, privacy and refund pages are public and linked from the landing, login and signup pages", async ({ page, request }) => {
  const pages = [
    { path: "/terms", en: "Terms of Service", ko: "이용약관" },
    { path: "/privacy", en: "Privacy Policy", ko: "개인정보처리방침" },
    { path: "/refund", en: "Refund Policy", ko: "환불 정책" },
  ];

  // No cookies at all: each page answers 200 and is not sent to the login page.
  for (const { path, en } of pages) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    expect(await response.text()).toContain(en);
  }

  for (const from of ["/", "/login", "/signup"]) {
    await page.goto(from);
    const footer = page.getByRole("contentinfo");
    await expect(footer.getByTestId("business-info")).toContainText("HAEIN LINK (해인링크)");
    await expect(footer.getByTestId("business-info")).toContainText("253-46-00451");
    for (const { path, en } of pages) await expect(footer.getByRole("link", { name: en, exact: true })).toHaveAttribute("href", path);
  }

  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Refund Policy", exact: true }).click();
  await expect(page).toHaveURL(/\/refund$/);
  await expect(page.getByRole("heading", { name: "Refund Policy", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("within 7 days of the charge");
  // The customer portal configured for the E2E server is named as the place to cancel.
  await expect(page.getByRole("main")).toContainText(SERVER_ENV.BILLING_PORTAL_URL);

  const business = page.getByRole("region", { name: "Business information" });
  await expect(business).toContainText("Donghyun Son");
  await expect(business).toContainText("253-46-00451");
  await expect(business).toContainText("14F, 1404-ho, 280 Gamasan-ro, Guro-gu, Seoul, 08302, South Korea");
  await expect(business.getByRole("link", { name: "gaiceson@gmail.com" })).toHaveAttribute("href", "mailto:gaiceson@gmail.com");

  // The same pages in Korean.
  await page.getByRole("button", { name: "KO" }).click();
  await expect(page.getByRole("heading", { name: "환불 정책", level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("결제일로부터 7일 이내");
  await expect(page.getByRole("region", { name: "사업자 정보" })).toContainText("서울특별시 구로구 가마산로 280, 14층 1404호");
  for (const { path, ko } of pages) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: ko, level: 1 })).toBeVisible();
  }
  await page.getByRole("button", { name: "EN" }).click();
  await expect(page.getByRole("heading", { name: "Refund Policy", level: 1 })).toBeVisible();
});

test("responses carry the security headers", async ({ request }) => {
  const page = (await request.get("/login")).headers();
  expect(page["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains");
  expect(page["content-security-policy"]).toBe("frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
  expect(page["x-frame-options"]).toBe("DENY");
  expect(page["referrer-policy"]).toBe("strict-origin-when-cross-origin");

  // An API route: same baseline, plus never a referrer and never indexed.
  const api = await request.get("/api/files/does-not-exist");
  expect(api.status()).toBe(404);
  expect(api.headers()["referrer-policy"]).toBe("no-referrer");
  expect(api.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(api.headers()["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains");
});

test("a new agency can sign up, starts on Free, and can switch the dashboard to Korean", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("One link where your client");
  await page.getByRole("link", { name: "Create your first portal" }).click();

  await page.getByRole("textbox", { name: "Agency name" }).fill("Fresh Studio");
  await page.getByRole("textbox", { name: "Your name" }).fill("Dana");
  await page.getByRole("textbox", { name: "Work email" }).fill("dana@fresh.test");
  await page.getByLabel("Password").fill("a-long-password");
  await expect(page.getByTestId("signup-no-recovery")).toContainText("no email verification or password reset");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "No projects yet" })).toBeVisible();
  await page.getByRole("button", { name: "KO" }).click();
  await expect(page.getByRole("heading", { name: "아직 프로젝트가 없습니다" })).toBeVisible();
  await page.getByRole("button", { name: "EN" }).click();

  // Tenants are isolated: this agency sees none of the other agency's projects.
  await expect(page.getByTestId("project-row")).toHaveCount(0);
  await page.goto("/dashboard/billing");
  await expect(page.getByTestId("current-plan")).toHaveText("Free");

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});
