import fs from "node:fs";
import path from "node:path";

const envPath = process.argv.includes("--example")
  ? ".env.example"
  : process.env.ENV_FILE || ".env.local";

const required = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "CIRCLE_API_KEY",
  "CIRCLE_ENTITY_SECRET",
  "CIRCLE_BLOCKCHAIN",
  "NEXT_PUBLIC_AGENT_WALLET_ID",
  "NEXT_PUBLIC_AGENT_WALLET_ADDRESS",
  "NEXT_PUBLIC_USDC_CONTRACT_ADDRESS",
  "OPENAI_API_KEY",
];

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Environment file not found: ${filePath}`);
  }

  const values = new Map();
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    values.set(key, value);
  }
  return values;
}

const absolute = path.resolve(envPath);
const values = parseEnvFile(absolute);
const missing = required.filter((key) => !values.get(key));

if (missing.length) {
  console.error(`Missing required values in ${absolute}:`);
  for (const key of missing) console.error(`- ${key}`);
  process.exit(1);
}

console.log(`Environment check passed: ${absolute}`);

