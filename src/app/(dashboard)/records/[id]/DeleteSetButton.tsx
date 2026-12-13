'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteRecordSet } from '../actions';

/** Takes a set off the list (it is switched off, not destroyed). */
export default function DeleteSetButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <button onClick={() => setAsk(true)} className="px-3 py-1.5 text-sm border border-gray-700 text-gray-400 hover:text-red-400 hover:border-red-500/40 rounded-lg transition-colors">Delete</button>
      {ask && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 max-w-sm w-full mx-4">
            <h3 className="text-lg font-semibold mb-2">Delete Record Set?</h3>
            <p className="text-sm text-gray-400 mb-6">{name} and its records are switched off and leave the list. Desks stop being offered it. It can be restored later.</p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setAsk(false)} className="px-4 py-2 text-sm bg-gray-700 hover:bg-gray-600 rounded-lg transition-colors">Cancel</button>
              <button disabled={pending} onClick={() => start(async () => { await deleteRecordSet(id); router.push('/records'); router.refresh(); })}
                className="px-4 py-2 text-sm bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors disabled:opacity-50">{pending ? 'Deleting...' : 'Delete'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
