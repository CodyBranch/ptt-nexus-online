'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';

// ── Types ─────────────────────────────────────────────────────────────────────

interface Athlete {
  id: string;
  firstName: string;
  lastName: string;
  bib?: string;
  gender?: string;
}

interface RelayEvent {
  id: string;
  name: string;
  gender: string;
  distance?: number;
  legs?: number;
  scheduledTime?: string;
  deadlineMinutes?: number;
  /** Coaches can no longer change it: the event has started (src/lib/relay-lock.ts). */
  locked?: boolean;
}

interface LegEntry {
  leg: number;
  athleteId: string;
  firstName: string;
  lastName: string;
}

interface EventLetterState {
  legs: LegEntry[];
  finalizedAt: string | null;
  /** Confirmed at check-in by the clerk: locked, and these legs are the desk's. */
  confirmedAt?: string | null;
  /** The coach has saved it (false: the meet's pre-filled lineup). */
  coachSaved?: boolean;
  /** The coach scratched this team here (null: running). */
  scratchedAt?: string | null;
}

// existingEntries[eventId][teamLetter] = { legs, finalizedAt }
type ExistingEntries = Record<string, Record<string, EventLetterState>>;

interface SessionData {
  meetName: string;
  meetDate?: string;
  teamName: string;
  events: RelayEvent[];
  /** Which (eventId, teamLetter) combos this team has. null = legacy (show all events as A-team). */
  /** `scratched`: the meet itself has scratched the team (only the meet can put it back). */
  enteredTeams: Array<{ eventId: string; teamLetter: string; scratched?: boolean }> | null;
  roster: Athlete[];
  existingEntries: ExistingEntries;
}

// Leg slot (1-indexed): positions 1–4 are runners, 5–8 are alternates
interface Slot {
  position: number;
  athleteId: string | null;
}

// Entry status tracked in parent (updated optimistically on save)
interface EntryStatus {
  saved: boolean;
  finalizedAt: string | null;
  confirmedAt?: string | null;
  scratchedAt?: string | null;
}

// One display card: an event + a specific team letter
interface EventLetterKey {
  event: RelayEvent;
  teamLetter: string;
  /** Scratched by the meet. */
  meetScratched: boolean;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function stateToSlots(legs: LegEntry[]): Slot[] {
  const slots: Slot[] = Array.from({ length: 8 }, (_, i) => ({ position: i + 1, athleteId: null }));
  for (const l of legs) {
    if (l.leg >= 1 && l.leg <= 8) slots[l.leg - 1].athleteId = l.athleteId;
  }
  return slots;
}

function slotsToPayload(slots: Slot[], rosterMap: Map<string, Athlete>): LegEntry[] {
  return slots
    .filter(s => s.athleteId !== null)
    .map(s => {
      const a = rosterMap.get(s.athleteId!)!;
      return { leg: s.position, athleteId: s.athleteId!, firstName: a.firstName, lastName: a.lastName };
    });
}

/** Lineups lock when the event starts; the scheduled time is when that is expected. */
function deadlineISO(event: RelayEvent): string | null {
  return event.scheduledTime ?? null;
}

function fmtCountdown(ms: number): string {
  // Past the scheduled time but not started (running late): still open.
  if (ms <= 0) return 'Open until the event starts';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m until scheduled start`;
  if (m > 0) return `${m}m ${sec}s until scheduled start`;
  return `${sec}s until scheduled start`;
}

/**
 * Normalize any common gender string to 'M', 'F', or null (mixed/unknown).
 * Handles HY-TEK codes ('M'/'F'), long-form ('Men', 'Women', 'Male', 'Female'),
 * and possessive forms ("Men's", "Women's", "Boys'", "Girls'").
 */
function normalizeGender(raw: string | null | undefined): 'M' | 'F' | null {
  const g = (raw ?? '').toUpperCase().trim();
  if (g === 'M' || g === 'MALE' || g === 'MEN' || g === "MEN'S" || g === 'BOY' || g === 'BOYS' || g === "BOYS'") return 'M';
  if (g === 'F' || g === 'FEMALE' || g === 'W' || g === 'WOMEN' || g === "WOMEN'S" || g === 'GIRL' || g === 'GIRLS' || g === "GIRLS'") return 'F';
  return null; // mixed / both / unknown
}

/** Filter roster to only athletes whose gender matches the event. */
function filterRosterForEvent(roster: Athlete[], event: RelayEvent): Athlete[] {
  // Prefer the explicit gender field; fall back to parsing the event name
  // (e.g. "Men's 4x100m Relay" → 'M') so the filter still works when the
  // gender field wasn't stored or is null.
  let evGender = normalizeGender(event.gender);

  if (!evGender) {
    const name = (event.name ?? '').toUpperCase();
    const hasMen   = /\bMEN'?S?\b|\bBOYS'?\b|\bMALE\b/.test(name);
    const hasWomen = /\bWOMEN'?S?\b|\bGIRLS'?\b|\bFEMALE\b/.test(name);
    if (hasMen && !hasWomen) evGender = 'M';
    else if (hasWomen)       evGender = 'F';
  }

  if (!evGender) return roster; // mixed / both / unknown → show everyone

  return roster.filter(a => {
    const ag = normalizeGender(a.gender);
    if (!ag) return true; // no gender data on athlete → include (can't exclude)
    return ag === evGender;
  });
}

/** Stable string key for an (eventId, teamLetter) pair. */
function entryKey(eventId: string, teamLetter: string): string {
  return `${eventId}::${teamLetter}`;
}

// ── Countdown ─────────────────────────────────────────────────────────────────

function useCountdown(isoDeadline: string | null): number | null {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    if (!isoDeadline) return;
    const dead = new Date(isoDeadline).getTime();
    const tick = () => setMs(dead - Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [isoDeadline]);
  return ms;
}

// ── Inline Athlete Picker ─────────────────────────────────────────────────────

function AthletePicker({
  roster,
  assignedIds,
  currentId,
  onSelect,
  onClear,
  onClose,
}: {
  roster: Athlete[];
  assignedIds: Set<string>;
  currentId: string | null;
  onSelect: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const filtered = roster.filter(a => {
    if (!q.trim()) return true;
    const lower = q.toLowerCase();
    return (
      a.lastName.toLowerCase().includes(lower) ||
      a.firstName.toLowerCase().includes(lower) ||
      (a.bib && a.bib.includes(q))
    );
  });

  return (
    <div className="mt-1 mb-2 bg-gray-850 border border-gray-600 rounded-lg overflow-hidden shadow-xl">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-700">
        <svg className="w-4 h-4 text-gray-500 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"/>
        </svg>
        <input
          ref={inputRef}
          type="text"
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="Search by name or bib…"
          className="flex-1 bg-transparent text-sm text-gray-100 placeholder-gray-600 outline-none"
        />
        <button onClick={onClose} className="text-gray-600 hover:text-gray-300 ml-1">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/>
          </svg>
        </button>
      </div>

      <div className="max-h-52 overflow-y-auto">
        {currentId && (
          <button
            onClick={onClear}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm text-red-400 hover:bg-red-500/10 border-b border-gray-700/50"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/>
            </svg>
            Clear this leg
          </button>
        )}

        {filtered.length === 0 ? (
          <p className="px-4 py-3 text-sm text-gray-600 italic">No athletes match &ldquo;{q}&rdquo;</p>
        ) : (
          filtered.map(a => {
            const isCurrent = a.id === currentId;
            const isTaken = assignedIds.has(a.id) && !isCurrent;
            return (
              <button
                key={a.id}
                onClick={() => onSelect(a.id)}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors
                  ${isCurrent ? 'bg-blue-600/20 text-blue-200' : isTaken ? 'text-gray-500' : 'text-gray-200 hover:bg-gray-700'}
                `}
              >
                <span className="w-10 shrink-0 font-mono text-xs text-gray-500">
                  {a.bib ? `#${a.bib}` : '—'}
                </span>
                <span className="flex-1">{a.lastName}, {a.firstName}</span>
                {isCurrent && <span className="text-xs text-blue-400">current</span>}
                {isTaken && <span className="text-xs text-gray-600 italic">assigned</span>}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

// ── Leg Row ───────────────────────────────────────────────────────────────────

function LegRow({
  slot, athlete, isAlt, isPickerOpen, isBeingDragged, isDragTarget,
  isFloating, floatY, rowTranslate, finalized, rosterMap, assignedIds,
  roster, onOpenPicker, onClosePicker, onAssign, onClear, onPointerDown, rowRef,
}: {
  slot: Slot;
  athlete: Athlete | null;
  isAlt: boolean;
  isPickerOpen: boolean;
  isBeingDragged: boolean;
  isDragTarget: boolean;
  isFloating: boolean;
  floatY: number;
  rowTranslate: number;
  finalized: boolean;
  rosterMap: Map<string, Athlete>;
  assignedIds: Set<string>;
  roster: Athlete[];
  onOpenPicker: () => void;
  onClosePicker: () => void;
  onAssign: (id: string) => void;
  onClear: () => void;
  onPointerDown: (e: React.PointerEvent) => void;
  rowRef: (el: HTMLDivElement | null) => void;
}) {
  const label = isAlt ? `Alt ${slot.position - 4}` : `Leg ${slot.position}`;

  const rowContent = (
    <div
      className={`flex items-center gap-2 px-3 py-2.5 min-h-[42px] ${isFloating ? '' : 'transition-transform duration-150'}`}
      style={{ transform: isFloating ? undefined : rowTranslate !== 0 ? `translateY(${rowTranslate}px)` : undefined }}
    >
      {/* Drag handle */}
      <div className="w-5 shrink-0 flex items-center justify-center">
        {athlete && !finalized ? (
          <div
            onPointerDown={onPointerDown}
            className="touch-none select-none cursor-grab active:cursor-grabbing text-gray-600 hover:text-gray-400 p-0.5"
            title="Drag to reorder"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor">
              <circle cx="5.5" cy="3.5"  r="1.5"/><circle cx="10.5" cy="3.5"  r="1.5"/>
              <circle cx="5.5" cy="8"    r="1.5"/><circle cx="10.5" cy="8"    r="1.5"/>
              <circle cx="5.5" cy="12.5" r="1.5"/><circle cx="10.5" cy="12.5" r="1.5"/>
            </svg>
          </div>
        ) : <div className="w-4 h-4"/>}
      </div>

      {/* Leg label */}
      <div className={`w-10 shrink-0 text-xs font-bold ${isAlt ? 'text-amber-400' : 'text-blue-400'}`}>
        {label}
      </div>

      {/* Athlete name / add button */}
      <div className="flex-1 min-w-0">
        {athlete ? (
          <button
            onClick={!finalized && !isFloating ? onOpenPicker : undefined}
            className={`text-left w-full text-sm flex items-center gap-1.5 group ${
              isFloating ? 'text-blue-200 font-medium' : 'text-gray-200 hover:text-blue-300 transition-colors'
            }`}
            title={finalized ? undefined : 'Click to change'}
          >
            <span className="truncate">{athlete.lastName}, {athlete.firstName}</span>
            {!isFloating && !finalized && (
              <svg className="w-3 h-3 shrink-0 text-gray-600 group-hover:text-blue-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
              </svg>
            )}
          </button>
        ) : !finalized ? (
          <button
            onClick={!isFloating ? onOpenPicker : undefined}
            className="text-sm text-gray-600 hover:text-blue-400 transition-colors flex items-center gap-1.5"
            title="Assign athlete"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4"/>
            </svg>
            <span>Add athlete</span>
          </button>
        ) : (
          <span className="text-sm text-gray-700 italic">Empty</span>
        )}
      </div>

      {/* Bib */}
      <div className="w-12 shrink-0 text-right font-mono text-xs text-gray-600">
        {athlete?.bib ? `#${athlete.bib}` : ''}
      </div>
    </div>
  );

  if (isFloating) {
    return (
      <div
        className="fixed left-0 right-0 z-50 pointer-events-none px-4"
        style={{ top: floatY, maxWidth: 512, margin: '0 auto' }}
      >
        <div className="bg-gray-700 border border-blue-500/50 rounded-lg shadow-2xl shadow-black/60">
          {rowContent}
        </div>
      </div>
    );
  }

  return (
    <div ref={rowRef}>
      <div className={`rounded-lg border transition-colors
        ${isBeingDragged ? 'opacity-0' : ''}
        ${isDragTarget ? 'border-blue-500/50 bg-gray-700/60' : 'border-gray-700/50 bg-gray-800/60'}
        ${isPickerOpen ? 'border-blue-500/40' : ''}
      `}>
        {rowContent}
      </div>
      {isPickerOpen && (
        <AthletePicker
          roster={roster}
          assignedIds={assignedIds}
          currentId={slot.athleteId}
          onSelect={id => { onAssign(id); onClosePicker(); }}
          onClear={() => { onClear(); onClosePicker(); }}
          onClose={onClosePicker}
        />
      )}
    </div>
  );
}

// ── Event Card ────────────────────────────────────────────────────────────────

function EventCard({
  event, teamLetter, roster, rosterMap, initialState, confirmed, meetToken, teamToken, onSaved, onLocked,
}: {
  event: RelayEvent;
  teamLetter: string;
  roster: Athlete[];
  rosterMap: Map<string, Athlete>;
  initialState: EventLetterState;
  meetToken: string;
  teamToken: string;
  /** Set once the clerk has confirmed this team's legs at check-in (kept fresh by the page). */
  confirmed: { at: string; legs: LegEntry[] } | null;
  onSaved: (finalizedAt: string | null, legs: LegEntry[]) => void;
  /** The server refused a save as locked: the page reloads to show why. */
  onLocked: () => void;
}) {
  const [slots, setSlots] = useState<Slot[]>(() => stateToSlots(initialState.legs));
  const [finalized, setFinalized] = useState(!!initialState.finalizedAt);
  // The server said it is locked while this page was open.
  const [lockedHere, setLockedHere] = useState(false);
  const isConfirmed = !!confirmed;
  const locked = !!event.locked || lockedHere || isConfirmed;
  const readOnly = locked;
  // Confirmed at check-in: show the lineup the desk has.
  useEffect(() => {
    if (!confirmed) return;
    setSlots(stateToSlots(confirmed.legs));
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the confirmation itself changes
  }, [confirmed?.at]);
  const [pickerOpen, setPickerOpen] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Drag state
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [floatY, setFloatY] = useState(0);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rowHeightRef = useRef(42);
  const isDragging = dragIdx !== null;

  // Deadline countdown
  const countdownMs = useCountdown(deadlineISO(event));

  // Gender-filtered roster for the picker
  const filteredRoster = filterRosterForEvent(roster, event);

  // Set of currently assigned athlete IDs
  const assignedIds = new Set(slots.map(s => s.athleteId).filter((id): id is string => id !== null));

  // ── Pointer drag reorder ──
  const handlePointerDown = (e: React.PointerEvent, idx: number) => {
    if (!slots[idx].athleteId || readOnly) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const row = rowRefs.current[idx];
    if (row) {
      const rect = row.getBoundingClientRect();
      rowHeightRef.current = rect.height;
      setDragOffsetY(e.clientY - rect.top);
      setFloatY(rect.top);
    }
    setDragIdx(idx);
    setOverIdx(idx);
    setPickerOpen(null);
  };

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (dragIdx === null) return;
    setFloatY(e.clientY - dragOffsetY);
    let closest = dragIdx, closestDist = Infinity;
    rowRefs.current.forEach((ref, i) => {
      if (!ref) return;
      const rect = ref.getBoundingClientRect();
      const dist = Math.abs(e.clientY - (rect.top + rect.height / 2));
      if (dist < closestDist) { closestDist = dist; closest = i; }
    });
    setOverIdx(closest);
  }, [dragIdx, dragOffsetY]);

  const handlePointerUp = useCallback(() => {
    if (dragIdx !== null && overIdx !== null && dragIdx !== overIdx) {
      setSlots(prev => {
        const next = [...prev];
        // Swap the two athletes — no shifting of legs in between
        const fromId = next[dragIdx].athleteId;
        const toId   = next[overIdx].athleteId;
        next[dragIdx] = { ...next[dragIdx], athleteId: toId };
        next[overIdx] = { ...next[overIdx], athleteId: fromId };
        return next;
      });
      setDirty(true);
      setSaveStatus('idle');
    }
    setDragIdx(null);
    setOverIdx(null);
  }, [dragIdx, overIdx]);

  // Swap means nothing shifts — return 0 for all rows so only the drag ghost moves
  const getRowTranslate = (_idx: number): number => 0;

  // ── Assign / clear ──
  const handleAssign = (position: number, athleteId: string) => {
    setSlots(prev => prev.map(s => {
      if (s.athleteId === athleteId && s.position !== position) return { ...s, athleteId: null };
      if (s.position === position) return { ...s, athleteId };
      return s;
    }));
    setDirty(true);
    setSaveStatus('idle');
  };

  const handleClear = (position: number) => {
    setSlots(prev => prev.map(s => s.position === position ? { ...s, athleteId: null } : s));
    setDirty(true);
    setSaveStatus('idle');
  };

  // ── Submit ──
  const submit = useCallback(async (finalize: boolean) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const legs = slotsToPayload(slots, rosterMap);
      const res = await fetch(`/api/relay/${meetToken}/${teamToken}/entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: event.id,
          eventName: event.name,
          teamLetter,
          legs,
          finalized: finalize,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({})) as { error?: string; locked?: boolean };
        if (res.status === 423 || d.locked) { setLockedHere(true); onLocked(); }
        throw new Error(d.error ?? `Error ${res.status}`);
      }
      setDirty(false);
      setSaveStatus('saved');
      if (finalize) setFinalized(true);
      onSaved(finalize || finalized ? new Date().toISOString() : null, legs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setSaveStatus('error');
    } finally {
      setSaving(false);
    }
  }, [slots, rosterMap, meetToken, teamToken, event, teamLetter, onSaved, onLocked, finalized]);

  const runnerSlots = slots.slice(0, 4);
  const altSlots = slots.slice(4);
  const filledRunners = runnerSlots.filter(s => s.athleteId).length;

  return (
    <div
      className={`rounded-xl border overflow-hidden ${finalized ? 'border-emerald-700/40' : 'border-gray-700'}`}
      style={isDragging ? { userSelect: 'none' } : undefined}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Header */}
      <div className={`px-4 py-3 border-b ${finalized ? 'bg-emerald-900/10 border-emerald-700/30' : 'bg-gray-800 border-gray-700'}`}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-gray-500 mt-0.5">
              {filledRunners}/4 runners filled
              {dirty && <span className="ml-2 text-amber-400">● unsaved changes</span>}
              {!dirty && saveStatus === 'saved' && <span className="ml-2 text-emerald-400">✓ saved and sent to the meet</span>}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {finalized && (
              <span className="flex items-center gap-1 text-xs font-bold text-emerald-400 bg-emerald-900/30 border border-emerald-600/30 px-2 py-0.5 rounded-full">
                <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd"/>
                </svg>
                {isConfirmed ? 'CONFIRMED' : 'FINAL'}
              </span>
            )}
            {locked ? (
              <span className="text-[11px] text-red-400">🔒 {isConfirmed && !event.locked ? 'Checked in' : 'Event started'}</span>
            ) : deadlineISO(event) && countdownMs !== null && (
              <span className={`text-[11px] ${countdownMs > 0 && countdownMs < 10 * 60_000 ? 'text-amber-400' : 'text-gray-500'}`}>
                ⏱ {fmtCountdown(countdownMs)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Slot lists */}
      <div className="px-3 py-3 space-y-4 bg-gray-900">
        {/* Runners */}
        <div>
          <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider px-1 mb-1.5">Runners</p>
          <div className="space-y-1">
            {runnerSlots.map((slot, i) => (
              <LegRow
                key={slot.position}
                slot={slot}
                athlete={slot.athleteId ? (rosterMap.get(slot.athleteId) ?? null) : null}
                isAlt={false}
                isPickerOpen={pickerOpen === slot.position}
                isBeingDragged={dragIdx === i}
                isDragTarget={overIdx === i && dragIdx !== null && dragIdx !== i}
                isFloating={false}
                floatY={0}
                rowTranslate={getRowTranslate(i)}
                finalized={readOnly}
                rosterMap={rosterMap}
                assignedIds={assignedIds}
                roster={filteredRoster}
                onOpenPicker={() => setPickerOpen(slot.position)}
                onClosePicker={() => setPickerOpen(null)}
                onAssign={id => handleAssign(slot.position, id)}
                onClear={() => handleClear(slot.position)}
                onPointerDown={e => handlePointerDown(e, i)}
                rowRef={el => { rowRefs.current[i] = el; }}
              />
            ))}
          </div>
        </div>

        {/* Alternates */}
        <div>
          <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider px-1 mb-1.5">Alternates</p>
          <div className="space-y-1">
            {altSlots.map((slot, i) => {
              const globalIdx = i + 4;
              return (
                <LegRow
                  key={slot.position}
                  slot={slot}
                  athlete={slot.athleteId ? (rosterMap.get(slot.athleteId) ?? null) : null}
                  isAlt={true}
                  isPickerOpen={pickerOpen === slot.position}
                  isBeingDragged={dragIdx === globalIdx}
                  isDragTarget={overIdx === globalIdx && dragIdx !== null && dragIdx !== globalIdx}
                  isFloating={false}
                  floatY={0}
                  rowTranslate={getRowTranslate(globalIdx)}
                  finalized={readOnly}
                  rosterMap={rosterMap}
                  assignedIds={assignedIds}
                  roster={filteredRoster}
                  onOpenPicker={() => setPickerOpen(slot.position)}
                  onClosePicker={() => setPickerOpen(null)}
                  onAssign={id => handleAssign(slot.position, id)}
                  onClear={() => handleClear(slot.position)}
                  onPointerDown={e => handlePointerDown(e, globalIdx)}
                  rowRef={el => { rowRefs.current[globalIdx] = el; }}
                />
              );
            })}
          </div>
        </div>

        {/* Error */}
        {saveStatus === 'error' && errorMsg && (
          <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{errorMsg}</p>
        )}

        {/* Actions */}
        {locked ? (
          <div className="flex items-center gap-2 py-2 px-3 bg-red-900/20 border border-red-600/20 rounded-lg">
            <span className="text-sm">🔒</span>
            <p className="text-xs text-red-300">
              {isConfirmed && !event.locked
                ? 'This lineup was confirmed at check-in, so it is locked.'
                : 'This event has started, so lineups are locked.'}
              {' '}Contact the meet director to make a change.
            </p>
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            <div className="flex gap-2">
              <button
                onClick={() => submit(false)}
                disabled={saving || filledRunners === 0 || (!dirty && saveStatus === 'saved')}
                className="flex-1 py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-colors"
              >
                {saving ? 'Saving…' : 'Save lineup'}
              </button>
              {!finalized && (
                <button
                  onClick={() => submit(true)}
                  disabled={saving || filledRunners === 0}
                  title="Tell the meet director this lineup is done. You can still change it."
                  className="flex-1 py-2.5 rounded-lg text-sm font-semibold border border-emerald-600/60 bg-emerald-900/20 hover:bg-emerald-800/30 disabled:opacity-40 disabled:cursor-not-allowed text-emerald-300 transition-colors"
                >
                  Save &amp; mark final ✓
                </button>
              )}
            </div>
            <p className="text-[11px] text-gray-500 px-1">
              Saved lineups go to the meet right away. You can change them until the event starts or your team checks in.
            </p>
          </div>
        )}
      </div>

      {/* Floating drag ghost */}
      {isDragging && dragIdx !== null && (
        <LegRow
          slot={slots[dragIdx]}
          athlete={slots[dragIdx].athleteId ? (rosterMap.get(slots[dragIdx].athleteId!) ?? null) : null}
          isAlt={slots[dragIdx].position > 4}
          isPickerOpen={false}
          isBeingDragged={false}
          isDragTarget={false}
          isFloating={true}
          floatY={floatY}
          rowTranslate={0}
          finalized={false}
          rosterMap={rosterMap}
          assignedIds={assignedIds}
          roster={filteredRoster}
          onOpenPicker={() => {}}
          onClosePicker={() => {}}
          onAssign={() => {}}
          onClear={() => {}}
          onPointerDown={() => {}}
          rowRef={() => {}}
        />
      )}
    </div>
  );
}

// ── Event+Letter Summary Card (list view) ─────────────────────────────────────

function EventSummaryCard({
  event,
  teamLetter,
  showLetter,
  status,
  scratched,
  now,
  onClick,
}: {
  event: RelayEvent;
  teamLetter: string;
  /** Show the A/B/C-Team badge — true when event appears more than once in the list. */
  showLetter: boolean;
  status: EntryStatus | undefined;
  /** Scratched: by the coach here, or by the meet. */
  scratched: boolean;
  now: number;
  onClick: () => void;
}) {
  const iso = deadlineISO(event);
  const msLeft = iso ? new Date(iso).getTime() - now : null;
  const locked = !!event.locked;


  const isConfirmed = !!status?.confirmedAt;
  const isFinalized = !!status?.finalizedAt || isConfirmed;
  const isSaved = !!status?.saved && !isFinalized;

  const statusLabel = scratched ? 'Scratched' : isConfirmed ? 'Checked in' : status?.finalizedAt ? 'Marked final' : isSaved ? 'Saved' : 'Not started';
  const statusCls = scratched
    ? 'text-red-300 bg-red-900/20 border-red-700/30'
    : isFinalized
    ? 'text-emerald-400 bg-emerald-900/20 border-emerald-700/30'
    : isSaved
    ? 'text-blue-400 bg-blue-900/20 border-blue-700/30'
    : 'text-gray-500 bg-gray-800/40 border-gray-700/30';

  return (
    <button
      onClick={onClick}
      className="w-full text-left bg-gray-900 border border-gray-700 rounded-xl px-4 py-3.5 hover:border-gray-500 hover:bg-gray-800/60 active:bg-gray-800 transition-colors"
    >
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-semibold text-gray-100 truncate">{event.name}</span>
            {/* Show team letter badge when this event has multiple relay teams */}
            {showLetter && (
              <span className="text-[10px] font-bold text-indigo-400 bg-indigo-900/30 border border-indigo-700/30 px-1.5 py-0.5 rounded shrink-0">
                {teamLetter}-Team
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${statusCls}`}>
              {isFinalized && !scratched && (
                <svg className="w-2.5 h-2.5 inline mr-1" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd"/>
                </svg>
              )}
              {statusLabel}
            </span>
            {msLeft !== null && !locked && !scratched && (
              <span className={`text-[11px] ${msLeft > 0 && msLeft < 10 * 60_000 ? 'text-amber-400' : 'text-gray-600'}`}>
                ⏱ {fmtCountdown(msLeft)}
              </span>
            )}
            {(locked || isConfirmed) && (
              <span className="text-[11px] text-red-400">🔒 {locked ? 'Event started' : 'Locked'}</span>
            )}
          </div>
        </div>
        <svg className="w-5 h-5 text-gray-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/>
        </svg>
      </div>
    </button>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function CoachRelayPage() {
  const params = useParams();
  const meetToken = params.meetToken as string;
  const teamToken = params.teamToken as string;

  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selected card: null = list view, { eventId, teamLetter } = editor view
  const [selectedCard, setSelectedCard] = useState<{ eventId: string; teamLetter: string } | null>(null);

  // Status keyed by entryKey(eventId, teamLetter)
  const [entryStatuses, setEntryStatuses] = useState<Record<string, EntryStatus>>({});

  // Single clock tick for list-view countdown timers
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Fetch session data
  useEffect(() => {
    fetch(`/api/relay/${meetToken}/${teamToken}`)
      .then(r => r.ok ? r.json() : r.json().then((d: { error?: string }) => Promise.reject(new Error(d.error ?? 'Failed to load'))))
      .then((data: SessionData) => {
        setSession(data);
        // Initialise statuses from existing entries
        const statuses: Record<string, EntryStatus> = {};
        for (const [eventId, byLetter] of Object.entries(data.existingEntries)) {
          for (const [letter, entry] of Object.entries(byLetter)) {
            // The meet's pre-filled lineup is not a save by the coach.
            statuses[entryKey(eventId, letter)] = { saved: entry.coachSaved !== false, finalizedAt: entry.finalizedAt, confirmedAt: entry.confirmedAt ?? null, scratchedAt: entry.scratchedAt ?? null };
          }
        }
        setEntryStatuses(statuses);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [meetToken, teamToken]);

  // Pick up locks (event started, or confirmed at check-in) without touching
  // what the coach is editing: every 30 s, and at once when a save is refused.
  const refreshLocks = useCallback(() => {
    fetch(`/api/relay/${meetToken}/${teamToken}`)
      .then(r => r.ok ? r.json() as Promise<SessionData> : null)
      .then(data => {
        if (!data) return;
        setSession(prev => {
          if (!prev) return prev;
          const existingEntries = { ...prev.existingEntries };
          for (const [eventId, byLetter] of Object.entries(data.existingEntries)) {
            for (const [letter, entry] of Object.entries(byLetter)) {
              const was = prev.existingEntries[eventId]?.[letter];
              if ((entry.confirmedAt ?? null) !== (was?.confirmedAt ?? null)) {
                existingEntries[eventId] = { ...(existingEntries[eventId] ?? {}), [letter]: entry };
              }
            }
          }
          // The meet's own scratches come with the entered teams.
          return { ...prev, events: data.events, enteredTeams: data.enteredTeams, existingEntries };
        });
        setEntryStatuses(prev => {
          const next = { ...prev };
          for (const [eventId, byLetter] of Object.entries(data.existingEntries)) {
            for (const [letter, entry] of Object.entries(byLetter)) {
              const key = entryKey(eventId, letter);
              next[key] = { ...(next[key] ?? { saved: entry.coachSaved !== false, finalizedAt: entry.finalizedAt }), confirmedAt: entry.confirmedAt ?? null, scratchedAt: entry.scratchedAt ?? null };
            }
          }
          return next;
        });
      })
      .catch(() => { /* try again next time */ });
  }, [meetToken, teamToken]);
  useEffect(() => {
    const id = setInterval(refreshLocks, 30_000);
    return () => clearInterval(id);
  }, [refreshLocks]);

  // Called by EventCard after each save/finalize
  const handleSaved = useCallback((eventId: string, teamLetter: string, finalizedAt: string | null, legs: LegEntry[]) => {
    const key = entryKey(eventId, teamLetter);
    setEntryStatuses(prev => ({ ...prev, [key]: { saved: true, finalizedAt, confirmedAt: prev[key]?.confirmedAt ?? null, scratchedAt: prev[key]?.scratchedAt ?? null } }));
    // Keep session.existingEntries fresh
    setSession(prev => !prev ? null : ({
      ...prev,
      existingEntries: {
        ...prev.existingEntries,
        [eventId]: {
          ...(prev.existingEntries[eventId] ?? {}),
          [teamLetter]: { legs, finalizedAt, coachSaved: true },
        },
      },
    }));
    if (finalizedAt) {
      setTimeout(() => setSelectedCard(null), 400);
    }
  }, []);

  // Scratch a relay team, or take the scratch back. The meet pulls it.
  const [scratchBusy, setScratchBusy] = useState(false);
  const [scratchError, setScratchError] = useState<string | null>(null);
  const [scratchAsk, setScratchAsk] = useState(false);
  const setScratched = useCallback(async (eventId: string, eventName: string, teamLetter: string, scratched: boolean) => {
    setScratchBusy(true);
    setScratchError(null);
    try {
      const res = await fetch(`/api/relay/${meetToken}/${teamToken}/entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId, eventName, teamLetter, scratched }),
      });
      const d = await res.json().catch(() => ({})) as { error?: string; locked?: boolean; scratchedAt?: string | null };
      if (!res.ok) {
        if (res.status === 423 || d.locked) refreshLocks();
        throw new Error(d.error ?? `Error ${res.status}`);
      }
      const key = entryKey(eventId, teamLetter);
      const at = scratched ? (d.scratchedAt ?? new Date().toISOString()) : null;
      setEntryStatuses(prev => ({ ...prev, [key]: { ...(prev[key] ?? { saved: false, finalizedAt: null }), scratchedAt: at } }));
      setScratchAsk(false);
    } catch (err) {
      setScratchError(err instanceof Error ? err.message : String(err));
    } finally {
      setScratchBusy(false);
    }
  }, [meetToken, teamToken, refreshLocks]);
  useEffect(() => { setScratchAsk(false); setScratchError(null); }, [selectedCard]);

  // ── Loading / error states ──

  if (loading) return (
    <div className="flex items-center justify-center min-h-screen bg-gray-950">
      <div className="text-center">
        <svg className="animate-spin w-7 h-7 text-gray-600 mx-auto mb-3" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
        </svg>
        <p className="text-sm text-gray-500">Loading relay entry…</p>
      </div>
    </div>
  );

  if (error || !session) return (
    <div className="flex items-center justify-center min-h-screen bg-gray-950 p-6">
      <div className="text-center max-w-sm">
        <p className="text-3xl mb-3">⛔</p>
        <p className="text-gray-200 font-semibold mb-1">Unable to load</p>
        <p className="text-sm text-gray-500">{error ?? 'Unknown error'}</p>
      </div>
    </div>
  );

  const rosterMap = new Map(session.roster.map(a => [a.id, a]));

  // Build the flat list of (event, teamLetter) cards to display
  const cards: EventLetterKey[] = (() => {
    const eventMap = new Map(session.events.map(e => [e.id, e]));
    if (session.enteredTeams) {
      // Multi-team shape: one card per (eventId, teamLetter) in enteredTeams order
      return session.enteredTeams
        .map(({ eventId, teamLetter, scratched }) => {
          const event = eventMap.get(eventId);
          if (!event) return null;
          return { event, teamLetter, meetScratched: !!scratched };
        })
        .filter((c): c is EventLetterKey => c !== null);
    } else {
      // Legacy: one card per event, all as A-team
      return session.events.map(event => ({ event, teamLetter: 'A', meetScratched: false }));
    }
  })();

  const selectedCard_ = selectedCard
    ? cards.find(c => c.event.id === selectedCard.eventId && c.teamLetter === selectedCard.teamLetter)
    : null;

  const selectedStatus_ = selectedCard_ ? entryStatuses[entryKey(selectedCard_.event.id, selectedCard_.teamLetter)] : undefined;
  // Started, or checked in by the clerk: a scratch (or its undo) is the meet's to make.
  const selectedLocked_ = !!selectedCard_ && (!!selectedCard_.event.locked || !!selectedStatus_?.confirmedAt);

  // Events that appear more than once need the A/B/C badge to disambiguate
  const multiTeamEventIds = new Set(
    cards
      .map(c => c.event.id)
      .filter((id, _i, arr) => arr.filter(x => x === id).length > 1)
  );

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100">

      {/* ── Sticky header ── */}
      <div className="bg-gray-900 border-b border-gray-800 px-4 py-4 sticky top-0 z-10">
        <div className="max-w-lg mx-auto">
          {selectedCard_ ? (
            /* Event detail header */
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSelectedCard(null)}
                className="flex items-center justify-center w-8 h-8 rounded-lg bg-gray-800 hover:bg-gray-700 transition-colors text-gray-400 hover:text-gray-100 shrink-0"
                aria-label="Back to event list"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
                </svg>
              </button>
              <div className="min-w-0">
                <p className="text-xs text-gray-500 truncate">{session.teamName}</p>
                <h1 className="text-lg font-bold text-white truncate">
                  {selectedCard_.event.name}
                  {multiTeamEventIds.has(selectedCard_.event.id) && (
                    <span className="ml-2 text-sm font-normal text-indigo-400">{selectedCard_.teamLetter}-Team</span>
                  )}
                </h1>
              </div>
            </div>
          ) : (
            /* Event list header */
            <>
              <p className="text-xs text-gray-500">
                {session.meetName}{session.meetDate ? ` · ${session.meetDate}` : ''}
              </p>
              <h1 className="text-xl font-bold text-white">{session.teamName}</h1>
              <p className="text-xs text-gray-500 mt-0.5">
                {cards.length} relay entr{cards.length !== 1 ? 'ies' : 'y'} · tap to enter your lineup
              </p>
            </>
          )}
        </div>
      </div>

      {/* ── Content ── */}
      <div className="max-w-lg mx-auto px-4 py-5">
        {selectedCard_ && (selectedCard_.meetScratched || selectedStatus_?.scratchedAt) ? (
          /* Scratched: no lineup to edit */
          <div className="rounded-xl border border-red-700/40 overflow-hidden">
            <div className="px-4 py-3 bg-red-900/20 border-b border-red-700/30">
              <p className="text-sm font-semibold text-red-300">Scratched</p>
            </div>
            <div className="px-4 py-4 bg-gray-900 space-y-3">
              {selectedCard_.meetScratched ? (
                <p className="text-sm text-gray-300">The meet has scratched this relay team. Contact the meet director to put it back.</p>
              ) : (
                <>
                  <p className="text-sm text-gray-300">You scratched this relay team. The meet has been told it is not running.</p>
                  {selectedLocked_ ? (
                    <p className="text-xs text-red-300">🔒 {selectedCard_.event.locked ? 'This event has started' : 'This team was checked in'}, so the scratch can no longer be undone here. Contact the meet director.</p>
                  ) : (
                    <button
                      onClick={() => setScratched(selectedCard_.event.id, selectedCard_.event.name, selectedCard_.teamLetter, false)}
                      disabled={scratchBusy}
                      className="w-full py-2.5 rounded-lg text-sm font-semibold bg-gray-700 hover:bg-gray-600 disabled:opacity-40 text-gray-100 transition-colors"
                    >
                      {scratchBusy ? 'Saving…' : 'Undo scratch'}
                    </button>
                  )}
                </>
              )}
              {scratchError && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{scratchError}</p>
              )}
            </div>
          </div>
        ) : selectedCard_ ? (
          /* Event editor */
          <>
          <EventCard
            key={entryKey(selectedCard_.event.id, selectedCard_.teamLetter)}
            event={selectedCard_.event}
            teamLetter={selectedCard_.teamLetter}
            roster={session.roster}
            rosterMap={rosterMap}
            initialState={
              session.existingEntries[selectedCard_.event.id]?.[selectedCard_.teamLetter]
              ?? { legs: [], finalizedAt: null }
            }
            meetToken={meetToken}
            teamToken={teamToken}
            confirmed={(() => {
              const e = session.existingEntries[selectedCard_.event.id]?.[selectedCard_.teamLetter];
              return e?.confirmedAt ? { at: e.confirmedAt, legs: e.legs } : null;
            })()}
            onSaved={(finalizedAt, legs) =>
              handleSaved(selectedCard_.event.id, selectedCard_.teamLetter, finalizedAt, legs)
            }
            onLocked={refreshLocks}
          />
          {/* Scratch the whole team */}
          {!selectedLocked_ && (
            <div className="mt-4 rounded-xl border border-gray-800 px-4 py-3">
              {scratchAsk ? (
                <div className="space-y-2">
                  <p className="text-sm text-gray-300">
                    Scratch {session.teamName}{multiTeamEventIds.has(selectedCard_.event.id) ? ` ${selectedCard_.teamLetter}` : ''} from the {selectedCard_.event.name}? The meet is told the team is not running.
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setScratched(selectedCard_.event.id, selectedCard_.event.name, selectedCard_.teamLetter, true)}
                      disabled={scratchBusy}
                      className="flex-1 py-2.5 rounded-lg text-sm font-semibold bg-red-700 hover:bg-red-600 disabled:opacity-40 text-white transition-colors"
                    >
                      {scratchBusy ? 'Scratching…' : 'Scratch team'}
                    </button>
                    <button
                      onClick={() => { setScratchAsk(false); setScratchError(null); }}
                      disabled={scratchBusy}
                      className="flex-1 py-2.5 rounded-lg text-sm font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 transition-colors"
                    >
                      Keep running
                    </button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setScratchAsk(true)} className="text-sm text-red-300 hover:text-red-200">
                  Not running this relay? Scratch this team
                </button>
              )}
              {scratchError && (
                <p className="mt-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{scratchError}</p>
              )}
            </div>
          )}
          </>
        ) : (
          /* Event list */
          <div className="space-y-3">
            {cards.length === 0 ? (
              <p className="text-center text-sm text-gray-500 py-16">No relay entries found.</p>
            ) : (
              cards.map(({ event, teamLetter, meetScratched }) => (
                <EventSummaryCard
                  scratched={meetScratched || !!entryStatuses[entryKey(event.id, teamLetter)]?.scratchedAt}
                  key={entryKey(event.id, teamLetter)}
                  event={event}
                  teamLetter={teamLetter}
                  showLetter={multiTeamEventIds.has(event.id)}
                  status={entryStatuses[entryKey(event.id, teamLetter)]}
                  now={now}
                  onClick={() => setSelectedCard({ eventId: event.id, teamLetter })}
                />
              ))
            )}
          </div>
        )}
      </div>

      <div className="max-w-lg mx-auto px-4 pb-10 text-center">
        <p className="text-xs text-gray-800">Powered by PrimeTime Nexus</p>
      </div>
    </div>
  );
}
