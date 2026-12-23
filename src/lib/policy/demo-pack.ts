import crypto from "node:crypto";
import demoPackJson from "./demo-pack.json";

export type PolicyCategory =
  | "secret_hygiene"
  | "access_control"
  | "sensitive_data"
  | "transport_storage"
  | "input_error_handling";

export interface DemoPolicyControlSeed {
  controlId: string;
  sectionRef: string;
  title: string;
  category: PolicyCategory;
  sourceType: "internal" | "engineering_guidance";
  sourceTitle: string;
  publisher: string;
  sourceUrl: string;
  versionLabel: string;
  content: string;
}

export const DEMO_POLICY_PACK = {
  ...demoPackJson.pack,
  status: "approved" as const,
};

/**
 * Approved demo policy controls authored as original engineering guidance
 * with verified public engineering reference URLs (no fabricated regulator quotes).
 */
export const DEMO_POLICY_CONTROLS: DemoPolicyControlSeed[] =
  demoPackJson.controls as DemoPolicyControlSeed[];

/**
 * Derive a deterministic UUIDv5-style identifier from a stable string key so
 * re-seeding policy packs, sources, and chunks remains idempotent.
 */
export function deterministicUuid(seedKey: string): string {
  const hash = crypto.createHash("sha256").update(seedKey).digest("hex");
  const part1 = hash.slice(0, 8);
  const part2 = hash.slice(8, 12);
  const part3 = `4${hash.slice(13, 16)}`;
  const variantNibble = ((Number.parseInt(hash.slice(16, 17), 16) & 0x3) | 0x8).toString(16);
  const part4 = `${variantNibble}${hash.slice(17, 20)}`;
  const part5 = hash.slice(20, 32);
  return `${part1}-${part2}-${part3}-${part4}-${part5}`;
}
