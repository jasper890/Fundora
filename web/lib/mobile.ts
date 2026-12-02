/** Shared server rules for the ADR-0004 routes: callers, one-time codes, throttling, wallet proof. */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { z } from "zod";
import { accountIpDigest, LOGIN_WINDOW_MS, MAX_LOGIN_FAILURES } from "@/lib/auth/throttle";
import { loadAppUserByAuthId } from "@/lib/awards/queries";
import { sql } from "@/lib/db";
import { clientIp, jsonError } from "@/lib/http";
import { getRequestAuthUser } from "@/lib/supabase/server";
import { isValidPublicKey } from "@/lib/wallet/validation";

type Db = ReturnType<typeof sql>;

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RESET_CODE_TTL_MS = 24 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 10 * 60 * 1000;

export const isUuid = (value: string) => z.guid().safeParse(value).success;
export const Username = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,63}$/);

export const unauthenticated = () => jsonError("UNAUTHENTICATED", 401, "Sign in again.");
export const forbidden = () => jsonError("FORBIDDEN", 403, "You do not have access to this action.");
export const notFound = () => jsonError("NOT_FOUND", 404, "Not found, or you no longer have access.");
export const badOrigin = () => jsonError("ORIGIN_MISMATCH", 403, "Origin not allowed.");
export const rateLimited = () => jsonError("RATE_LIMITED", 429, "Too many attempts. Try again in 15 minutes.");
export const invalidBody = () => jsonError("INVALID_BODY", 400, "Check the fields and try again.");

/** The signed-in, active account (bearer or cookie), or null. */
export async function requestAppUser(request: Request) {
  const user = await getRequestAuthUser(request);
  return user ? loadAppUserByAuthId(user.id) : null;
}

/** A native-app call: no ambient credentials a cross-site page could borrow. */
export function isNativeRequest(request: Request): boolean {
  return process.env.MOBILE_BEARER_AUTH === "1" && !request.headers.has("origin") && !request.headers.has("cookie");
}

export async function isProgramSponsor(db: Db, programId: string, userId: string): Promise<boolean> {
  const rows = await db`select 1 from program_member
    where program_id = ${programId} and user_id = ${userId} and role = 'SPONSOR' and active = true limit 1`;
  return rows.length > 0;
}

// Crockford base32: no I, L, O or U to misread. 16 characters = 80 random bits.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function newCode(): string {
  const chars = Array.from(randomBytes(16), (byte) => ALPHABET[byte & 31]).join("");
  return chars.match(/.{4}/g)!.join("-");
}

/** Codes are high-entropy random, so a plain digest is enough to store and compare them. */
export function hashCode(code: string): string {
  const normalized = code.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return createHash("sha256").update(normalized).digest("hex");
}

/**
 * Counts an attempt before doing the work, so parallel guesses cannot pass the limit.
 * Returns null when blocked, else a refund to call after a successful attempt.
 */
export async function reserveAttempt(key: string, request: Request): Promise<(() => Promise<void>) | null> {
  const secret = process.env.AUTH_THROTTLE_SECRET;
  if (!secret) throw new Error("AUTH_THROTTLE_SECRET is not configured");
  const digest = accountIpDigest(key, clientIp(request), secret);
  const db = sql();
  const now = new Date();
  const cutoff = new Date(now.getTime() - LOGIN_WINDOW_MS);
  const [row] = await db`
    insert into login_attempt (account_ip_digest, window_started_at, failed_attempts, last_attempt_at, last_succeeded)
    values (${digest}, ${now}, 1, ${now}, false)
    on conflict (account_ip_digest) do update set
      window_started_at = case when login_attempt.window_started_at <= ${cutoff} then ${now} else login_attempt.window_started_at end,
      failed_attempts = case when login_attempt.window_started_at <= ${cutoff} then 1 else least(login_attempt.failed_attempts + 1, 1000) end,
      last_attempt_at = ${now}
    returning failed_attempts`;
  if (Number(row.failed_attempts) > MAX_LOGIN_FAILURES) return null;
  return async () => {
    await db`update login_attempt set failed_attempts = greatest(failed_attempts - 1, 0) where account_ip_digest = ${digest}`;
  };
}

/** SEP-53: ed25519 over sha256("Stellar Signed Message:\n" + message). Such a signature is never a transaction. */
export function verifyWalletSignature(wallet: string, message: string, signature: string): boolean {
  if (!isValidPublicKey(wallet)) return false;
  try {
    const hash = createHash("sha256").update(`Stellar Signed Message:\n${message}`, "utf8").digest();
    return Keypair.fromPublicKey(wallet).verify(hash, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

/** One live challenge per user and invite (null invite: a first sponsor's wallet). */
export async function issueWalletChallenge(
  db: Db,
  args: { userId: string; username: string; inviteId: string | null; wallet: string },
) {
  const expires = new Date(Date.now() + CHALLENGE_TTL_MS);
  const message = [
    "Fundora Testnet wallet link. This is not a transaction.",
    `account: ${args.username}`,
    args.inviteId ? `invite: ${args.inviteId}` : "purpose: first program",
    `wallet: ${args.wallet}`,
    `nonce: ${randomBytes(16).toString("hex")}`,
    `expires: ${expires.toISOString()}`,
  ].join("\n");
  await db`delete from wallet_challenge where user_id = ${args.userId} and invite_id is not distinct from ${args.inviteId}::uuid`;
  await db`insert into wallet_challenge (user_id, invite_id, public_wallet, message, expires_at)
    values (${args.userId}, ${args.inviteId}, ${args.wallet}, ${message}, ${expires})`;
  return { message, expires_at: expires.toISOString() };
}

/**
 * Burns the challenge, then checks the signature. Callers must not throw on false inside a transaction,
 * or the rollback would make the challenge usable again.
 */
export async function consumeWalletChallenge(
  db: Db,
  args: { userId: string; inviteId: string | null; wallet: string; signature: string },
): Promise<boolean> {
  const [challenge] = await db`update wallet_challenge set used_at = now()
    where user_id = ${args.userId} and invite_id is not distinct from ${args.inviteId}::uuid
      and public_wallet = ${args.wallet} and used_at is null and expires_at > now()
    returning message`;
  return !!challenge && verifyWalletSignature(args.wallet, String(challenge.message), args.signature);
}

export type InviteState = { member_id: unknown; proved_at: unknown; redeemed_by: unknown; expires_at: Date | string };

export const inviteExpired = (invite: InviteState) => new Date(invite.expires_at).getTime() <= Date.now();

export function inviteStatus(invite: InviteState) {
  if (invite.member_id) return "active";
  if (invite.proved_at) return "awaiting_staff";
  if (inviteExpired(invite)) return "expired";
  return invite.redeemed_by ? "redeemed" : "pending";
}
