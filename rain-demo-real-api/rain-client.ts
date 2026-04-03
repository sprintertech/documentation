/**
 * Rain Card API client with mock fallback.
 *
 * When RAIN_API_KEY is set → real API calls to Rain's dev environment.
 * When RAIN_API_KEY is empty → returns realistic mock responses so the
 * rest of the demo flow can be validated end-to-end.
 */

import "dotenv/config";

const RAIN_API_KEY = process.env.RAIN_API_KEY || "";
const RAIN_API_URL =
  process.env.RAIN_API_URL || "https://api-dev.raincards.xyz/v1/issuing";

export const isRainLive = !!RAIN_API_KEY;

type Logger = (msg: string, type?: string) => void;

// ── Real API caller ──────────────────────────────────────────────────────────

async function rainFetch(
  method: string,
  path: string,
  body?: any
): Promise<any> {
  const url = `${RAIN_API_URL}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      "Api-Key": RAIN_API_KEY,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Rain API ${res.status} ${method} ${path}: ${text}`);
  }
  return text ? JSON.parse(text) : {};
}

// ── Mock data generators ─────────────────────────────────────────────────────

let mockCounter = 1000;
function mockId(prefix: string) {
  return `${prefix}_mock_${++mockCounter}`;
}

function mockUser(walletAddress: string) {
  return {
    id: mockId("usr"),
    firstName: "Demo",
    lastName: "approved",
    email: "demo@sprinter.tech",
    applicationStatus: "approved",
    walletAddress,
    createdAt: new Date().toISOString(),
  };
}

function mockCard(userId: string) {
  return {
    id: mockId("card"),
    userId,
    type: "virtual",
    status: "active",
    last4: "4242",
    network: "visa",
    currency: "USD",
    spendingLimit: { amount: 100000, frequency: "allTime" },
    createdAt: new Date().toISOString(),
  };
}

function mockContract(userId: string, chainId: number) {
  return {
    id: mockId("ctr"),
    userId,
    chainId,
    depositAddress: "0x" + "a1b2c3d4e5".repeat(4).slice(0, 40),
    tokens: [
      {
        symbol: "USDC",
        address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
        decimals: 6,
      },
    ],
    createdAt: new Date().toISOString(),
  };
}

// ── Public API ───────────────────────────────────────────────────────────────

export async function createUser(
  walletAddress: string,
  log: Logger
): Promise<any> {
  log(`Rain: Creating user (KYC) for wallet ${walletAddress.slice(0, 10)}...`);

  if (!isRainLive) {
    log("Rain: [MOCK] Auto-approved user (no API key set)", "warn");
    return mockUser(walletAddress);
  }

  const application = await rainFetch("POST", "/applications/user", {
    firstName: "Demo",
    lastName: "approved", // sandbox auto-approve trick
    email: "demo@sprinter.tech",
    walletAddress,
    birthDate: "1990-01-15",
    nationalId: "123456789",
    countryOfIssue: "US",
    address: {
      line1: "123 Demo St",
      city: "San Francisco",
      country: "United States",
      countryCode: "US",
      postalCode: "94105",
      region: "CA",
    },
    ipAddress: "127.0.0.1",
    occupation: "15-1252",
    annualSalary: "50000-100000",
    accountPurpose: "web3Payments",
    expectedMonthlyVolume: "1000-5000",
    isTermsOfServiceAccepted: true,
  });

  log(`Rain: Application created — ${application.id} (status: ${application.applicationStatus})`);
  return application;
}

export async function getApplication(applicationId: string, log: Logger): Promise<any> {
  if (!isRainLive) {
    return { ...mockUser("0x0"), id: applicationId, applicationStatus: "approved" };
  }
  return rainFetch("GET", `/applications/user/${applicationId}`);
}

export async function retrieveContract(
  userId: string,
  chainId: number,
  log: Logger
): Promise<any> {
  log(`Rain: Retrieving contract for user on chain ${chainId}...`);

  if (!isRainLive) {
    const ctr = mockContract(userId, chainId);
    log(
      `Rain: [MOCK] Contract found — deposit to ${ctr.depositAddress.slice(0, 14)}...`,
      "warn"
    );
    return ctr;
  }

  // Rain auto-creates contracts for approved users (delivered via contract.created webhook).
  // We retrieve the existing contract rather than creating one.
  const contracts = await rainFetch("GET", `/users/${userId}/contracts`);
  const contract = Array.isArray(contracts)
    ? contracts.find((c: any) => c.chainId === chainId) || contracts[0]
    : contracts;

  if (!contract?.depositAddress) {
    throw new Error("No deposit address available — contract may not be ready yet");
  }
  log(
    `Rain: Contract found — deposit to ${contract.depositAddress.slice(0, 14)}...`
  );
  return contract;
}

export async function issueCard(userId: string, log: Logger): Promise<any> {
  log("Rain: Issuing virtual Visa card...");

  if (!isRainLive) {
    const card = mockCard(userId);
    log(
      `Rain: [MOCK] Card issued — **** ${card.last4} (${card.network})`,
      "warn"
    );
    return card;
  }

  const card = await rainFetch("POST", `/users/${userId}/cards`, {
    type: "virtual",
  });
  log(
    `Rain: Card issued — ${card.id} (**** ${card.last4 || "????"}, ${card.network || "visa"})`
  );
  return card;
}

// Note: Rain-Managed funding is done on-chain by sending tokens to the
// contract's depositAddress. Rain detects the deposit automatically —
// there is no "fund" or "payments" API endpoint.

export async function getCardSecrets(
  cardId: string,
  log: Logger
): Promise<any> {
  log("Rain: Retrieving card details (PAN, CVC)...");

  if (!isRainLive) {
    log("Rain: [MOCK] Card secrets — PAN: 4242...4242, CVC: ***", "warn");
    return {
      pan: "4242424242424242",
      cvc: "***",
      expMonth: "12",
      expYear: "2028",
    };
  }

  // Real API requires an RSA-OAEP encrypted SessionId header.
  // 1. Generate a random 32-byte session key
  // 2. Encrypt it with Rain's RSA public key (see docs: SessionId Public Keys)
  // 3. Pass as SessionId header — response fields (encryptedPan, encryptedCvc)
  //    must be decrypted client-side with the session key using AES.
  // This demo does not implement full PCI-compliant decryption.
  throw new Error(
    "Card secret retrieval requires RSA-OAEP SessionId encryption — not implemented in demo"
  );
}
