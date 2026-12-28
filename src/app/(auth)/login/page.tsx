import type { Metadata } from "next";
import Link from "next/link";
import { loginAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { Field } from "@/components/ui";
import { signupAllowed } from "@/lib/env";
import { AuthShell } from "../auth-shell";
import { SocialButtons } from "../social-buttons";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthShell title={(t) => t("auth.login.title")} searchParams={searchParams}>
      {(t, { locale, plan, planQuery }) => (
        <>
          <SocialButtons t={t} locale={locale} plan={plan} />
          <ActionForm action={loginAction} label={t("auth.login.title")} className="space-y-4">
            {plan ? <input type="hidden" name="plan" value={plan} /> : null}
            <Field label={t("auth.email")}>
              <input className="field" type="email" name="email" autoComplete="email" placeholder={t("auth.placeholder.email")} required />
            </Field>
            <Field label={t("auth.password")}>
              <input className="field" type="password" name="password" autoComplete="current-password" placeholder={t("auth.placeholder.password")} required />
            </Field>
            <SubmitButton>{t("auth.login.submit")}</SubmitButton>
          </ActionForm>
          {signupAllowed() ? (
            <p className="mt-5 text-sm text-muted">
              {t("auth.login.noAccount")}{" "}
              <Link href={`/signup${planQuery}`} className="link">
                {t("auth.login.signupLink")}
              </Link>
            </p>
          ) : null}
        </>
      )}
    </AuthShell>
  );
}
