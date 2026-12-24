import { randomBytes } from "node:crypto";
import type { PortalLink } from "@/db/schema";

/** 256 bits from the OS CSPRNG, URL-safe. Unguessable, so the link itself is the credential. */
export function generatePortalToken(): string {
  return randomBytes(32).toString("base64url");
}

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type LinkState = "active" | "expired" | "revoked";

export function linkState(link: Pick<PortalLink, "expiresAt" | "revokedAt">, now: Date = new Date()): LinkState {
  if (link.revokedAt) return "revoked";
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

export function isLinkActive(link: Pick<PortalLink, "expiresAt" | "revokedAt">, now: Date = new Date()): boolean {
  return linkState(link, now) === "active";
}

export const EXPIRY_PRESETS = ["never", "7", "30", "90"] as const;
export type ExpiryPreset = (typeof EXPIRY_PRESETS)[number];

export function isExpiryPreset(value: unknown): value is ExpiryPreset {
  return typeof value === "string" && (EXPIRY_PRESETS as readonly string[]).includes(value);
}

/** `never` clears the expiry; a number is days from now. */
export function expiryFromPreset(preset: ExpiryPreset, now: Date = new Date()): Date | null {
  if (preset === "never") return null;
  return new Date(now.getTime() + Number(preset) * 24 * 60 * 60 * 1000);
}

export function portalPath(token: string): string {
  return `/p/${token}`;
}
