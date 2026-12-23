import crypto from "node:crypto";
import {
  deterministicUuid,
  type DemoPolicyControlSeed,
  type PolicyCategory,
} from "@/lib/policy/demo-pack";

export interface PolicyChunkRecord {
  id: string;
  sourceId: string;
  controlId: string;
  sectionRef: string;
  title: string;
  content: string;
  category: PolicyCategory;
  contentHash: string;
  metadata: {
    chunkIndex: number;
    totalChunks: number;
    versionLabel: string;
    sourceType: "internal" | "engineering_guidance";
    publisher: string;
    sourceUrl: string;
  };
}

/**
 * Split long policy control text into bounded chunks with stable deterministic IDs
 * and preserved source/version/section metadata.
 */
export function chunkPolicyControl(
  control: DemoPolicyControlSeed,
  sourceId: string,
  maxChunkChars = 900,
): PolicyChunkRecord[] {
  const normalized = control.content.replace(/\s+/g, " ").trim();
  if (!normalized) return [];

  const segments: string[] = [];
  if (normalized.length <= maxChunkChars) {
    segments.push(normalized);
  } else {
    const sentences = normalized.split(/(?<=[.!?])\s+/);
    let current = "";
    for (const sentence of sentences) {
      if (current && current.length + sentence.length + 1 > maxChunkChars) {
        segments.push(current.trim());
        current = sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }
    if (current.trim()) {
      segments.push(current.trim());
    }
  }

  return segments.map((text, index) => {
    const sectionRef =
      segments.length === 1
        ? control.sectionRef
        : `${control.sectionRef}.${index + 1}`;
    const stableKey = `chunk::${control.versionLabel}::${control.controlId}::${sectionRef}`;
    const contentHash = crypto.createHash("sha256").update(text).digest("hex");

    return {
      id: deterministicUuid(stableKey),
      sourceId,
      controlId: control.controlId,
      sectionRef,
      title: control.title,
      content: text,
      category: control.category,
      contentHash,
      metadata: {
        chunkIndex: index,
        totalChunks: segments.length,
        versionLabel: control.versionLabel,
        sourceType: control.sourceType,
        publisher: control.publisher,
        sourceUrl: control.sourceUrl,
      },
    };
  });
}
