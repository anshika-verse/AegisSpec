import { z } from "zod";
import { severitySchema, verificationStatusSchema } from "@/lib/types/domain";

export const PROMPT_VERSION = "2026-12-v1";

export const policyCategorySchema = z.enum([
  "secret_hygiene",
  "access_control",
  "sensitive_data",
  "transport_storage",
  "input_error_handling",
]);

export const auditorCandidateSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(1500),
  severity: severitySchema,
  rawConfidence: z.number().int().min(0).max(100),
  category: policyCategorySchema,
  filePath: z.string().min(1).max(500),
  startLine: z.number().int().positive().nullable(),
  endLine: z.number().int().positive().nullable(),
  evidenceExcerpt: z.string().min(1).max(500),
  citedChunkId: z.string().uuid().nullable(),
  reasoningSummary: z.string().min(5).max(1000),
  remediation: z.string().min(5).max(1500),
});

export const auditorResponseSchema = z.object({
  candidates: z.array(auditorCandidateSchema).max(20),
});

export const verifierDecisionSchema = z.object({
  candidateIndex: z.number().int().min(0),
  verdict: verificationStatusSchema,
  evidenceValid: z.boolean(),
  citationValid: z.boolean(),
  severityProportionate: z.boolean(),
  remediationSafe: z.boolean(),
  adjustedSeverity: severitySchema.nullable().optional(),
  rationale: z.string().min(3).max(800),
});

export const verifierResponseSchema = z.object({
  decisions: z.array(verifierDecisionSchema).max(20),
});

export type AuditorCandidate = z.infer<typeof auditorCandidateSchema>;
export type AuditorResponse = z.infer<typeof auditorResponseSchema>;
export type VerifierDecision = z.infer<typeof verifierDecisionSchema>;
export type VerifierResponse = z.infer<typeof verifierResponseSchema>;
