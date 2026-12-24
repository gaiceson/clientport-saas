/** What a form action reports back to the form that submitted it. */
export type ActionState = { error?: string; ok?: string } | null;

export type FormAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;
