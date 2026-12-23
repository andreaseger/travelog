import { randomBytes } from "node:crypto";
import { schema } from "@travelog/domain/db";
import { and, asc, eq } from "drizzle-orm";
import { type Ctx, DomainError, notFound, type Q } from "./core.ts";
import { getTrip } from "./trips.ts";

// Who can see a Trip: the Owner, Co-editors (members or pending invites), the Share link and the
// ICS feed. Only the Owner, signed in as themselves (not through an agent's token), manages them.

/** Throws unless the principal is the Trip's Owner acting in person. */
export function requireOwner(ctx: Ctx, role: string) {
  if (role !== "owner") throw new DomainError("forbidden", "Only the Owner can do this");
  if (ctx.principal.kind !== "user") throw new DomainError("forbidden", "Agents can't change who has access");
}

/** An unguessable token for a secret URL. */
const newToken = () => randomBytes(24).toString("base64url");

export function listMembers(ctx: Ctx, tripId: string) {
  const members = ctx.db
    .select({
      userId: schema.tripMember.userId,
      role: schema.tripMember.role,
      name: schema.user.name,
      email: schema.user.email,
    })
    .from(schema.tripMember)
    .leftJoin(schema.user, eq(schema.user.id, schema.tripMember.userId))
    .where(eq(schema.tripMember.tripId, tripId))
    .orderBy(asc(schema.tripMember.createdAt))
    .all();
  const invites = ctx.db
    .select({
      id: schema.tripInvite.id,
      email: schema.tripInvite.email,
      createdAt: schema.tripInvite.createdAt,
    })
    .from(schema.tripInvite)
    .where(eq(schema.tripInvite.tripId, tripId))
    .orderBy(asc(schema.tripInvite.createdAt))
    .all();
  return { members, invites };
}

/**
 * Invites a Co-editor by email. Someone who already has an account becomes a Co-editor right away;
 * anyone else gets a pending invite that turns into membership when they first sign in.
 */
export function inviteCoeditor(ctx: Ctx, tripId: string, rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  return ctx.db.transaction((tx) => {
    getTrip(tx, tripId);
    const existing = tx.select().from(schema.user).where(eq(schema.user.email, email)).get();
    if (existing) {
      tx.insert(schema.tripMember)
        .values({ tripId, userId: existing.id, role: "coeditor" })
        .onConflictDoNothing()
        .run();
      return { status: "member" as const, email, userId: existing.id };
    }
    tx.insert(schema.tripInvite)
      .values({ tripId, email, invitedBy: ctx.principal.userId })
      .onConflictDoNothing()
      .run();
    return { status: "invited" as const, email };
  });
}

/**
 * Removes a Co-editor. The Owner can't be removed. The ICS feed gets a new secret URL, so a copy
 * the Co-editor kept stops working.
 */
export function removeMember(ctx: Ctx, tripId: string, userId: string) {
  ctx.db.transaction((tx) => {
    const member = tx
      .select()
      .from(schema.tripMember)
      .where(and(eq(schema.tripMember.tripId, tripId), eq(schema.tripMember.userId, userId)))
      .get();
    if (!member) throw notFound("Co-editor");
    if (member.role === "owner") throw new DomainError("invalid", "The Owner can't be removed");
    tx.delete(schema.tripMember)
      .where(and(eq(schema.tripMember.tripId, tripId), eq(schema.tripMember.userId, userId)))
      .run();
    tx.update(schema.trip).set({ icsToken: newToken() }).where(eq(schema.trip.id, tripId)).run();
  });
}

export function withdrawInvite(ctx: Ctx, tripId: string, inviteId: string) {
  const gone = ctx.db
    .delete(schema.tripInvite)
    .where(and(eq(schema.tripInvite.tripId, tripId), eq(schema.tripInvite.id, inviteId)))
    .returning()
    .get();
  if (!gone) throw notFound("Invite");
}

/** Turns every pending invite for this email into a Co-editor membership. Called on sign-in. */
export function acceptInvites(q: Q, userId: string, rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  const invites = q.select().from(schema.tripInvite).where(eq(schema.tripInvite.email, email)).all();
  for (const invite of invites) {
    q.insert(schema.tripMember)
      .values({ tripId: invite.tripId, userId, role: "coeditor" })
      .onConflictDoNothing()
      .run();
    q.delete(schema.tripInvite).where(eq(schema.tripInvite.id, invite.id)).run();
  }
  return invites.length;
}

/**
 * Does this email have Co-editor access: a pending invite, or Co-editor of some Trip? Owning a Trip
 * doesn't count, so an Owner taken off ALLOWED_EMAILS is locked out.
 */
export function hasCoeditorAccess(q: Q, rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  const invite = q
    .select({ id: schema.tripInvite.id })
    .from(schema.tripInvite)
    .where(eq(schema.tripInvite.email, email))
    .get();
  if (invite) return true;
  const coeditor = q
    .select({ id: schema.user.id })
    .from(schema.user)
    .innerJoin(schema.tripMember, eq(schema.tripMember.userId, schema.user.id))
    .where(and(eq(schema.user.email, email), eq(schema.tripMember.role, "coeditor")))
    .get();
  return coeditor !== undefined;
}

/** Links for the Owner: the Share link (when active) and the ICS feed. */
export function sharingLinks(
  baseUrl: string,
  trip: { shareToken: string | null; icsToken: string; icsVisits: boolean },
) {
  const origin = new URL(baseUrl).origin;
  return {
    shareToken: trip.shareToken,
    shareUrl: trip.shareToken ? `${origin}/share/${trip.shareToken}` : null,
    icsUrl: `${origin}/ics/${trip.icsToken}.ics`,
    icsVisits: trip.icsVisits,
  };
}

/** Creates the Share link, or keeps the active one. */
export function enableShareLink(ctx: Ctx, tripId: string) {
  const trip = getTrip(ctx.db, tripId);
  if (trip.shareToken) return trip;
  return ctx.db
    .update(schema.trip)
    .set({ shareToken: newToken() })
    .where(eq(schema.trip.id, tripId))
    .returning()
    .get()!;
}

/** Revokes the Share link: the old URL stops working at once. */
export function revokeShareLink(ctx: Ctx, tripId: string) {
  getTrip(ctx.db, tripId);
  return ctx.db
    .update(schema.trip)
    .set({ shareToken: null })
    .where(eq(schema.trip.id, tripId))
    .returning()
    .get()!;
}

/** Whether the ICS feed has the planned Visits too. */
export function setIcsVisits(ctx: Ctx, tripId: string, icsVisits: boolean) {
  getTrip(ctx.db, tripId);
  return ctx.db.update(schema.trip).set({ icsVisits }).where(eq(schema.trip.id, tripId)).returning().get()!;
}

/** Gives the ICS feed a new secret URL; calendars subscribed to the old one stop updating. */
export function rotateIcsToken(ctx: Ctx, tripId: string) {
  getTrip(ctx.db, tripId);
  return ctx.db
    .update(schema.trip)
    .set({ icsToken: newToken() })
    .where(eq(schema.trip.id, tripId))
    .returning()
    .get()!;
}
