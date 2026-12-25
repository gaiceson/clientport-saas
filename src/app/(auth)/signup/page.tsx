import type { Metadata } from "next";
import Link from "next/link";
import { signupAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { Field } from "@/components/ui";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { signupAllowed } from "@/lib/env";
import { AuthShell } from "../auth-shell";

export const metadata: Metadata = { title: "Create account" };

export default function SignupPage() {
  return (
    <AuthShell title={(t) => t("auth.signup.title")}>
      {(t) => (
        <>
          {signupAllowed() ? (
            <ActionForm action={signupAction} label={t("auth.signup.title")} className="space-y-4">
              <Field label={t("auth.agencyName")}>
                <input className="field" name="agencyName" autoComplete="organization" required maxLength={120} />
              </Field>
              <Field label={t("auth.name")}>
                <input className="field" name="name" autoComplete="name" required maxLength={120} />
              </Field>
              <Field label={t("auth.email")}>
                <input className="field" type="email" name="email" autoComplete="email" required />
              </Field>
              <Field label={t("auth.password")} hint={t("auth.passwordHint")}>
                <input
                  className="field"
                  type="password"
                  name="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                />
              </Field>
              <p className="hint" data-testid="signup-no-recovery">
                {t("auth.signup.noRecovery")}
              </p>
              <SubmitButton>{t("auth.signup.submit")}</SubmitButton>
            </ActionForm>
          ) : (
            // ALLOW_SIGNUP=false: accounts are created by the operator (npm run db:seed).
            <p className="text-sm" data-testid="signup-closed">
              {t("auth.signup.closed")}
            </p>
          )}
          <p className="mt-5 text-sm text-muted">
            {t("auth.signup.haveAccount")}{" "}
            <Link href="/login" className="link">
              {t("auth.signup.loginLink")}
            </Link>
          </p>
        </>
      )}
    </AuthShell>
  );
}
