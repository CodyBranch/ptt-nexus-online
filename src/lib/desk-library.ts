/**
 * The desk library: the stock event types and split sets every track desk
 * starts from. Nexus Online holds them; a desk pulls them and lists them
 * beside the events and split sets made on that desk, which never come here.
 *
 * The checks are pure so the dashboard forms and the tests share them.
 */
import { db } from '@/db/client';
import { eventDefinitions, splitSets, type SplitSetConfig } from '@/db/schema';
import {
  SPLIT_PROFILES, checkEventType, checkSplitConfig, recordTraits,
  type EventTypeInput, type SplitSetInput,
} from './desk-library-shared';

export * from './desk-library-shared';
import { eq, not, like, sql } from 'drizzle-orm';

export interface DeskLibrary {
  unchanged: boolean;
  /** Echo this as `since` next time. */
  syncTimestamp: string;
  events: Array<EventTypeInput & { updatedAt: string | null }>;
  splitSets: Array<{
    id: string; eventId: string; profile: string; name: string; description: string;
    venueType: string; isTracking: boolean; config: SplitSetConfig; version: number; isActive: boolean; updatedAt: string | null;
  }>;
}

/**
 * The whole library, withdrawn rows included (a desk drops those). It is
 * small, so a desk that is behind gets all of it; `since` only lets a desk
 * that is up to date be told so without the body.
 */
export async function deskLibrary(since?: string | null): Promise<DeskLibrary> {
  const [stamp] = await db.select({
    ev: sql<string | null>`(SELECT max(updated_at) FROM event_definitions)`,
    ss: sql<string | null>`(SELECT max(updated_at) FROM split_sets)`,
  }).from(sql`(SELECT 1) AS one`);
  const latest = [stamp?.ev, stamp?.ss].filter(Boolean).map((s) => new Date(s as string).getTime());
  const syncTimestamp = new Date(latest.length ? Math.max(...latest) : 0).toISOString();
  if (since && !Number.isNaN(Date.parse(since)) && Date.parse(since) >= Date.parse(syncTimestamp)) {
    return { unchanged: true, syncTimestamp, events: [], splitSets: [] };
  }
  const ev = await db.select().from(eventDefinitions)
    .where(not(like(eventDefinitions.id, 'XC-%')))
    .orderBy(eventDefinitions.sortOrder, eventDefinitions.id);
  const ss = await db.select().from(splitSets).orderBy(splitSets.eventId, splitSets.profile, splitSets.name);
  return {
    unchanged: false,
    syncTimestamp,
    events: ev.map((e) => ({
      id: e.id, name: e.name, shortName: e.shortName, eventType: e.eventType, category: e.category, indRel: e.indRel,
      distance: e.distance, units: e.units, venueFilter: e.venueFilter, sortOrder: e.sortOrder,
      hytekEvent: e.hytekEvent ?? '', hytekStroke: e.hytekStroke ?? '', isActive: e.isActive,
      updatedAt: e.updatedAt ? e.updatedAt.toISOString() : null,
    })),
    splitSets: ss.map((s) => ({
      id: s.id, eventId: s.eventId, profile: s.profile, name: s.name, description: s.description,
      venueType: s.venueType, isTracking: s.isTracking, config: s.config, version: s.version, isActive: s.isActive,
      updatedAt: s.updatedAt ? s.updatedAt.toISOString() : null,
    })),
  };
}

/** Add or change an event type. Returns the problems, or none when it was saved. */
export async function saveEventType(input: EventTypeInput, isNew: boolean): Promise<string[]> {
  const e = { ...input, id: input.id.trim(), name: input.name.trim(), shortName: input.shortName.trim() };
  const problems = checkEventType(e);
  if (problems.length) return problems;
  const [existing] = await db.select({ id: eventDefinitions.id }).from(eventDefinitions).where(eq(eventDefinitions.id, e.id));
  if (isNew && existing) return [`There is already an event with the code ${e.id}`];
  if (!isNew && !existing) return [`There is no event with the code ${e.id}`];
  const traits = recordTraits(e);
  const desk = {
    name: e.name, shortName: e.shortName, eventType: e.eventType, category: e.category, indRel: e.indRel,
    distance: e.distance, units: e.units, venueFilter: e.venueFilter, sortOrder: Math.round(e.sortOrder),
    hytekEvent: e.hytekEvent.trim(), hytekStroke: e.hytekStroke.trim(), isActive: e.isActive, updatedAt: new Date(),
  };
  if (isNew) {
    await db.insert(eventDefinitions).values({ id: e.id, eventCode: e.id, genderNeutralName: e.name, ...traits, ...desk });
  } else {
    // What records already filed under the event read (wind, direction, mark
    // format, code) is left as it is: changing it would change old records.
    await db.update(eventDefinitions).set(desk).where(eq(eventDefinitions.id, e.id));
  }
  return [];
}

/** Add or change a stock split set. The version goes up only when the splits themselves change. */
export async function saveSplitSet(input: SplitSetInput): Promise<{ problems: string[]; id: string | null }> {
  const profile = SPLIT_PROFILES.find((p) => p.id === input.profile);
  const problems: string[] = [];
  if (!profile) problems.push('Choose the kind of track');
  if (!input.name.trim()) problems.push('Give the split set a name');
  const [event] = await db.select({ id: eventDefinitions.id }).from(eventDefinitions).where(eq(eventDefinitions.id, input.eventId));
  if (!event) problems.push(`There is no event with the code ${input.eventId}`);
  problems.push(...checkSplitConfig(input.config));
  if (problems.length || !profile) return { problems, id: null };
  const now = new Date();
  if (input.id) {
    const [old] = await db.select().from(splitSets).where(eq(splitSets.id, input.id));
    if (!old) return { problems: ['That split set is no longer there'], id: null };
    const changed = JSON.stringify(old.config) !== JSON.stringify(input.config);
    await db.update(splitSets).set({
      eventId: input.eventId, profile: profile.id, name: input.name.trim(), description: input.description.trim(),
      venueType: profile.venue, isTracking: profile.tracking, config: input.config, isActive: input.isActive,
      version: changed ? old.version + 1 : old.version, updatedAt: now,
    }).where(eq(splitSets.id, input.id));
    return { problems: [], id: input.id };
  }
  const id = crypto.randomUUID();
  await db.insert(splitSets).values({
    id, eventId: input.eventId, profile: profile.id, name: input.name.trim(), description: input.description.trim(),
    venueType: profile.venue, isTracking: profile.tracking, config: input.config, isActive: input.isActive, updatedAt: now,
  });
  return { problems: [], id };
}

/** Counts for the list pages. */
export async function splitSetCounts(): Promise<Map<string, number>> {
  const rows = await db.select({ eventId: splitSets.eventId, n: sql<number>`count(*)::int` }).from(splitSets)
    .where(eq(splitSets.isActive, true)).groupBy(splitSets.eventId);
  return new Map(rows.map((r) => [r.eventId, r.n]));
}
