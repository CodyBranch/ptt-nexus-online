'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin-auth';
import { saveEventType, type EventTypeInput } from '@/lib/desk-library';

/** Returns the problems; none means it was saved. */
export async function saveEventTypeAction(input: EventTypeInput, isNew: boolean): Promise<string[]> {
  await requireAdmin();
  const problems = await saveEventType(input, isNew);
  if (problems.length === 0) {
    revalidatePath('/event-types');
    revalidatePath('/split-sets');
  }
  return problems;
}
