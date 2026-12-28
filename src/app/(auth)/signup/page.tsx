import type { Metadata } from "next";
import Link from "next/link";
import { signupAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { Field } from "@/components/ui";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { signupAllowed } from "@/lib/env";
import { AuthShell } from "../auth-shell";
import { SocialButtons } from "../social-buttons";

export const metadata: Metadata = { title: "Create account" };

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  return (
    <AuthShell title={(t) => t("auth.signup.title")} searchParams={searchParams}>
      {(t, { locale, plan, planQuery }) => (
        <>
          {signupAllowed() ? (
            <>
              <SocialButtons t={t} locale={locale} plan={plan} />
              <ActionForm action={signupAction} label={t("auth.signup.title")} className="space-y-4">
                {plan ? <input type="hidden" name="plan" value={plan} /> : null}
                <Field label={t("auth.agencyName")}>
                  <input className="field" name="agencyName" autoComplete="organization" placeholder={t("auth.placeholder.agencyName")} required maxLength={120} />
                </Field>
                <Field label={t("auth.name")}>
                  <input className="field" name="name" autoComplete="name" placeholder={t("auth.placeholder.name")} required maxLength={120} />
                </Field>
                <Field label={t("auth.email")}>
                  <input className="field" type="email" name="email" autoComplete="email" placeholder={t("auth.placeholder.email")} required />
                </Field>
                <Field label={t("auth.password")} hint={t("auth.passwordHint")}>
                  <input
                    className="field"
                    type="password"
                    name="password"
                    autoComplete="new-password"
                    placeholder={t("auth.placeholder.newPassword")}
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                  />
                </Field>
                <SubmitButton>{t("auth.signup.submit")}</SubmitButton>
              </ActionForm>
            </>
          ) : (
            // ALLOW_SIGNUP=false: accounts are created by the operator (npm run db:seed).
            <p className="text-sm" data-testid="signup-closed">
              {t("auth.signup.closed")}
            </p>
          )}
          <p className="mt-5 text-sm text-muted">
            {t("auth.signup.haveAccount")}{" "}
            <Link href={`/login${planQuery}`} className="link">
              {t("auth.signup.loginLink")}
            </Link>
          </p>
        </>
      )}
    </AuthShell>
  );
}
