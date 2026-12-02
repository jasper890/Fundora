import { z } from "zod";
import { sql, withTransaction } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import { loadProjectVerifierOptions } from "@/lib/awards/projectCreation";
import { badOrigin, consumeWalletChallenge, requestAppUser, unauthenticated } from "@/lib/mobile";

const AWARD_LIMIT = 10;

const Body = z.strictObject({
  title: z.string().trim().min(1).max(160),
  requirements_text: z.string().trim().min(1).max(4000),
  // Omitted for a program whose verifier will be invited afterwards.
  verifier_member_id: z.uuid().optional(),
  sponsor_wallet: z.string().length(56).optional(),
  signature: z.string().min(1).max(200).optional(),
  claim_deadline: z.iso.datetime(),
  review_deadline: z.iso.datetime(),
  payout_deadline: z.iso.datetime(),
}).refine((body) => (body.sponsor_wallet === undefined) === (body.signature === undefined) &&
  !(body.verifier_member_id && body.sponsor_wallet));

/** Programs the caller belongs to (mobile app). Only the sponsor sees the whole roster and others' wallets. */
export async function GET(request: Request) {
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  const db = sql();
  const programs = (await db`
    select p.id, p.title, p.requirements_text, pm.role as my_role,
      p.claim_deadline, p.review_deadline, p.payout_deadline,
      (select count(*)::int from award a where a.program_id = p.id and a.discarded_at is null) as award_count
    from program_member pm
    join program p on p.id = pm.program_id
    where pm.user_id = ${user.id} and pm.active = true
    order by p.created_at desc
  `) as unknown as {
    id: string; title: string; requirements_text: string; my_role: string;
    claim_deadline: Date; review_deadline: Date; payout_deadline: Date; award_count: number;
  }[];
  const members = programs.length
    ? (await db`
        select pm.id, pm.program_id, pm.user_id, u.username, pm.role, pm.public_wallet, pm.active
        from program_member pm
        join app_user u on u.id = pm.user_id
        where pm.program_id in ${db(programs.map((p) => p.id))}
        order by u.username
      `) as unknown as {
        id: string; program_id: string; user_id: string; username: string;
        role: string; public_wallet: string; active: boolean;
      }[]
    : [];

  return jsonOk({
    programs: programs.map((program) => {
      const sponsor = program.my_role === "SPONSOR";
      return {
        id: program.id,
        title: program.title,
        requirements_text: program.requirements_text,
        my_role: program.my_role,
        claim_deadline: new Date(program.claim_deadline).toISOString(),
        review_deadline: new Date(program.review_deadline).toISOString(),
        payout_deadline: new Date(program.payout_deadline).toISOString(),
        award_count: program.award_count,
        award_limit: AWARD_LIMIT,
        // Participants never see each other.
        members: members
          .filter((m) => m.program_id === program.id && (sponsor || m.role !== "RECIPIENT" || m.user_id === user.id))
          .map((m) => ({
            id: m.id,
            user_id: m.user_id,
            username: m.username,
            role: m.role,
            public_wallet: sponsor || m.user_id === user.id ? m.public_wallet : null,
            active: m.active,
          })),
      };
    }),
  });
}

export async function POST(request: Request) {
  if (!requireSameOrigin(request)) return badOrigin();
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_BODY", 400, "Enter a title, completion requirements, verifier, and all three deadlines.");
  const input = parsed.data;
  const claim = Date.parse(input.claim_deadline);
  const review = Date.parse(input.review_deadline);
  const payout = Date.parse(input.payout_deadline);
  if (!(Date.now() < claim && claim < review && review < payout)) {
    return jsonError("INVALID_DEADLINES", 400, "Choose future deadlines in order: submission, review, then payout.");
  }

  try {
    const result = await withTransaction(async (tx) => {
      let sponsorWallet: string;
      let verifier: { user_id: string; wallet: string } | null = null;
      if (input.verifier_member_id) {
        const options = await loadProjectVerifierOptions(user.id, tx);
        const option = options.find((candidate) => candidate.id === input.verifier_member_id);
        if (!option) return "FORBIDDEN" as const;
        sponsorWallet = option.sponsor_wallet;
        verifier = { user_id: option.verifier_user_id, wallet: option.verifier_wallet };
      } else {
        const [existing] = await tx`select pm.public_wallet from program_member pm
          join program p on p.id = pm.program_id
          where pm.user_id = ${user.id} and pm.role = 'SPONSOR' and pm.active = true
          order by p.created_at desc limit 1`;
        const grant = await tx`select 1 from sponsor_grant where user_id = ${user.id}`;
        if (!existing && !grant.length) return "FORBIDDEN" as const;
        if (input.sponsor_wallet) {
          // Returned, not thrown: a failed signature must still burn the challenge.
          const proven = await consumeWalletChallenge(tx, {
            userId: user.id, inviteId: null, wallet: input.sponsor_wallet, signature: input.signature!,
          });
          if (!proven) return "INVALID_PROOF" as const;
          sponsorWallet = input.sponsor_wallet;
        } else if (existing) {
          sponsorWallet = String(existing.public_wallet);
        } else {
          return "WALLET_REQUIRED" as const;
        }
      }
      const [program] = await tx<{ id: string }[]>`
        insert into program (
          title, requirements_text, sponsor_user_id, verifier_user_id,
          claim_deadline, review_deadline, payout_deadline
        ) values (
          ${input.title}, ${input.requirements_text}, ${user.id}, ${verifier?.user_id ?? null},
          ${input.claim_deadline}, ${input.review_deadline}, ${input.payout_deadline}
        ) returning id
      `;
      await tx`insert into program_member (program_id, user_id, role, public_wallet)
        values (${program.id}, ${user.id}, 'SPONSOR', ${sponsorWallet})`;
      if (verifier) {
        await tx`insert into program_member (program_id, user_id, role, public_wallet)
          values (${program.id}, ${verifier.user_id}, 'VERIFIER', ${verifier.wallet})`;
      }
      return program;
    });
    if (result === "FORBIDDEN") {
      return jsonError("FORBIDDEN", 403, "Choose an active verifier from a project you sponsor.");
    }
    if (result === "INVALID_PROOF") {
      return jsonError("INVALID_PROOF", 400, "The wallet signature was not accepted. Request a new challenge and sign again.");
    }
    if (result === "WALLET_REQUIRED") {
      return jsonError("WALLET_REQUIRED", 400, "Prove your wallet before creating your first program.");
    }
    return jsonOk(result, 201);
  } catch {
    return jsonError("CREATE_FAILED", 500, "The project could not be saved. Try again.");
  }
}
