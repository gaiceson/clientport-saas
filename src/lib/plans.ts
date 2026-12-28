import { PLAN_TIERS, type PlanTier } from "@/db/schema";

export type Plan = {
  tier: PlanTier;
  /** USD per month. */
  priceMonthly: number;
  /** Maximum simultaneously active portals. `null` means unlimited. */
  portalLimit: number | null;
  customBranding: boolean;
};

export const PLANS: Record<PlanTier, Plan> = {
  free: { tier: "free", priceMonthly: 0, portalLimit: 1, customBranding: false },
  pro: { tier: "pro", priceMonthly: 49, portalLimit: 15, customBranding: false },
  agency: { tier: "agency", priceMonthly: 99, portalLimit: null, customBranding: true },
};

export function isPlanTier(value: unknown): value is PlanTier {
  return typeof value === "string" && (PLAN_TIERS as readonly string[]).includes(value);
}

export type PaidTier = Exclude<PlanTier, "free">;

/** A paid plan named in a `?plan=` link from the pricing section. Anything else is ignored. */
export function paidTierFromParam(value: unknown): PaidTier | null {
  return value === "pro" || value === "agency" ? value : null;
}

/** Where a visitor lands after signing up or logging in: straight to checkout when they came for a paid plan. */
export function postAuthPath(plan: PaidTier | null): string {
  return plan ? `/dashboard/billing?plan=${plan}` : "/dashboard";
}

/** Whether one more portal may go live given how many are live now. */
export function canActivatePortal(tier: PlanTier, activePortals: number): boolean {
  const { portalLimit } = PLANS[tier];
  return portalLimit === null || activePortals < portalLimit;
}

/** Portals still available on the plan. `null` means unlimited. */
export function remainingPortals(tier: PlanTier, activePortals: number): number | null {
  const { portalLimit } = PLANS[tier];
  return portalLimit === null ? null : Math.max(0, portalLimit - activePortals);
}

export function hasCustomBranding(tier: PlanTier): boolean {
  return PLANS[tier].customBranding;
}

export class PlanLimitError extends Error {
  constructor(
    readonly tier: PlanTier,
    readonly limit: number,
  ) {
    super(`The ${tier} plan allows ${limit} active portal(s).`);
    this.name = "PlanLimitError";
  }
}
