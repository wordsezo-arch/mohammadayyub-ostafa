/**
 * TRC20 TXID Verification via TronScan public API.
 *
 * Verifies that a given transaction hash:
 *   1. Exists on the TRON blockchain and is confirmed
 *   2. Contains a USDT (TRC20) transfer TO our deposit address
 *   3. The transferred amount is within ±10% of the expected amount
 *      (10% tolerance absorbs on-chain fees / rounding)
 *
 * Uses the public TronScan API — no API key required.
 */

const TRONSCAN_TX = "https://apilist.tronscan.org/api/transaction-info";
const USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"; // USDT TRC20 contract
const USDT_DECIMALS = 6; // USDT uses 6 decimal places on TRON

export interface TxVerifyResult {
  verified:    boolean;
  confirmed:   boolean;
  amountUSDT:  number | null;
  toAddress:   string | null;
  fromAddress: string | null;
  message:     string;
}

interface TronScanTrc20Transfer {
  to_address:       string;
  from_address:     string;
  amount:           string;
  symbol:           string;
  contract_address: string;
}

interface TronScanTxInfo {
  confirmed?:          boolean;
  contractRet?:        string;
  trc20TransferInfo?:  TronScanTrc20Transfer[];
  [key: string]: unknown;
}

export async function verifyTRC20Txid(
  txid:            string,
  depositAddress:  string,
  expectedAmount:  number,   // in USDT (e.g. 100.00)
): Promise<TxVerifyResult> {
  if (!txid || txid.trim().length < 60) {
    return { verified: false, confirmed: false, amountUSDT: null, toAddress: null, fromAddress: null, message: "Invalid TXID format — TRON transaction hashes are 64 hex characters." };
  }

  let data: TronScanTxInfo;
  try {
    const resp = await fetch(`${TRONSCAN_TX}?hash=${encodeURIComponent(txid.trim())}`, {
      headers: { "Accept": "application/json" },
      signal:  AbortSignal.timeout(8_000),
    });
    if (!resp.ok) throw new Error(`TronScan responded ${resp.status}`);
    data = await resp.json() as TronScanTxInfo;
  } catch (err) {
    return { verified: false, confirmed: false, amountUSDT: null, toAddress: null, fromAddress: null, message: `Could not reach the TRON network to verify this transaction. Please try again shortly.` };
  }

  // TronScan returns an empty object {} for unknown hashes
  if (!data.trc20TransferInfo && !data.confirmed) {
    return { verified: false, confirmed: false, amountUSDT: null, toAddress: null, fromAddress: null, message: "Transaction not found on TRON. It may be unconfirmed or the TXID is incorrect." };
  }

  const confirmed   = data.confirmed === true && data.contractRet === "SUCCESS";
  const transfers   = data.trc20TransferInfo ?? [];

  // Find a USDT transfer to our deposit address
  const usdtTransfer = transfers.find(
    t =>
      t.contract_address?.toLowerCase() === USDT_CONTRACT.toLowerCase() &&
      t.to_address?.toLowerCase() === depositAddress.toLowerCase() &&
      t.symbol === "USDT",
  );

  if (!usdtTransfer) {
    return {
      verified:    false,
      confirmed,
      amountUSDT:  null,
      toAddress:   null,
      fromAddress: null,
      message:     confirmed
        ? "Transaction found but contains no USDT transfer to the deposit address. Make sure you sent USDT (TRC20) to the correct address."
        : "Transaction found but not yet confirmed. Please wait for network confirmation and try again.",
    };
  }

  const amountUSDT  = parseFloat(usdtTransfer.amount) / Math.pow(10, USDT_DECIMALS);
  const tolerance   = 0.10; // 10%
  const amountMatch = Math.abs(amountUSDT - expectedAmount) / expectedAmount <= tolerance;

  if (!confirmed) {
    return { verified: false, confirmed: false, amountUSDT, toAddress: usdtTransfer.to_address, fromAddress: usdtTransfer.from_address, message: `USDT transfer found (${amountUSDT.toFixed(2)} USDT) but not yet confirmed by the network. Please wait a few minutes and resubmit.` };
  }

  if (!amountMatch) {
    return {
      verified:    false,
      confirmed,
      amountUSDT,
      toAddress:   usdtTransfer.to_address,
      fromAddress: usdtTransfer.from_address,
      message:     `Amount mismatch: on-chain transfer is ${amountUSDT.toFixed(2)} USDT but you entered ${expectedAmount.toFixed(2)} USDT. Please correct the amount.`,
    };
  }

  return {
    verified:    true,
    confirmed:   true,
    amountUSDT,
    toAddress:   usdtTransfer.to_address,
    fromAddress: usdtTransfer.from_address,
    message:     `Verified ✓ — ${amountUSDT.toFixed(2)} USDT confirmed on-chain to the correct deposit address.`,
  };
}
