/** ADR-0004 routes: results and refusals, with the database and Supabase Auth faked. */
import { createHash } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const rules: [string, unknown][] = [];
  const calls: { text: string; values: unknown[] }[] = [];
  const query = (strings: TemplateStringsArray, ...values: unknown[]) => {
    if (!(strings as unknown as { raw?: unknown }).raw) return strings; // db(ids) helper
    const text = Array.from(strings).join(" ? ").replace(/\s+/g, " ").trim().toLowerCase();
    calls.push({ text, values });
    const rule = rules.find(([needle]) => text.includes(needle));
    const rows = typeof rule?.[1] === "function" ? (rule[1] as (v: unknown[]) => unknown)(values) : rule?.[1] ?? [];
    return rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows);
  };
  return {
    rules, calls, query,
    authUser: vi.fn(), appUser: vi.fn(), awards: vi.fn(),
    createUser: vi.fn(), deleteUser: vi.fn(), updateUser: vi.fn(),
    tokenSignIn: vi.fn(), tokenSignOut: vi.fn(), tokenGetUser: vi.fn(), tokenUpdate: vi.fn(), adminSignOut: vi.fn(),
    cookieSignOut: vi.fn(), verifierOptions: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  sql: () => mocks.query,
  withTransaction: (fn: (tx: unknown) => unknown) => fn(mocks.query),
}));
vi.mock("@/lib/supabase/server", () => ({
  getRequestAuthUser: mocks.authUser,
  createSupabaseServerClient: async () => ({ auth: { signOut: mocks.cookieSignOut } }),
  createSupabaseTokenClient: () => ({
    auth: {
      getUser: mocks.tokenGetUser, signInWithPassword: mocks.tokenSignIn, signOut: mocks.tokenSignOut,
      updateUser: mocks.tokenUpdate, admin: { signOut: mocks.adminSignOut },
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdmin: () => ({
    auth: { admin: { createUser: mocks.createUser, deleteUser: mocks.deleteUser, updateUserById: mocks.updateUser } },
  }),
}));
vi.mock("@/lib/awards/queries", async () => {
  const actual = await vi.importActual<typeof import("@/lib/awards/queries")>("@/lib/awards/queries");
  return { myRoles: actual.myRoles, loadAppUserByAuthId: mocks.appUser, listVisibleAwardsForUser: mocks.awards };
});
vi.mock("@/lib/awards/projectCreation", () => ({ loadProjectVerifierOptions: mocks.verifierOptions }));

import { GET as activity } from "@/app/api/v1/activity/route";
import { DELETE as discard } from "@/app/api/v1/awards/[id]/route";
import { POST as review } from "@/app/api/v1/awards/[id]/review/route";
import { GET as caseDetail } from "@/app/api/v1/cases/[id]/route";
import { POST as caseOutcome } from "@/app/api/v1/cases/[id]/outcome/route";
import { GET as caseList, POST as caseOpen } from "@/app/api/v1/cases/route";
import { POST as reissue } from "@/app/api/v1/invites/[id]/reissue/route";
import { POST as challenge } from "@/app/api/v1/invites/[id]/wallet-challenge/route";
import { POST as proof } from "@/app/api/v1/invites/[id]/wallet-proof/route";
import { POST as preview } from "@/app/api/v1/invites/preview/route";
import { POST as redeem } from "@/app/api/v1/invites/redeem/route";
import { GET as status } from "@/app/api/v1/operations/[id]/status/route";
import { POST as createAward } from "@/app/api/v1/programs/[id]/awards/route";
import { GET as inviteList, POST as inviteCreate } from "@/app/api/v1/programs/[id]/invites/route";
import { GET as programList, POST as programCreate } from "@/app/api/v1/programs/route";
import { POST as sponsorChallenge } from "@/app/api/v1/programs/wallet-challenge/route";
import { POST as logout } from "@/app/api/v1/session/logout/route";
import { POST as password } from "@/app/api/v1/session/password/route";
import { POST as recover } from "@/app/api/v1/session/recover/route";
import { GET as session } from "@/app/api/v1/session/route";
import { POST as confirm } from "@/app/api/v1/staff/invites/[id]/confirm/route";
import { GET as queue } from "@/app/api/v1/staff/queue/route";
import { POST as resetCodes } from "@/app/api/v1/staff/reset-codes/route";
import { POST as sponsors } from "@/app/api/v1/staff/sponsors/route";
import { hashCode, newCode, verifyWalletSignature } from "@/lib/mobile";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const ORIGIN = "https://proofpay.test";
const future = () => new Date(Date.now() + 86_400_000);
const past = () => new Date(Date.now() - 1000);
const wallet = Keypair.random();
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) });
const user = { id: "me", username: "reviewer", is_staff: false, is_active: true };
const staff = { ...user, is_staff: true };

/** A native-app request: no Origin, no cookie. */
function req(body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? "GET" : "POST", url = "/api/v1/x") {
  return new Request(ORIGIN + url, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const bearer = { Authorization: "Bearer phone-token" };
const app = (body?: unknown, method?: string, url?: string) => req(body, bearer, method, url);
const crossSite = (body: unknown, method = "POST") => req(body, { Origin: "https://attacker.test", Cookie: "sb=1" }, method);
const on = (needle: string, rows: unknown) => mocks.rules.unshift([needle, rows]);
const ran = (needle: string) => mocks.calls.filter((call) => call.text.includes(needle));
const code = async (response: Response) => (await response.json()).error?.code;
const sign = (message: string, key = wallet) =>
  Buffer.from(key.sign(createHash("sha256").update(`Stellar Signed Message:\n${message}`).digest())).toString("base64");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rules.length = 0;
  mocks.calls.length = 0;
  process.env.MOBILE_BEARER_AUTH = "1";
  process.env.AUTH_THROTTLE_SECRET = "test-secret";
  mocks.authUser.mockResolvedValue({ id: "me" });
  mocks.appUser.mockResolvedValue(user);
  mocks.awards.mockResolvedValue([]);
  mocks.createUser.mockResolvedValue({ data: { user: { id: "new-user" } }, error: null });
  mocks.deleteUser.mockResolvedValue({ error: null });
  mocks.updateUser.mockResolvedValue({ error: null });
  mocks.tokenSignIn.mockResolvedValue({ data: { session: { access_token: "a", refresh_token: "r", expires_at: 5 } }, error: null });
  mocks.adminSignOut.mockResolvedValue({ error: null });
  on("insert into login_attempt", [{ failed_attempts: 1 }]);
});

describe("codes and wallet proof", () => {
  it("makes 80-bit codes and compares them however they were typed", () => {
    const value = newCode();
    expect(value).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(newCode()).not.toBe(value);
    expect(hashCode("abcd-0000-1111-wxyz")).toBe(hashCode(" ABCD OOOO ILIL WXYZ "));
  });

  it("accepts the published SEP-53 vector and nothing else", () => {
    const address = "GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L";
    const signature = "fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA==";
    expect(verifyWalletSignature(address, "Hello, World!", signature)).toBe(true);
    expect(verifyWalletSignature(address, "Hello, World?", signature)).toBe(false);
    expect(verifyWalletSignature(wallet.publicKey(), "Hello, World!", signature)).toBe(false);
    expect(verifyWalletSignature("GNOTAKEY", "Hello, World!", signature)).toBe(false);
  });
});

describe("cross-site and anonymous callers", () => {
  const writes: [string, () => Promise<Response>][] = [
    ["invite create", () => inviteCreate(crossSite({}), ctx())],
    ["reissue", () => reissue(crossSite({}), ctx())],
    ["preview", () => preview(crossSite({ code: "x" }))],
    ["redeem", () => redeem(crossSite({ code: "x" }))],
    ["wallet challenge", () => challenge(crossSite({}), ctx())],
    ["wallet proof", () => proof(crossSite({}), ctx())],
    ["sponsor challenge", () => sponsorChallenge(crossSite({}))],
    ["program create", () => programCreate(crossSite({}))],
    ["award create", () => createAward(crossSite({}), ctx())],
    ["recover", () => recover(crossSite({}))],
    ["password", () => password(crossSite({}))],
    ["logout", () => logout(crossSite({}))],
    ["case open", () => caseOpen(crossSite({}))],
    ["case outcome", () => caseOutcome(crossSite({}), ctx())],
    ["confirm", () => confirm(crossSite({}), ctx())],
    ["sponsors", () => sponsors(crossSite({}))],
    ["reset codes", () => resetCodes(crossSite({}))],
    ["discard", () => discard(crossSite({}, "DELETE"), ctx())],
  ];
  it.each(writes)("refuses a cross-site cookie write: %s", async (_name, call) => {
    const response = await call();
    expect(response.status).toBe(403);
    expect(mocks.calls).toHaveLength(0);
  });

  const signedIn: [string, () => Promise<Response>][] = [
    ["programs", () => programList(app())],
    ["program create", () => programCreate(app({}))],
    ["sponsor challenge", () => sponsorChallenge(app({}))],
    ["invite list", () => inviteList(app(), ctx())],
    ["invite create", () => inviteCreate(app({}), ctx())],
    ["reissue", () => reissue(app({}), ctx())],
    ["wallet challenge", () => challenge(app({}), ctx())],
    ["wallet proof", () => proof(app({}), ctx())],
    ["activity", () => activity(app())],
    ["cases", () => caseList(app())],
    ["case open", () => caseOpen(app({}))],
    ["case", () => caseDetail(app(), ctx())],
    ["case outcome", () => caseOutcome(app({}), ctx())],
    ["queue", () => queue(app())],
    ["confirm", () => confirm(app({}), ctx())],
    ["sponsors", () => sponsors(app({}))],
    ["reset codes", () => resetCodes(app({}))],
    ["discard", () => discard(app(undefined, "DELETE"), ctx())],
  ];
  it.each(signedIn)("requires a session: %s", async (_name, call) => {
    mocks.authUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(mocks.calls).toHaveLength(0);
  });

  const staffOnly: [string, () => Promise<Response>][] = [
    ["queue", () => queue(app())],
    ["confirm", () => confirm(app({}), ctx())],
    ["sponsors", () => sponsors(app({ username: "someone" }))],
    ["reset codes", () => resetCodes(app({ username: "someone" }))],
    ["case outcome", () => caseOutcome(app({ status: "OPEN" }), ctx())],
  ];
  it.each(staffOnly)("is staff only: %s", async (_name, call) => {
    expect((await call()).status).toBe(403);
    expect(mocks.calls).toHaveLength(0);
  });

  it("keeps public routes closed to origin-less callers while bearer auth is off", async () => {
    delete process.env.MOBILE_BEARER_AUTH;
    expect((await preview(req({ code: "x" }))).status).toBe(403);
    expect((await redeem(req({ code: "x", username: "newperson", password: "long-enough" }))).status).toBe(403);
    expect((await recover(req({ username: "a", code: "x", new_password: "long-enough" }))).status).toBe(403);
    expect(mocks.calls).toHaveLength(0);
  });
});

describe("invites", () => {
  it("lets only the sponsor list or create them", async () => {
    expect((await inviteList(app(), ctx())).status).toBe(403);
    expect((await inviteCreate(app({ role: "RECIPIENT", label: "Ana" }), ctx())).status).toBe(403);
    expect(ran("insert into program_invite")).toHaveLength(0);
  });

  it("returns a new code once and stores only its hash", async () => {
    on("from program_member where program_id", [{}]);
    on("insert into program_invite", [{ id: OTHER }]);
    expect((await inviteCreate(app({ role: "SPONSOR", label: "Ana" }), ctx())).status).toBe(400);
    const response = await inviteCreate(app({ role: "RECIPIENT", label: "Ana" }), ctx());
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ id: OTHER, code: expect.any(String), expires_at: expect.any(String) });
    const stored = ran("insert into program_invite")[0].values;
    expect(stored).toContain(hashCode(body.code));
    expect(stored).not.toContain(body.code);
  });

  it("derives each invite's status", async () => {
    on("from program_member where program_id", [{}]);
    const row = { role: "RECIPIENT", label: "x", expires_at: future(), redeemed_by: null, proved_at: null, member_id: null };
    on("from program_invite where program_id", [
      { ...row, id: "1" }, { ...row, id: "2", redeemed_by: "u" }, { ...row, id: "3", proved_at: new Date() },
      { ...row, id: "4", member_id: "m" }, { ...row, id: "5", expires_at: past() },
    ]);
    const { invites } = await (await inviteList(app(), ctx())).json();
    expect(invites.map((i: { status: string }) => i.status)).toEqual(["pending", "redeemed", "awaiting_staff", "active", "expired"]);
    expect(Object.keys(invites[0]).sort()).toEqual(["expires_at", "id", "label", "role", "status"]);
  });

  it("reissues only for the sponsor and only while unfinished", async () => {
    on("from program_invite where id", [{ id: ID, program_id: "p", member_id: null }]);
    expect((await reissue(app({}), ctx())).status).toBe(404);
    on("from program_member where program_id", [{}]);
    const response = await reissue(app({}), ctx());
    expect(await response.json()).toMatchObject({ id: ID, code: expect.any(String) });
    expect(ran("redeemed_by = null")).toHaveLength(1);
    on("from program_invite where id", [{ id: ID, program_id: "p", member_id: "m" }]);
    expect(await code(await reissue(app({}), ctx()))).toBe("INVITE_COMPLETE");
  });

  it("previews with the code, hides everything without it, and is throttled", async () => {
    const missed = await preview(req({ code: "NOPE" }));
    expect(missed.status).toBe(404);
    expect(await code(missed)).toBe("INVALID_CODE");
    expect(ran("greatest(failed_attempts - 1")).toHaveLength(0);
    on("where i.code_hash", [{ id: ID, role: "VERIFIER", expires_at: future(), program_title: "Cleanup", sponsor_name: "sponsor" }]);
    expect(await (await preview(req({ code: "GOOD" }))).json()).toEqual({
      invite_id: ID, program_title: "Cleanup", sponsor_name: "sponsor", role: "VERIFIER", status: "pending",
    });
    on("insert into login_attempt", [{ failed_attempts: 6 }]);
    mocks.calls.length = 0;
    expect((await preview(req({ code: "GOOD" }))).status).toBe(429);
    expect(ran("code_hash")).toHaveLength(0);
  });

  it("gives one answer for unknown, expired and already used codes", async () => {
    const invite = { id: ID, program_id: "p", expires_at: future(), redeemed_by: null };
    for (const rows of [[], [{ ...invite, expires_at: past() }], [{ ...invite, redeemed_by: "someone-else" }]]) {
      on("from program_invite where code_hash", rows);
      const response = await redeem(app({ code: "X" }));
      expect(response.status).toBe(404);
      expect(await code(response)).toBe("INVALID_CODE");
    }
    expect(ran("set redeemed_by")).toHaveLength(0);
  });

  it("binds a signed-in account once, and refuses an existing member", async () => {
    on("from program_invite where code_hash", [{ id: ID, program_id: "p", expires_at: future(), redeemed_by: null }]);
    expect(await (await redeem(app({ code: "X" }))).json()).toEqual({ invite_id: ID });
    expect(ran("set redeemed_by")[0].values).toContain("me");
    on("select 1 from program_member", [{}]);
    expect(await code(await redeem(app({ code: "X" })))).toBe("ALREADY_MEMBER");
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("never turns a stale token into a new account", async () => {
    mocks.authUser.mockResolvedValue(null);
    expect((await redeem(app({ code: "X", username: "newperson", password: "long-enough" }))).status).toBe(401);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("creates an account for a valid code and returns tokens to the app only", async () => {
    mocks.authUser.mockResolvedValue(null);
    const body = { code: "X", username: "NewPerson", password: "long-enough" };
    expect((await redeem(req(body, { Origin: ORIGIN }))).status).toBe(403);
    expect((await redeem(req({ code: "X" }))).status).toBe(400);
    expect(await code(await redeem(req(body)))).toBe("INVALID_CODE");
    expect(mocks.createUser).not.toHaveBeenCalled();

    on("redeemed_by is null and expires_at", [{ id: ID }]);
    on("from program_invite where code_hash = ? for update", [{ id: ID, program_id: "p", expires_at: future(), redeemed_by: null }]);
    const response = await redeem(req(body));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ invite_id: ID, username: "newperson", access_token: "a", refresh_token: "r", expires_at: 5 });
    expect(ran("insert into app_user")).toHaveLength(1);

    mocks.createUser.mockResolvedValueOnce({ data: { user: null }, error: { message: "exists" } });
    expect(await code(await redeem(req(body)))).toBe("USERNAME_UNAVAILABLE");

    // Someone else claimed the invite between the check and the lock: the new auth account is removed.
    on("from program_invite where code_hash = ? for update", [{ id: ID, program_id: "p", expires_at: future(), redeemed_by: "winner" }]);
    expect(await code(await redeem(req(body)))).toBe("INVALID_CODE");
    expect(mocks.deleteUser).toHaveBeenCalledWith("new-user");
  });
});

describe("wallet proof", () => {
  const invite = { id: ID, program_id: "p", role: "RECIPIENT", expires_at: future(), redeemed_by: "me", proved_at: null, member_id: null };
  const send = (signature = sign("challenge-text")) => proof(app({ public_wallet: wallet.publicKey(), signature }), ctx());

  it("issues a challenge only to the invitee, bound to user, invite and wallet", async () => {
    const body = { public_wallet: wallet.publicKey() };
    expect((await challenge(app(body), ctx())).status).toBe(404);
    on("from program_invite where id", [invite]);
    expect((await challenge(app({ public_wallet: "G".repeat(56) }), ctx())).status).toBe(400);
    const result = await (await challenge(app(body), ctx())).json();
    expect(result.message).toContain("account: reviewer");
    expect(result.message).toContain(`invite: ${ID}`);
    expect(result.message).toContain(`wallet: ${wallet.publicKey()}`);
    expect(new Date(result.expires_at).getTime()).toBeGreaterThan(Date.now());
    on("from program_invite where id", [{ ...invite, expires_at: past() }]);
    expect(await code(await challenge(app(body), ctx()))).toBe("INVITE_EXPIRED");
  });

  it("makes a recipient active and leaves a verifier for staff", async () => {
    on("from program_invite where id", [invite]);
    on("update wallet_challenge set used_at", [{ message: "challenge-text" }]);
    on("insert into program_member", [{ id: "member" }]);
    expect(await (await send()).json()).toEqual({ status: "active" });
    expect(ran("insert into program_member")).toHaveLength(1);
    on("from program_invite where id", [{ ...invite, role: "VERIFIER" }]);
    mocks.calls.length = 0;
    expect(await (await send()).json()).toEqual({ status: "awaiting_staff" });
    expect(ran("insert into program_member")).toHaveLength(0);
  });

  it("refuses a wrong signer, a spent challenge, a taken wallet and a stranger", async () => {
    expect((await send()).status).toBe(404);
    on("from program_invite where id", [invite]);
    expect(await code(await send())).toBe("INVALID_PROOF"); // no live challenge
    on("update wallet_challenge set used_at", [{ message: "challenge-text" }]);
    expect(await code(await send(sign("challenge-text", Keypair.random())))).toBe("INVALID_PROOF");
    on("select user_id from program_member", [{ user_id: "someone" }]);
    expect(await code(await send())).toBe("WALLET_IN_USE");
    on("select user_id from program_member", [{ user_id: "me" }]);
    expect(await code(await send())).toBe("ALREADY_MEMBER");
    expect(ran("insert into program_member")).toHaveLength(0);
  });
});

describe("programs", () => {
  const dates = {
    claim_deadline: new Date(Date.now() + 86_400_000).toISOString(),
    review_deadline: new Date(Date.now() + 172_800_000).toISOString(),
    payout_deadline: new Date(Date.now() + 259_200_000).toISOString(),
  };
  const body = { title: "Cleanup", requirements_text: "Attend", ...dates };
  const proven = () => ({ ...body, sponsor_wallet: wallet.publicKey(), signature: sign("challenge-text") });

  it("hides other participants and wallets from non-sponsors", async () => {
    const program = { id: "p", title: "Cleanup", requirements_text: "Attend", my_role: "RECIPIENT", claim_deadline: future(), review_deadline: future(), payout_deadline: future(), award_count: 2 };
    const member = (user_id: string, role: string) => ({ id: `m-${user_id}`, program_id: "p", user_id, username: user_id, role, public_wallet: `G-${user_id}`, active: true });
    on("from program_member pm join program p", [program]);
    on("from program_member pm join app_user u", [member("boss", "SPONSOR"), member("me", "RECIPIENT"), member("peer", "RECIPIENT")]);
    let [result] = (await (await programList(app())).json()).programs;
    expect(result).toMatchObject({ award_count: 2, award_limit: 10, my_role: "RECIPIENT" });
    expect(result.members.map((m: { user_id: string; public_wallet: string | null }) => [m.user_id, m.public_wallet]))
      .toEqual([["boss", null], ["me", "G-me"]]);
    on("from program_member pm join program p", [{ ...program, my_role: "SPONSOR" }]);
    [result] = (await (await programList(app())).json()).programs;
    expect(result.members).toHaveLength(3);
    expect(result.members[2].public_wallet).toBe("G-peer");
  });

  it("refuses a first program without a staff grant", async () => {
    expect((await programCreate(app(body))).status).toBe(403);
    expect((await sponsorChallenge(app({ public_wallet: wallet.publicKey() }))).status).toBe(403);
    expect(ran("insert into program")).toHaveLength(0);
  });

  it("creates a granted sponsor's first program from a proven wallet", async () => {
    on("select 1 from sponsor_grant", [{}]);
    on("insert into program (", [{ id: OTHER }]);
    expect((await sponsorChallenge(app({ public_wallet: wallet.publicKey() }))).status).toBe(200);
    expect(await code(await programCreate(app(body)))).toBe("WALLET_REQUIRED");
    expect(await code(await programCreate(app(proven())))).toBe("INVALID_PROOF");
    expect(ran("insert into program (")).toHaveLength(0);
    on("update wallet_challenge set used_at", [{ message: "challenge-text" }]);
    const response = await programCreate(app(proven()));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: OTHER });
    expect(ran("insert into program_member")[0].values).toContain(wallet.publicKey());
  });

  it("keeps the existing verifier choice for sponsors, now over bearer", async () => {
    mocks.verifierOptions.mockResolvedValue([]);
    expect((await programCreate(app({ ...body, verifier_member_id: ID }))).status).toBe(403);
    mocks.verifierOptions.mockResolvedValue([{ id: ID, verifier_user_id: "v", sponsor_wallet: "GS", verifier_wallet: "GV" }]);
    on("insert into program (", [{ id: OTHER }]);
    expect((await programCreate(app({ ...body, verifier_member_id: ID }))).status).toBe(201);
    expect(ran("insert into program_member")).toHaveLength(2);
  });

  it("creates an award over bearer, only for the program's sponsor", async () => {
    on("from program where id", [{ id: ID, sponsor_user_id: "boss", verifier_user_id: "v" }]);
    on("from program_member where program_id", [
      { id: "s", user_id: "boss", role: "SPONSOR", active: true, public_wallet: "GS" },
      { id: "v", user_id: "v", role: "VERIFIER", active: true, public_wallet: "GV" },
    ]);
    // This route uses db.begin directly.
    const begin = (fn: (tx: unknown) => unknown) => fn(mocks.query);
    Object.assign(mocks.query, { begin });
    const response = await createAward(app({ recipient_user_id: OTHER, recipient_wallet: wallet.publicKey() }), ctx());
    expect(response.status).toBe(403);
    expect(ran("insert into award")).toHaveLength(0);
  });
});

describe("account routes", () => {
  const recovery = { username: "Ana", code: "AAAA-BBBB-CCCC-DDDD", new_password: "brand-new-pass" };

  it("answers an unknown user and a wrong code identically", async () => {
    const response = await recover(req(recovery));
    expect(response.status).toBe(400);
    expect(await code(response)).toBe("INVALID_RECOVERY");
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("sets the password once, ends other sessions and is throttled", async () => {
    on("update password_reset_code c", [{ id: "c1", user_id: "u1", username: "ana" }]);
    expect(await (await recover(req(recovery))).json()).toEqual({ recovered: true });
    expect(mocks.updateUser).toHaveBeenCalledWith("u1", { password: recovery.new_password });
    expect(mocks.tokenSignOut).toHaveBeenCalledWith({ scope: "global" });
    expect(ran("update password_reset_code c")[0].values).toContain(hashCode(recovery.code));

    mocks.updateUser.mockResolvedValueOnce({ error: { message: "weak" } });
    expect(await code(await recover(req(recovery)))).toBe("PASSWORD_REJECTED");
    expect(ran("set used_at = null")).toHaveLength(1);

    on("insert into login_attempt", [{ failed_attempts: 6 }]);
    mocks.calls.length = 0;
    expect((await recover(req(recovery))).status).toBe(429);
    expect(ran("password_reset_code")).toHaveLength(0);
  });

  it("changes a password over bearer and hands back the surviving session", async () => {
    mocks.tokenGetUser.mockResolvedValue({ data: { user: { id: "me", email: "me@users.proofpay.local" } } });
    mocks.tokenUpdate.mockResolvedValue({ error: null });
    const response = await password(app({ current_password: "old-password", new_password: "new-password", confirm_password: "new-password" }));
    expect(await response.json()).toEqual({ password_changed: true, access_token: "a", refresh_token: "r", expires_at: 5 });
    expect(mocks.tokenGetUser).toHaveBeenCalledWith("phone-token");
  });

  it("signs out only the phone's session over bearer, and cookies as before", async () => {
    expect(await (await logout(app({}))).json()).toEqual({ authenticated: false });
    expect(mocks.adminSignOut).toHaveBeenCalledWith("phone-token", "local");
    expect(mocks.cookieSignOut).not.toHaveBeenCalled();
    mocks.adminSignOut.mockResolvedValueOnce({ error: { status: 500 } });
    expect((await logout(app({}))).status).toBe(503);
    await logout(req({}, { Origin: ORIGIN, Cookie: "sb=1" }));
    expect(mocks.cookieSignOut).toHaveBeenCalled();
  });

  it("reports whether the account may create a program", async () => {
    expect((await (await session(app())).json()).can_create_program).toBe(false);
    on("from sponsor_grant", [{}]);
    expect(await (await session(app())).json()).toMatchObject({ can_create_program: true, is_staff: false });
  });
});

describe("draft discard", () => {
  const draft = { status: "CREATED", contract_id: null, discarded_at: null, sponsor_user_id: "me", sponsor_active: true, verifier_user_id: "v", recipient_user_id: "r" };
  const send = () => discard(app(undefined, "DELETE"), ctx());

  it("refuses everyone but the sponsor, and anything that reached or may reach the chain", async () => {
    expect((await send()).status).toBe(404);
    on("from award a", [{ ...draft, sponsor_user_id: "boss" }]);
    expect((await send()).status).toBe(404);
    on("from award a", [{ ...draft, sponsor_user_id: "boss", recipient_user_id: "me" }]);
    expect((await send()).status).toBe(403);
    on("from award a", [{ ...draft, contract_id: "C1" }]);
    expect(await code(await send())).toBe("NOT_A_DRAFT");
    on("from award a", [draft]);
    on("select 1 from chain_operation", [{}]);
    expect(await code(await send())).toBe("UNRESOLVED_OPERATION");
    expect(ran("set discarded_at")).toHaveLength(0);
  });

  it("hides the sponsor's never-deployed draft without deleting it", async () => {
    on("from award a", [draft]);
    expect(await (await send()).json()).toEqual({ id: ID, discarded: true });
    expect(ran("set discarded_at")).toHaveLength(1);
    expect(ran("for update of a")).toHaveLength(1);
    expect(ran("delete from")).toHaveLength(0);
  });
});

describe("activity and status", () => {
  const award = (role: string) => ({
    id: ID,
    sponsor_member: { user_id: role === "SPONSOR" ? "me" : "s", role: "SPONSOR", active: true },
    verifier_member: { user_id: "v", role: "VERIFIER", active: true },
    recipient_member: { user_id: role === "RECIPIENT" ? "me" : "r", role: "RECIPIENT", active: true },
    verifier_sync_required: false,
  });
  const row = { id: "op", kind: "chain", action: "PAY", status: "CONFIRMED_SUCCESS", award_id: ID, award_title: "Cleanup", at: new Date(0), tx_hash: "h", ledger: "7", base_units: "200000000" };

  it("returns nothing for an award the caller cannot see", async () => {
    mocks.awards.mockResolvedValue([award("RECIPIENT")]);
    expect((await activity(app(undefined, "GET", `/api/v1/activity?award_id=${OTHER}`))).status).toBe(404);
    mocks.awards.mockResolvedValue([]);
    expect(await (await activity(app())).json()).toEqual({ items: [] });
    expect(mocks.calls).toHaveLength(0);
  });

  it("gives money direction from the caller's wallet", async () => {
    mocks.awards.mockResolvedValue([award("RECIPIENT")]);
    on("union all", [row, { ...row, id: "f", action: "FUND" }, { ...row, id: "x", status: "CONFIRMED_FAILED" }, { ...row, id: "n", kind: "review", action: "DISPUTE", tx_hash: null, ledger: null }]);
    const { items } = await (await activity(app())).json();
    expect(items.map((i: { direction: string }) => i.direction)).toEqual(["in", "none", "none", "none"]);
    expect(items[0]).toEqual({ id: "op", kind: "chain", action: "PAY", status: "CONFIRMED_SUCCESS", award_id: ID, award_title: "Cleanup", at: new Date(0).toISOString(), tx_hash: "h", ledger: "7", amount_base_units: "200000000", direction: "in" });
    expect(items[3].amount_base_units).toBeNull();
  });

  it("adds the receipt fields to operation status", async () => {
    on("select id, actor_id, award_id", [{ id: ID, actor_id: "me", award_id: "a" }]);
    on("select id, status, error_code", [{ id: ID, status: "CONFIRMED_SUCCESS", action: "PAY", award_id: "a", confirmed_ledger: "9", signed_hash: "h", created_at: "t" }]);
    on("select * from chain_operation", [{ status: "CONFIRMED_SUCCESS" }]);
    expect(await (await status(app(), ctx())).json()).toMatchObject({ action: "PAY", award_id: "a", tx_hash: "h", ledger: "9", created_at: "t" });
  });
});

describe("support cases", () => {
  const item = { id: ID, kind: "SUPPORT", status: "OPEN" };

  it("opens a case only on the caller's own award", async () => {
    const body = { award_id: ID, kind: "SUPPORT", note: "Help" };
    expect((await caseOpen(app(body))).status).toBe(404);
    expect(ran("insert into support_case")).toHaveLength(0);
    mocks.awards.mockResolvedValue([{ id: ID }]);
    on("insert into support_case", [{ id: ID }]);
    on("from support_case c", [item]);
    const response = await caseOpen(app(body));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(item);
  });

  it("shows members their own cases and staff all of them", async () => {
    await caseList(app());
    expect(ran("from support_case c")[0].values[0]).toBe("me");
    expect((await caseDetail(app(), ctx())).status).toBe(404);
    mocks.appUser.mockResolvedValue(staff);
    mocks.calls.length = 0;
    await caseList(app());
    expect(ran("from support_case c")[0].values[0]).toBeNull();
    expect(ran("evidence")).toHaveLength(0);
  });

  it("records an outcome once", async () => {
    mocks.appUser.mockResolvedValue(staff);
    expect((await caseOutcome(app({ status: "RESOLVED" }), ctx())).status).toBe(400);
    expect((await caseOutcome(app({ status: "RESOLVED", outcome: "Closed" }), ctx())).status).toBe(404);
    on("from support_case c", [item]);
    expect(await code(await caseOutcome(app({ status: "RESOLVED", outcome: "Closed" }), ctx()))).toBe("CASE_RESOLVED");
    on("update support_case", [{ id: ID }]);
    expect((await caseOutcome(app({ status: "IN_REVIEW", note: "Looking" }), ctx())).status).toBe(200);
  });

  it("opens a dispute case from a dispute review note", async () => {
    mocks.appUser.mockResolvedValue({ ...user, id: "r" });
    on("select a.version, a.status", [{ version: "3", sponsor_user_id: "s", sponsor_active: true, verifier_user_id: "v", verifier_active: true, recipient_user_id: "r", recipient_active: true }]);
    on("select id from evidence_version", [{ id: OTHER }]);
    on("insert into review_action", [{ id: "n", action: "DISPUTE", status: "PENDING" }]);
    const response = await review(app({ evidence_id: OTHER, action: "DISPUTE", rationale: "Wrong", expected_version: "3" }), ctx());
    expect(response.status).toBe(201);
    expect(ran("insert into support_case")[0].values).toEqual([ID, "Wrong", "r"]);
  });
});

describe("staff", () => {
  const appointment = { id: ID, program_id: "p", role: "VERIFIER", redeemed_by: "them", public_wallet: "GV", proved_at: new Date(), member_id: null };
  beforeEach(() => mocks.appUser.mockResolvedValue(staff));

  it("lists pending appointments and open cases", async () => {
    on("from program_invite i", [{ id: ID }]);
    expect(await (await queue(app())).json()).toEqual({ appointments: [{ id: ID }], cases: [] });
    expect(ran("from support_case c")[0].values).toContain(true);
  });

  it("confirms a proven verifier, but not their own or an unproven invite", async () => {
    expect((await confirm(app({}), ctx())).status).toBe(404);
    for (const bad of [{ ...appointment, proved_at: null }, { ...appointment, role: "RECIPIENT" }, { ...appointment, member_id: "m" }]) {
      on("from program_invite where id", [bad]);
      expect(await code(await confirm(app({}), ctx()))).toBe("NOT_AWAITING_STAFF");
    }
    on("from program_invite where id", [{ ...appointment, redeemed_by: "me" }]);
    expect((await confirm(app({}), ctx())).status).toBe(403);
    expect(ran("insert into program_member")).toHaveLength(0);
    on("from program_invite where id", [appointment]);
    on("select 1 from app_user", [{}]);
    on("insert into program_member", [{ id: "m" }]);
    expect(await (await confirm(app({}), ctx())).json()).toEqual({ status: "active" });
    on("insert into program_member", Object.assign(new Error("duplicate"), { code: "23505" }));
    expect(await code(await confirm(app({}), ctx()))).toBe("WALLET_IN_USE");
  });

  it("enables a first sponsor", async () => {
    expect((await sponsors(app({ username: "nobody" }))).status).toBe(404);
    on("from app_user", [{ id: "u", username: "ana" }]);
    expect(await (await sponsors(app({ username: "Ana" }))).json()).toEqual({ username: "ana", can_create_program: true });
    expect(ran("insert into sponsor_grant")[0].values).toEqual(["u", "me"]);
  });

  it("issues a reset code once, stores its hash and retires older ones", async () => {
    expect((await resetCodes(app({ username: "nobody" }))).status).toBe(404);
    on("from app_user", [{ id: "u" }]);
    const body = await (await resetCodes(app({ username: "ana" }))).json();
    expect(body).toMatchObject({ code: expect.any(String), expires_at: expect.any(String) });
    expect(ran("update password_reset_code set used_at = now()")).toHaveLength(1);
    const stored = ran("insert into password_reset_code")[0].values;
    expect(stored).toContain(hashCode(body.code));
    expect(stored).not.toContain(body.code);
  });
});
