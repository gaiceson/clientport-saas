/** Codes double as i18n keys (`errors.<code>`), so every failure has a translated message. */
export type ServiceErrorCode =
  | "notFound"
  | "planLimit"
  | "invalidInput"
  | "emailTaken"
  | "invalidCredentials"
  | "tooManyAttempts"
  | "signupClosed"
  | "oauthCancelled"
  | "oauthState"
  | "oauthEmail"
  | "oauthFailed"
  | "weakPassword"
  | "invalidEmail"
  | "invalidUrl"
  | "invalidColor"
  | "invalidAmount"
  | "linkInactive"
  | "fileTooLarge"
  | "fileMissing"
  | "uploadLimit"
  | "commentRequired"
  | "notAwaitingApproval"
  | "deliverableRequired"
  | "brandingLocked"
  | "wrongItemType";

export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    readonly detail?: Record<string, string | number>,
  ) {
    super(code);
    this.name = "ServiceError";
  }
}
