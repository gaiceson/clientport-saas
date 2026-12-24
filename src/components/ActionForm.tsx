"use client";

import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { FormAction } from "@/lib/action-state";

/** A form bound to a server action that shows the action's error or confirmation below its fields. */
export function ActionForm({
  action,
  children,
  className,
  label,
}: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  /** Accessible name, so tests and screen readers can tell sibling forms apart. */
  label?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form action={formAction} className={className} aria-label={label}>
      {children}
      {state?.error ? (
        <p role="alert" className="form-error mt-3">
          {state.error}
        </p>
      ) : null}
      {state?.ok ? (
        <p role="status" className="form-ok mt-3">
          {state.ok}
        </p>
      ) : null}
    </form>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  name,
  value,
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger" | "quiet";
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={`btn-${variant}`} disabled={pending} aria-busy={pending} name={name} value={value}>
      {children}
    </button>
  );
}
