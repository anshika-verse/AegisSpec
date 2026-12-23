import "server-only";

import type { AppSupabaseClient } from "@/lib/db/queries";
import type { IntakeResult } from "@/lib/analysis/intake";
import {
  retrieveRelevantPolicyChunks,
  type PolicyRetrievalResult,
} from "@/lib/policy/retrieval";
import type { PolicyCategory } from "@/lib/policy/demo-pack";
import { runAuditorAgent } from "@/lib/analysis/auditor";
import { runVerifierAgent } from "@/lib/analysis/verifier";
import {
  applyResultGate,
  type ValidatedFinding,
} from "@/lib/analysis/result-gate";
import { getAIChatConfig, type StructuredModelCaller } from "@/lib/ai/chat";
import { PROMPT_VERSION } from "@/lib/analysis/schemas";
import { DEMO_POLICY_PACK } from "@/lib/policy/demo-pack";

export interface AnalysisPipelineResult {
  findings: ValidatedFinding[];
  rejectedCount: number;
  retrievalStatus: PolicyRetrievalResult["status"];
  aiAvailable: boolean;
  repairedJson: boolean;
  policyPackVersion: string;
  modelProvider: string | null;
  modelName: string | null;
  promptVersion: string;
}

export type PolicyRetrieverFn = (
  supabase: AppSupabaseClient,
  params: {
    queryText: string;
    categories?: PolicyCategory[];
    threshold?: number;
    limit?: number;
  },
) => Promise<PolicyRetrievalResult>;

function buildRetrievalQueryText(intake: IntakeResult): string {
  const parts: string[] = [];
  if (intake.prTitle) {
    parts.push(`PR: ${intake.prTitle}`);
  }
  for (const finding of intake.deterministicFindings) {
    parts.push(`${finding.category}: ${finding.title}`);
  }
  for (const file of intake.normalizedDiff.files.slice(0, 8)) {
    const snippet = file.addedLines
      .slice(0, 12)
      .map((l) => l.content)
      .join(" ")
      .slice(0, 240);
    parts.push(`${file.filename} (${file.language}): ${snippet}`);
  }
  return parts.join("\n").slice(0, 2000);
}

/**
 * Execute the bounded Milestone 7 analysis pipeline:
 * retrieval -> auditor -> verifier -> deterministic result gate.
 */
export async function runAnalysisPipeline(
  admin: AppSupabaseClient,
  intake: IntakeResult,
  deps?: {
    retrievePolicies?: PolicyRetrieverFn;
    auditorModelCaller?: StructuredModelCaller;
    verifierModelCaller?: StructuredModelCaller;
  },
): Promise<AnalysisPipelineResult> {
  const retriever = deps?.retrievePolicies ?? retrieveRelevantPolicyChunks;
  const queryText = buildRetrievalQueryText(intake);

  const retrieval = await retriever(admin, {
    queryText: queryText || "security engineering controls",
    threshold: 0.3,
    limit: 6,
  });

  const auditorResult = await runAuditorAgent({
    prTitle: intake.prTitle,
    redactedFiles: intake.normalizedDiff.files,
    retrievedChunks: retrieval.chunks,
    deterministicFindings: intake.deterministicFindings,
    modelCaller: deps?.auditorModelCaller,
  });

  const verifierResult = await runVerifierAgent({
    candidates: auditorResult.candidates,
    redactedFiles: intake.normalizedDiff.files,
    retrievedChunks: retrieval.chunks,
    modelCaller: deps?.verifierModelCaller,
  });

  const gated = applyResultGate({
    candidates: auditorResult.candidates,
    decisionsByIndex: verifierResult.decisionsByIndex,
    redactedFiles: intake.normalizedDiff.files,
    retrievedChunks: retrieval.chunks,
  });

  const chatConfig = getAIChatConfig();

  return {
    findings: gated.findings,
    rejectedCount: gated.rejected.length,
    retrievalStatus: retrieval.status,
    aiAvailable: auditorResult.aiAvailable && verifierResult.aiAvailable,
    repairedJson: auditorResult.repairedJson,
    policyPackVersion: DEMO_POLICY_PACK.version,
    modelProvider: chatConfig?.provider ?? null,
    modelName: chatConfig?.model ?? null,
    promptVersion: PROMPT_VERSION,
  };
}
