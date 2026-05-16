import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { initiateDeveloperControlledWalletsClient } from "@circle-fin/developer-controlled-wallets";

dotenv.config({ path: process.env.ENV_FILE || ".env.local" });

const env = process.env;
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY;
const batchLimit = Number(env.SYNC_BATCH_LIMIT || 25);

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Missing Supabase URL or service role key");
}
if (!env.CIRCLE_API_KEY || !env.CIRCLE_ENTITY_SECRET) {
  throw new Error("Missing Circle API key or entity secret");
}
if (!env.NEXT_PUBLIC_USDC_CONTRACT_ADDRESS) {
  throw new Error("Missing USDC contract address");
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
});

const circle = initiateDeveloperControlledWalletsClient({
  apiKey: env.CIRCLE_API_KEY,
  entitySecret: env.CIRCLE_ENTITY_SECRET,
});

const pendingStates = ["PENDING", "INITIATED", "QUEUED", "RUNNING"];
const terminalStates = new Set(["COMPLETE", "FAILED", "CANCELLED"]);

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function parseUsdcAmount(value) {
  const normalized = String(value ?? "")
    .replace(/[,$()\s]/g, "")
    .replace(/^USD/i, "")
    .replace(/USDC$/i, "");
  const amount = Number.parseFloat(normalized);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`Invalid USDC amount: ${value}`);
  }
  return amount;
}

function toUsdcBaseUnits(amount) {
  return Math.round(Number(amount) * 1_000_000).toString();
}

async function updateTransaction(id, patch) {
  const { error } = await supabase.from("transactions").update(patch).eq("id", id);
  if (error) throw error;
}

async function updateAgreement(id, patch) {
  const { error } = await supabase.from("escrow_agreements").update(patch).eq("id", id);
  if (error) throw error;
}

async function loadPendingTransactions() {
  const { data, error } = await supabase
    .from("transactions")
    .select(
      `
      id,
      circle_transaction_id,
      transaction_type,
      status,
      amount,
      currency,
      escrow_agreement_id
    `
    )
    .in("status", pendingStates)
    .not("circle_transaction_id", "is", null)
    .limit(batchLimit);

  if (error) throw error;
  return data || [];
}

async function loadAgreement(id) {
  const { data, error } = await supabase
    .from("escrow_agreements")
    .select(
      `
      *,
      depositor_wallet:wallets!escrow_agreements_depositor_wallet_id_fkey(
        id,
        profile_id,
        wallet_address,
        circle_wallet_id
      ),
      beneficiary_wallet:wallets!escrow_agreements_beneficiary_wallet_id_fkey(
        id,
        profile_id,
        wallet_address,
        circle_wallet_id
      ),
      transactions:transactions!escrow_agreements_transaction_id_fkey(
        id,
        amount,
        currency,
        circle_contract_address
      )
    `
    )
    .eq("id", id)
    .single();

  if (error) throw error;
  return data;
}

async function fetchCircleTransaction(circleTransactionId) {
  const response = await circle.getTransaction({ id: circleTransactionId });
  return response.data?.transaction || response.data;
}

async function recordCircleState(localTx, circleTx) {
  const state = circleTx?.state || circleTx?.status;
  const contractAddress =
    circleTx?.contractAddress ||
    circleTx?.contract?.contractAddress ||
    circleTx?.destinationAddress ||
    null;

  const patch = {
    status: state || localTx.status,
  };
  if (contractAddress) {
    patch.circle_contract_address = contractAddress;
  }

  await updateTransaction(localTx.id, patch);
  return state;
}

async function createDepositPayment(agreement) {
  const depositor = agreement.depositor_wallet;
  const beneficiary = agreement.beneficiary_wallet;
  const sourceTx = agreement.transactions;

  if (!depositor?.circle_wallet_id) {
    throw new Error("Depositor wallet is missing circle_wallet_id");
  }
  if (!beneficiary?.wallet_address) {
    throw new Error("Beneficiary wallet is missing wallet_address");
  }
  if (!sourceTx?.circle_contract_address) {
    throw new Error("Agreement has no deployed escrow contract address");
  }

  const amount = parseUsdcAmount(sourceTx.amount || agreement.terms?.amounts?.[0]?.amount);
  const amountBaseUnits = toUsdcBaseUnits(amount);

  const response = await circle.createContractExecutionTransaction({
    walletId: depositor.circle_wallet_id,
    contractAddress: sourceTx.circle_contract_address,
    abiFunctionSignature: "pay(address,uint256,address)",
    abiParameters: [beneficiary.wallet_address, amountBaseUnits, depositor.wallet_address],
    fee: {
      type: "level",
      config: { feeLevel: "MEDIUM" },
    },
  });

  const circleId = response.data?.id;
  if (!circleId) {
    throw new Error("Circle did not return a deposit payment transaction id");
  }

  const { error } = await supabase.from("transactions").insert({
    wallet_id: depositor.id,
    profile_id: depositor.profile_id,
    escrow_agreement_id: agreement.id,
    circle_transaction_id: circleId,
    transaction_type: "DEPOSIT_PAYMENT",
    amount,
    currency: "USD",
    status: response.data?.state || "PENDING",
    description: "Escrow deposit payment created by Arc sync worker",
  });

  if (error) throw error;
  await updateAgreement(agreement.id, { status: "PENDING" });
  log("created deposit payment", agreement.id, circleId);
}

async function handleComplete(localTx) {
  if (!localTx.escrow_agreement_id) return;

  const agreement = await loadAgreement(localTx.escrow_agreement_id);

  if (localTx.transaction_type === "DEPLOY_CONTRACT") {
    await updateAgreement(agreement.id, { status: "OPEN" });
    log("agreement opened", agreement.id);
    return;
  }

  if (localTx.transaction_type === "DEPOSIT_APPROVAL") {
    await createDepositPayment(agreement);
    return;
  }

  if (localTx.transaction_type === "DEPOSIT_PAYMENT") {
    await updateAgreement(agreement.id, { status: "LOCKED" });
    log("agreement locked", agreement.id);
    return;
  }

  if (localTx.transaction_type === "RELEASE_PAYMENT") {
    await updateAgreement(agreement.id, { status: "CLOSED" });
    log("agreement closed", agreement.id);
  }
}

async function main() {
  const rows = await loadPendingTransactions();
  log(`checking ${rows.length} pending Circle transactions`);

  for (const row of rows) {
    try {
      const circleTx = await fetchCircleTransaction(row.circle_transaction_id);
      const state = await recordCircleState(row, circleTx);
      log(row.id, row.transaction_type, state);
      if (terminalStates.has(state) && state === "COMPLETE") {
        await handleComplete(row);
      }
    } catch (error) {
      console.error(new Date().toISOString(), "sync failed", row.id, error.message);
    }
  }
}

await main();

