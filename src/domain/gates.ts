import {
  type ApprovalManifest,
  manifestHash,
  type Publisher,
  providerSchema,
} from "./manifest";

export interface RightsGrant {
  id: string;
  version: number;
  evidenceHash: string;
  state: "pending" | "verified" | "rejected" | "expired" | "revoked";
  commercialAllowed: boolean;
  editAllowed: boolean;
  redistributionAllowed: boolean;
  platforms: Publisher[];
  territories: string[];
  expiresAt: string | null;
}
export function rightsBlockers(
  rights: RightsGrant[],
  provider: Publisher,
  territory: string,
  now: Date,
) {
  const reasons: string[] = [];
  if (!rights.length) return ["RIGHTS_MISSING"];
  for (const grant of rights) {
    if (grant.state !== "verified") reasons.push("RIGHTS_NOT_VERIFIED");
    if (
      !grant.commercialAllowed ||
      !grant.editAllowed ||
      !grant.redistributionAllowed
    )
      reasons.push("RIGHTS_SCOPE_INCOMPLETE");
    if (
      !grant.platforms.includes(provider) ||
      !(
        grant.territories.includes("worldwide") ||
        grant.territories.includes(territory)
      )
    )
      reasons.push("RIGHTS_TARGET_NOT_ALLOWED");
    if (
      grant.expiresAt &&
      (!Number.isFinite(Date.parse(grant.expiresAt)) ||
        Date.parse(grant.expiresAt) <= now.getTime())
    )
      reasons.push("RIGHTS_EXPIRED");
  }
  return [...new Set(reasons)];
}

/** Unknown cost is not zero. No paid execution exists in the foundation. */
export function costBlockers(estimateMinor: number | null, remainingMinor = 0) {
  if (
    estimateMinor === null ||
    !Number.isSafeInteger(estimateMinor) ||
    estimateMinor < 0
  )
    return ["COST_UNKNOWN"];
  if (!Number.isSafeInteger(remainingMinor) || remainingMinor < 0)
    return ["INVALID_BUDGET"];
  if (estimateMinor > remainingMinor) return ["BUDGET_EXCEEDED"];
  return estimateMinor === 0 ? [] : ["PAID_CALLS_DISABLED"];
}

export interface PublicationCheck {
  manifest: ApprovalManifest;
  approvedHash: string | null;
  approvalRevoked: boolean;
  account: {
    provider: Publisher;
    externalId: string;
    status: string;
    identityConfirmed: boolean;
    expiresAt: string | null;
  };
  rights: RightsGrant[];
  enabled: boolean;
  paused: boolean;
  qcPassed: boolean;
  existingStatus: string | null;
  estimateMinor: number | null;
  remainingMinor: number;
  territory: string;
  now: Date;
}

/** Pure preflight contract. Phase 4 must re-read these inputs atomically before publication. */
export function publicationBlockers(check: PublicationCheck) {
  const reasons: string[] = [];
  if (!providerSchema.safeParse(check.manifest.provider).success)
    return ["PROVIDER_NOT_ALLOWED"];
  if (!check.enabled) reasons.push("PUBLICATION_DISABLED");
  if (check.paused) reasons.push("PUBLICATION_PAUSED");
  if (!check.qcPassed) reasons.push("QC_NOT_PASSED");
  if (
    check.approvalRevoked ||
    !check.approvedHash ||
    check.approvedHash !== manifestHash(check.manifest)
  )
    reasons.push("APPROVAL_INVALID");
  if (
    check.account.provider !== check.manifest.provider ||
    check.account.externalId !== check.manifest.externalAccountId
  )
    reasons.push("ACCOUNT_MISMATCH");
  if (check.account.status !== "connected" || !check.account.identityConfirmed)
    reasons.push("ACCOUNT_NOT_VERIFIED");
  if (
    check.account.expiresAt &&
    (!Number.isFinite(Date.parse(check.account.expiresAt)) ||
      Date.parse(check.account.expiresAt) <= check.now.getTime())
  )
    reasons.push("AUTH_EXPIRED");
  if (check.existingStatus === "unknown")
    reasons.push("RECONCILIATION_REQUIRED");
  else if (check.existingStatus && check.existingStatus !== "failed")
    reasons.push("DUPLICATE_PUBLICATION");
  const actualRights = check.rights.map((r) => ({
    id: r.id,
    version: r.version,
    evidenceHash: r.evidenceHash,
  }));
  if (JSON.stringify(actualRights) !== JSON.stringify(check.manifest.rights))
    reasons.push("APPROVED_RIGHTS_CHANGED");
  return [
    ...new Set([
      ...reasons,
      ...rightsBlockers(
        check.rights,
        check.manifest.provider,
        check.territory,
        check.now,
      ),
      ...costBlockers(check.estimateMinor, check.remainingMinor),
    ]),
  ];
}
