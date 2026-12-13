'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin-auth';
import { saveSplitSet, type SplitSetInput } from '@/lib/desk-library';

/** Returns the problems (none = saved) and the set's id. */
export async function saveSplitSetAction(input: SplitSetInput): Promise<{ problems: string[]; id: string | null }> {
  await requireAdmin();
  const out = await saveSplitSet(input);
  if (out.problems.length === 0) {
    revalidatePath('/split-sets');
    revalidatePath('/event-types');
    if (out.id) revalidatePath(`/split-sets/${out.id}`);
  }
  return out;
}
