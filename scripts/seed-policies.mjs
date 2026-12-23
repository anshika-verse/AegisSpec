import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";

const require = createRequire(import.meta.url);
const demoPack = require("../src/lib/policy/demo-pack.json");

const EXPECTED_DIM = 1536;

function loadDotEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function deterministicUuid(seedKey) {
  const hash = crypto.createHash("sha256").update(seedKey).digest("hex");
  const variantNibble = (
    (Number.parseInt(hash.slice(16, 17), 16) & 0x3) |
    0x8
  ).toString(16);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-${variantNibble}${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

async function generateEmbedding(text) {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase();
  const apiKey = process.env.AI_API_KEY?.trim();
  const model = process.env.EMBEDDING_MODEL?.trim();

  if (!provider || !apiKey || !model) {
    return null;
  }

  if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, input: text, dimensions: EXPECTED_DIM }),
    });
    if (!res.ok) {
      throw new Error(`OpenAI embedding failed with HTTP ${res.status}`);
    }
    const json = await res.json();
    const values = json?.data?.[0]?.embedding;
    if (!Array.isArray(values) || values.length !== EXPECTED_DIM) {
      throw new Error(`Expected ${EXPECTED_DIM}-dim embedding`);
    }
    return { vector: `[${values.join(",")}]`, model };
  }

  if (provider === "gemini") {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: { parts: [{ text }] },
        outputDimensionality: EXPECTED_DIM,
      }),
    });
    if (!res.ok) {
      throw new Error(`Gemini embedding failed with HTTP ${res.status}`);
    }
    const json = await res.json();
    const values = json?.embedding?.values;
    if (!Array.isArray(values) || values.length !== EXPECTED_DIM) {
      throw new Error(`Expected ${EXPECTED_DIM}-dim embedding`);
    }
    return { vector: `[${values.join(",")}]`, model };
  }

  throw new Error(`Unsupported AI_PROVIDER: ${provider}`);
}

async function main() {
  loadDotEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !serviceKey) {
    console.error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment/.env.local.",
    );
    process.exit(1);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const packId = deterministicUuid(
    `pack::${demoPack.pack.name}::${demoPack.pack.version}`,
  );
  const { error: packErr } = await supabase.from("policy_packs").upsert(
    {
      id: packId,
      name: demoPack.pack.name,
      version: demoPack.pack.version,
      description: demoPack.pack.description,
      status: demoPack.pack.status,
    },
    { onConflict: "name,version" },
  );
  if (packErr) throw packErr;

  let seededChunks = 0;
  let embeddedChunks = 0;

  for (const control of demoPack.controls) {
    const sourceId = deterministicUuid(
      `source::${demoPack.pack.version}::${control.controlId}`,
    );
    const contentHash = crypto
      .createHash("sha256")
      .update(`${control.sourceTitle}::${control.versionLabel}::${control.content}`)
      .digest("hex");

    const { error: sourceErr } = await supabase.from("policy_sources").upsert(
      {
        id: sourceId,
        policy_pack_id: packId,
        source_type: control.sourceType,
        title: control.sourceTitle,
        publisher: control.publisher,
        source_url: control.sourceUrl,
        version_label: control.versionLabel,
        license_or_usage_note:
          "Original engineering control with verified public reference URL.",
        verified_by: "AegisSpec Maintainers",
        verified_at: new Date().toISOString(),
        content_hash: contentHash,
      },
      { onConflict: "id" },
    );
    if (sourceErr) throw sourceErr;

    const chunkId = deterministicUuid(
      `chunk::${control.versionLabel}::${control.controlId}::${control.sectionRef}`,
    );
    const embedded = await generateEmbedding(`${control.title}\n${control.content}`);
    if (embedded) embeddedChunks += 1;

    const { error: chunkErr } = await supabase.from("policy_chunks").upsert(
      {
        id: chunkId,
        source_id: sourceId,
        control_id: control.controlId,
        section_ref: control.sectionRef,
        title: control.title,
        content: control.content,
        category: control.category,
        embedding: embedded?.vector ?? null,
        metadata: {
          chunkIndex: 0,
          totalChunks: 1,
          versionLabel: control.versionLabel,
          sourceType: control.sourceType,
          publisher: control.publisher,
          sourceUrl: control.sourceUrl,
          content_hash: contentHash,
          embedding_dimension: EXPECTED_DIM,
          ...(embedded ? { embedding_model: embedded.model } : {}),
        },
        is_approved: true,
      },
      { onConflict: "id" },
    );
    if (chunkErr) throw chunkErr;
    seededChunks += 1;
  }

  console.log(
    `Seeded policy pack ${demoPack.pack.version}: ${seededChunks} chunks (${embeddedChunks} with embeddings).`,
  );
}

main().catch((err) => {
  console.error("Policy seed failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
