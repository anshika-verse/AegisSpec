export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string | null;
          avatar_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          display_name?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          display_name?: string | null;
          avatar_url?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      github_installations: {
        Row: {
          id: string;
          owner_user_id: string;
          github_installation_id: number;
          account_login: string;
          account_type: string | null;
          status: "active" | "suspended" | "removed";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_user_id: string;
          github_installation_id: number;
          account_login: string;
          account_type?: string | null;
          status?: "active" | "suspended" | "removed";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          account_login?: string;
          account_type?: string | null;
          status?: "active" | "suspended" | "removed";
          updated_at?: string;
        };
        Relationships: [];
      };
      repositories: {
        Row: {
          id: string;
          installation_id: string;
          github_repo_id: number;
          full_name: string;
          default_branch: string | null;
          is_private: boolean;
          connected_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          installation_id: string;
          github_repo_id: number;
          full_name: string;
          default_branch?: string | null;
          is_private?: boolean;
          connected_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          default_branch?: string | null;
          is_private?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      policy_packs: {
        Row: {
          id: string;
          name: string;
          version: string;
          description: string | null;
          status: "draft" | "approved" | "retired";
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          version: string;
          description?: string | null;
          status?: "draft" | "approved" | "retired";
          created_at?: string;
        };
        Update: {
          description?: string | null;
          status?: "draft" | "approved" | "retired";
        };
        Relationships: [];
      };
      policy_sources: {
        Row: {
          id: string;
          policy_pack_id: string;
          source_type: "official" | "internal" | "engineering_guidance";
          title: string;
          publisher: string | null;
          source_url: string | null;
          version_label: string | null;
          published_at: string | null;
          retrieved_at: string | null;
          license_or_usage_note: string | null;
          verified_by: string | null;
          verified_at: string | null;
          content_hash: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          policy_pack_id: string;
          source_type: "official" | "internal" | "engineering_guidance";
          title: string;
          publisher?: string | null;
          source_url?: string | null;
          version_label?: string | null;
          published_at?: string | null;
          retrieved_at?: string | null;
          license_or_usage_note?: string | null;
          verified_by?: string | null;
          verified_at?: string | null;
          content_hash?: string | null;
          created_at?: string;
        };
        Update: {
          verified_by?: string | null;
          verified_at?: string | null;
        };
        Relationships: [];
      };
      policy_chunks: {
        Row: {
          id: string;
          source_id: string;
          control_id: string;
          section_ref: string;
          title: string;
          content: string;
          category: string;
          embedding: string | null;
          metadata: Json;
          is_approved: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          source_id: string;
          control_id: string;
          section_ref: string;
          title: string;
          content: string;
          category: string;
          embedding?: string | null;
          metadata?: Json;
          is_approved?: boolean;
          created_at?: string;
        };
        Update: {
          content?: string;
          embedding?: string | null;
          metadata?: Json;
          is_approved?: boolean;
        };
        Relationships: [];
      };
      pull_request_reviews: {
        Row: {
          id: string;
          repository_id: string;
          github_pr_number: number;
          github_pr_id: number | null;
          head_sha: string;
          base_sha: string | null;
          title: string | null;
          author_login: string | null;
          status: "queued" | "analyzing" | "completed" | "failed" | "cancelled";
          summary: Json;
          policy_pack_version: string | null;
          model_provider: string | null;
          model_name: string | null;
          prompt_version: string | null;
          started_at: string | null;
          completed_at: string | null;
          error_code: string | null;
          error_message_safe: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          repository_id: string;
          github_pr_number: number;
          github_pr_id?: number | null;
          head_sha: string;
          base_sha?: string | null;
          title?: string | null;
          author_login?: string | null;
          status?: "queued" | "analyzing" | "completed" | "failed" | "cancelled";
          summary?: Json;
          policy_pack_version?: string | null;
          model_provider?: string | null;
          model_name?: string | null;
          prompt_version?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          error_code?: string | null;
          error_message_safe?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: "queued" | "analyzing" | "completed" | "failed" | "cancelled";
          summary?: Json;
          policy_pack_version?: string | null;
          model_provider?: string | null;
          model_name?: string | null;
          prompt_version?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          error_code?: string | null;
          error_message_safe?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      findings: {
        Row: {
          id: string;
          review_id: string;
          fingerprint: string;
          title: string;
          description: string;
          severity: "critical" | "high" | "medium" | "low" | "info";
          confidence: number;
          category: string | null;
          file_path: string | null;
          start_line: number | null;
          end_line: number | null;
          evidence_redacted: string | null;
          reasoning_summary: string | null;
          remediation: string | null;
          verification_status: "verified" | "rejected" | "uncertain";
          disposition:
            | "open"
            | "valid"
            | "false_positive"
            | "accepted_risk"
            | "resolved";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          review_id: string;
          fingerprint: string;
          title: string;
          description: string;
          severity: "critical" | "high" | "medium" | "low" | "info";
          confidence: number;
          category?: string | null;
          file_path?: string | null;
          start_line?: number | null;
          end_line?: number | null;
          evidence_redacted?: string | null;
          reasoning_summary?: string | null;
          remediation?: string | null;
          verification_status: "verified" | "rejected" | "uncertain";
          disposition?:
            | "open"
            | "valid"
            | "false_positive"
            | "accepted_risk"
            | "resolved";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          disposition?:
            | "open"
            | "valid"
            | "false_positive"
            | "accepted_risk"
            | "resolved";
          updated_at?: string;
        };
        Relationships: [];
      };
      finding_citations: {
        Row: {
          id: string;
          finding_id: string;
          policy_chunk_id: string;
          quoted_excerpt: string | null;
          relevance_note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          finding_id: string;
          policy_chunk_id: string;
          quoted_excerpt?: string | null;
          relevance_note?: string | null;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      webhook_deliveries: {
        Row: {
          id: string;
          github_delivery_id: string;
          event_type: string;
          action: string | null;
          repository_github_id: number | null;
          payload_hash: string | null;
          processing_status:
            | "received"
            | "queued"
            | "processed"
            | "failed"
            | "ignored";
          received_at: string;
          processed_at: string | null;
          safe_error: string | null;
        };
        Insert: {
          id?: string;
          github_delivery_id: string;
          event_type: string;
          action?: string | null;
          repository_github_id?: number | null;
          payload_hash?: string | null;
          processing_status:
            | "received"
            | "queued"
            | "processed"
            | "failed"
            | "ignored";
          received_at?: string;
          processed_at?: string | null;
          safe_error?: string | null;
        };
        Update: {
          processing_status?:
            | "received"
            | "queued"
            | "processed"
            | "failed"
            | "ignored";
          processed_at?: string | null;
          safe_error?: string | null;
        };
        Relationships: [];
      };
      analysis_jobs: {
        Row: {
          id: string;
          review_id: string;
          status: "queued" | "running" | "succeeded" | "failed" | "dead_letter";
          attempt_count: number;
          available_at: string;
          locked_at: string | null;
          locked_by: string | null;
          last_error_safe: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          review_id: string;
          status?: "queued" | "running" | "succeeded" | "failed" | "dead_letter";
          attempt_count?: number;
          available_at?: string;
          locked_at?: string | null;
          locked_by?: string | null;
          last_error_safe?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: "queued" | "running" | "succeeded" | "failed" | "dead_letter";
          attempt_count?: number;
          available_at?: string;
          locked_at?: string | null;
          locked_by?: string | null;
          last_error_safe?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      audit_events: {
        Row: {
          id: string;
          installation_id: string | null;
          repository_id: string | null;
          review_id: string | null;
          finding_id: string | null;
          actor_type: "user" | "system" | "github";
          actor_id: string | null;
          event_type: string;
          details_redacted: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          installation_id?: string | null;
          repository_id?: string | null;
          review_id?: string | null;
          finding_id?: string | null;
          actor_type: "user" | "system" | "github";
          actor_id?: string | null;
          event_type: string;
          details_redacted?: Json;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      claim_next_analysis_job: {
        Args: {
          p_worker_id: string;
          p_lease_seconds?: number;
          p_max_attempts?: number;
        };
        Returns: Database["public"]["Tables"]["analysis_jobs"]["Row"][];
      };
      match_approved_policy_chunks: {
        Args: {
          query_embedding: string;
          filter_categories?: string[] | null;
          match_threshold?: number;
          match_count?: number;
          expected_embedding_model?: string | null;
        };
        Returns: Array<{
          chunk_id: string;
          source_id: string;
          control_id: string;
          section_ref: string;
          title: string;
          content: string;
          category: string;
          source_title: string;
          source_type: "official" | "internal" | "engineering_guidance";
          publisher: string | null;
          source_url: string | null;
          version_label: string | null;
          similarity: number;
        }>;
      };
      persist_review_results: {
        Args: {
          p_review_id: string;
          p_summary: Json;
          p_policy_pack_version: string | null;
          p_model_provider: string | null;
          p_model_name: string | null;
          p_prompt_version: string | null;
          p_findings: Json;
        };
        Returns: number;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
