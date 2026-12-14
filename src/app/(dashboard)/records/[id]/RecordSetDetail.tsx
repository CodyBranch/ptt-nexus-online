'use client';

import ImportRecords from './ImportRecords';
import { Fragment, useState, useTransition, useMemo, useRef, useEffect } from 'react';
import { compareEvents, eventGroup, genderRank } from '@/lib/records/event-order';
import { createRecord, updateRecord, deleteRecord, revertRecordChange, type HistoryEntry } from '../actions';
import { RECORD_LEVELS } from '@/types';

// ═══════════════════════════════════════════════════════════
// Mark-to-sortable conversion utilities
// ═══════════════════════════════════════════════════════════

/**
 * Parse a track & field mark string into a numeric sortable value.
 *
 * Supports these formats:
 *   Time:     "9.58", "45.94", "1:45.67", "2:01:45.3", "14:23.45"
 *   Distance: "8.95m", "8.95", "23' 4.5\"", "23-04.50"
 *   Height:   "2.37m", "2.37", "6' 2.75\"", "6-02.75"
 *   Points:   "8847", "8,847"
 *
 * For time events: returns total seconds (lower is better)
 * For field events: returns meters (higher is better)
 * For combined events: returns points (higher is better)
 */
function parseMarkToSortable(mark: string, markFormat: string | null): number | null {
  const cleaned = mark.trim();
  if (!cleaned) return null;

  switch (markFormat) {
    case 'points':
      return parsePoints(cleaned);
    case 'distance':
    case 'height':
      return parseDistance(cleaned);
    case 'time':
    default:
      return parseTime(cleaned);
  }
}

function parsePoints(mark: string): number | null {
  // Remove commas: "8,847" → "8847"
  const num = parseFloat(mark.replace(/,/g, ''));
  return isNaN(num) ? null : num;
}

function parseDistance(mark: string): number | null {
  // Try metric: "8.95m" or "8.95"
  const metricMatch = mark.match(/^(\d+(?:\.\d+)?)\s*m?$/i);
  if (metricMatch) {
    const val = parseFloat(metricMatch[1]);
    return isNaN(val) ? null : val;
  }

  // Try feet-inches: "23' 4.5\"" or "23-04.50" or "6' 2.75\""
  const feetInchMatch = mark.match(/^(\d+)['\-]\s*(\d+(?:\.\d+)?)"?\s*$/);
  if (feetInchMatch) {
    const feet = parseInt(feetInchMatch[1], 10);
    const inches = parseFloat(feetInchMatch[2]);
    // Convert to meters: 1 foot = 0.3048m, 1 inch = 0.0254m
    return feet * 0.3048 + inches * 0.0254;
  }

  // Try bare number
  const num = parseFloat(mark);
  return isNaN(num) ? null : num;
}

function parseTime(mark: string): number | null {
  // Remove trailing units if any
  const cleaned = mark.replace(/\s*s(ec(onds?)?)?\.?\s*$/i, '');

  // Format: H:MM:SS.ss or H:MM:SS
  const hmsMatch = cleaned.match(/^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (hmsMatch) {
    const hours = parseInt(hmsMatch[1], 10);
    const minutes = parseInt(hmsMatch[2], 10);
    const seconds = parseFloat(hmsMatch[3]);
    return hours * 3600 + minutes * 60 + seconds;
  }

  // Format: M:SS.ss or MM:SS.ss
  const msMatch = cleaned.match(/^(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (msMatch) {
    const minutes = parseInt(msMatch[1], 10);
    const seconds = parseFloat(msMatch[2]);
    return minutes * 60 + seconds;
  }

  // Format: SS.ss (bare seconds)
  const secMatch = cleaned.match(/^(\d+(?:\.\d+)?)$/);
  if (secMatch) {
    const val = parseFloat(secMatch[1]);
    return isNaN(val) ? null : val;
  }

  return null;
}

// ═══════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════

interface RecordView {
  id: string;
  eventCode: string;
  gender: string;
  mark: string;
  markSortable: number;
  athleteName: string | null;
  teamName: string | null;
  meetName: string | null;
  recordDate: string | null;
  wind: number | null;
  verified: boolean | null;
  source: string | null;
  courseId: string | null;
  level: string | null;
  divisionKey: string | null;
  eventSpec?: string | null;
  autoTimed?: boolean | null;
  altitudeAdjusted?: boolean | null;
  holderNo: number;
  carriedFromCourseId: string | null;
}

interface CourseOption {
  id: string;
  name: string;
  distanceMeters: number;
  isActive: boolean;
}

interface EventDef {
  id: string;
  name: string;
  shortName: string;
  eventType: string;
  category: string;
  venueFilter: string;
  sortOrder: number;
  distance?: number | null;
  isWindAffected: boolean | null;
  lowerIsBetter: boolean | null;
  markFormat: string | null;
}

interface Props {
  recordSetId: string;
  initialRecords: RecordView[];
  eventDefinitions: EventDef[];
  /** The venue's courses, when the set belongs to a venue or its series. */
  courses: CourseOption[];
  history: HistoryEntry[];
  /** 'M' or 'F' when the set is for one only. */
  setGender?: string | null;
  /** List the events that have no record (not for cross country sets, whose events are courses). */
  showGaps?: boolean;
}

function levelLabel(level: string | null): string {
  return RECORD_LEVELS.find((l) => l.value === level)?.label ?? 'Any level';
}

const KIND_LABEL: Record<string, string> = {
  created: 'Added',
  broken: 'Broken',
  edited: 'Edited',
  deleted: 'Deleted',
  reverted: 'Reverted',
  carried_over: 'Carried over',
};

/** What an edit changed, in words: "team, splits". */
function changedFields(h: HistoryEntry): string {
  if (!h.before || !h.after) return '';
  const b = h.before, a = h.after;
  const names: Array<[string, boolean]> = [
    ['mark', b.mark !== a.mark],
    ['athlete', b.athleteName !== a.athleteName],
    ['team', b.teamName !== a.teamName],
    ['meet', b.meetName !== a.meetName],
    ['date', b.recordDate !== a.recordDate],
    ['wind', b.wind !== a.wind],
    ['course', b.courseId !== a.courseId],
    ['level', b.level !== a.level],
    ['race', b.divisionKey !== a.divisionKey],
    ['notes', b.notes !== a.notes],
    ['splits', JSON.stringify(b.splits) !== JSON.stringify(a.splits)],
  ];
  return names.filter(([, changed]) => changed).map(([n]) => n).join(', ');
}

function whenLabel(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// ═══════════════════════════════════════════════════════════
// Component
// ═══════════════════════════════════════════════════════════

export default function RecordSetDetail({ recordSetId, initialRecords, eventDefinitions, courses, history, setGender: onlyGender, showGaps }: Props) {
  const [isPending, startTransition] = useTransition();
  const [revertId, setRevertId] = useState<string | null>(null);
  const [revertError, setRevertError] = useState('');
  const [courseId, setCourseId] = useState('');
  const [level, setLevel] = useState('');
  const [divisionKey, setDivisionKey] = useState('');
  const [eventSpec, setEventSpec] = useState('');
  const [handTimed, setHandTimed] = useState(false);
  const courseName = useMemo(() => new Map(courses.map((c) => [c.id, c.name])), [courses]);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  /** The record the form is changing; null when it is adding one. */
  const [editId, setEditId] = useState<string | null>(null);
  const [genderFilter, setGenderFilter] = useState<string>(onlyGender === 'M' || onlyGender === 'F' ? onlyGender : '');

  const [showImport, setShowImport] = useState(false);
  // Add record form state
  const [eventCode, setEventCode] = useState('');
  const [gender, setGender] = useState('M');
  const [mark, setMark] = useState('');
  const [markSortable, setMarkSortable] = useState('');
  const [athleteName, setAthleteName] = useState('');
  const [teamName, setTeamName] = useState('');
  const [meetName, setMeetName] = useState('');
  const [recordDate, setRecordDate] = useState('');
  const [wind, setWind] = useState('');
  const [addError, setAddError] = useState('');

  // Event search dropdown state
  const [eventSearch, setEventSearch] = useState('');
  const [showEventDropdown, setShowEventDropdown] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const eventDropdownRef = useRef<HTMLDivElement>(null);
  const eventInputRef = useRef<HTMLInputElement>(null);

  // Look up the selected event definition
  const selectedEventDef = useMemo(
    () => eventDefinitions.find((e) => e.id === eventCode) ?? null,
    [eventCode, eventDefinitions]
  );

  // Is wind field relevant for the selected event?
  const showWind = selectedEventDef?.isWindAffected ?? false;

  // Filter event definitions by search term
  const filteredEvents = useMemo(() => {
    const q = eventSearch.toLowerCase().trim();
    if (!q) return eventDefinitions;
    return eventDefinitions.filter(
      (e) =>
        e.id.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        e.shortName.toLowerCase().includes(q)
    );
  }, [eventSearch, eventDefinitions]);

  // Build a display name map for event codes (used in the records table)
  const eventNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of eventDefinitions) {
      map.set(e.id, e.name);
    }
    return map;
  }, [eventDefinitions]);

  // Auto-compute markSortable when mark changes
  useEffect(() => {
    if (!mark.trim()) {
      setMarkSortable('');
      return;
    }
    const format = selectedEventDef?.markFormat ?? 'time';
    const computed = parseMarkToSortable(mark, format);
    if (computed !== null) {
      // Round to 3 decimal places for clean display
      setMarkSortable(String(Math.round(computed * 1000) / 1000));
    }
  }, [mark, selectedEventDef]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (eventDropdownRef.current && !eventDropdownRef.current.contains(e.target as Node)) {
        setShowEventDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Reset highlighted index when filtered list changes
  useEffect(() => {
    setHighlightedIndex(0);
  }, [filteredEvents.length]);

  // The way a meet's events are numbered on the desk: women then men, and inside each
  // races short to long, hurdles, relays, jumps, throws, combined (lib/records/event-order).
  const eventById = useMemo(() => new Map(eventDefinitions.map((e) => [e.id, e])), [eventDefinitions]);
  const filtered = useMemo(() => (genderFilter ? initialRecords.filter((r) => r.gender === genderFilter) : initialRecords)
    .map((r, i) => ({ r, i }))
    .sort((a, b) => genderRank(a.r.gender) - genderRank(b.r.gender)
      || compareEvents(eventById.get(a.r.eventCode), eventById.get(b.r.eventCode))
      || a.r.eventCode.localeCompare(b.r.eventCode)
      || (a.r.holderNo ?? 1) - (b.r.holderNo ?? 1)
      || a.i - b.i)
    .map((x) => x.r), [initialRecords, genderFilter, eventById]);

  /** The stock events with no record in this set, for one sex: what is still to be filled in. */
  const gapsFor = (g: string): EventDef[] => {
    const have = new Set(initialRecords.filter((r) => r.gender === g).map((r) => r.eventCode));
    return eventDefinitions.filter((e) => !e.id.startsWith('XC-') && !have.has(e.id)).sort(compareEvents);
  };
  const gapGenders = (onlyGender === 'M' || onlyGender === 'F' ? [onlyGender] : ['F', 'M']).filter((g) => !genderFilter || g === genderFilter);
  const [showGapList, setShowGapList] = useState(false);

  function startRecordFor(eventDef: EventDef, g: string) {
    setGender(g);
    handleSelectEvent(eventDef);
    setShowAddForm(true);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSelectEvent(eventDef: EventDef) {
    setEventCode(eventDef.id);
    setEventSearch('');
    setShowEventDropdown(false);
    // Clear wind if the new event isn't wind-affected
    if (!eventDef.isWindAffected) {
      setWind('');
    }
  }

  function handleEventKeyDown(e: React.KeyboardEvent) {
    if (!showEventDropdown) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setShowEventDropdown(true);
        e.preventDefault();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightedIndex((i) => Math.min(i + 1, filteredEvents.length - 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex((i) => Math.max(i - 1, 0));
        break;
      case 'Enter':
        e.preventDefault();
        if (filteredEvents[highlightedIndex]) {
          handleSelectEvent(filteredEvents[highlightedIndex]);
        }
        break;
      case 'Escape':
        setShowEventDropdown(false);
        break;
    }
  }

  function clearForm() {
    setEditId(null);
    setEventCode('');
    setEventSearch('');
    setMark('');
    setMarkSortable('');
    setAthleteName('');
    setTeamName('');
    setMeetName('');
    setRecordDate('');
    setWind('');
    setCourseId('');
    setLevel('');
    setDivisionKey('');
    setEventSpec('');
    setHandTimed(false);
    setAddError('');
  }

  /** Opens the form on a record that is already there. Its event and gender stay as they are. */
  function startEdit(r: (typeof initialRecords)[number]) {
    setEditId(r.id);
    setEventCode(r.eventCode);
    setEventSearch('');
    setShowEventDropdown(false);
    setGender(r.gender);
    setMark(r.mark);
    setMarkSortable(r.markSortable != null ? String(r.markSortable) : '');
    setAthleteName(r.athleteName ?? '');
    setTeamName(r.teamName ?? '');
    setMeetName(r.meetName ?? '');
    setRecordDate(r.recordDate ?? '');
    setWind(r.wind != null ? Number(r.wind).toFixed(1) : '');
    setCourseId(r.courseId ?? '');
    setLevel(r.level ?? '');
    setDivisionKey(r.divisionKey ?? '');
    setEventSpec(r.eventSpec ?? '');
    setHandTimed(r.autoTimed === false);
    setAddError('');
    setShowImport(false);
    setShowAddForm(true);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      await deleteRecord(id);
      setDeleteId(null);
    });
  }

  async function handleAddRecord(e: React.FormEvent) {
    e.preventDefault();
    if (!eventCode.trim() || !mark.trim()) {
      setAddError('Event and mark are required');
      return;
    }

    // A record whose mark was not touched keeps the value it is ranked by.
    const original = editId ? initialRecords.find((r) => r.id === editId) : undefined;
    const sortableValue = original && original.mark === mark.trim() && original.markSortable != null
      ? Number(original.markSortable)
      : markSortable.trim()
      ? parseFloat(markSortable)
      : parseMarkToSortable(mark, selectedEventDef?.markFormat ?? 'time');

    if (sortableValue === null || isNaN(sortableValue)) {
      setAddError('Could not compute a sortable value from the mark. Enter it manually.');
      return;
    }

    if (recordDate.trim() && !/^\d{4}(-\d{2}-\d{2})?$/.test(recordDate.trim())) {
      setAddError('Write the date as 2024-02-10, or just the year (2004)');
      return;
    }

    setAddError('');

    startTransition(async () => {
      try {
        if (editId) {
          // Event and gender are what the record is; to move it, delete it and add it again.
          await updateRecord(editId, {
            mark: mark.trim(),
            markSortable: sortableValue,
            athleteName: athleteName.trim() || null,
            teamName: teamName.trim() || null,
            meetName: meetName.trim() || null,
            recordDate: recordDate.trim() || null,
            wind: wind ? parseFloat(wind) : null,
            courseId: courseId || null,
            level: level || null,
            divisionKey: divisionKey.trim() || null,
            eventSpec: eventSpec.trim() || null,
            autoTimed: !handTimed,
          });
          clearForm();
          setShowAddForm(false);
          return;
        }
        await createRecord({
          recordSetId,
          eventCode: eventCode.trim(),
          gender,
          mark: mark.trim(),
          markSortable: sortableValue,
          athleteName: athleteName.trim() || undefined,
          teamName: teamName.trim() || undefined,
          meetName: meetName.trim() || undefined,
          recordDate: recordDate.trim() || undefined,
          wind: wind ? parseFloat(wind) : undefined,
          courseId: courseId || null,
          level: level || null,
          divisionKey: divisionKey.trim() || null,
          eventSpec: eventSpec.trim() || null,
          autoTimed: !handTimed,
        });
        // Reset form
        setEventCode('');
        setEventSearch('');
        setMark('');
        setMarkSortable('');
        setAthleteName('');
        setTeamName('');
        setMeetName('');
        setRecordDate('');
        setWind('');
        setCourseId('');
        setLevel('');
        setDivisionKey('');
        setEventSpec('');
        setHandTimed(false);
        setShowAddForm(false);
      } catch (err) {
        setAddError(err instanceof Error ? err.message : editId ? 'Could not save the change' : 'Failed to add record');
      }
    });
  }

  const inputClass = 'w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500';

  // Category group labels for the dropdown
  function categoryLabel(cat: string): string {
    switch (cat) {
      case 'STRAIGHT': return 'Sprints';
      case 'RUN': return 'Distance / Middle';
      case 'RELAY': return 'Relays';
      case 'FIELD': return 'Field Events';
      case 'COMBINED': return 'Combined Events';
      case 'XC': return 'Cross Country';
      default: return cat;
    }
  }

  // Group filtered events by category for better UX
  const groupedEvents = useMemo(() => {
    const groups: { category: string; label: string; events: EventDef[] }[] = [];
    const categoryOrder = ['XC', 'STRAIGHT', 'RUN', 'RELAY', 'FIELD', 'COMBINED'];
    const catMap = new Map<string, EventDef[]>();

    for (const ev of filteredEvents) {
      const list = catMap.get(ev.category) ?? [];
      list.push(ev);
      catMap.set(ev.category, list);
    }

    for (const cat of categoryOrder) {
      const events = catMap.get(cat);
      if (events && events.length > 0) {
        groups.push({ category: cat, label: categoryLabel(cat), events });
      }
    }

    return groups;
  }, [filteredEvents]);

  // Flatten grouped events for keyboard navigation
  const flatGroupedEvents = useMemo(() => {
    return groupedEvents.flatMap((g) => g.events);
  }, [groupedEvents]);

  return (
    <div>
      {/* Toolbar */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-500">
            {filtered.length} record{filtered.length !== 1 ? 's' : ''}
          </span>
          {!(onlyGender === 'M' || onlyGender === 'F') && (
            <div className="inline-flex rounded-lg border border-gray-700 overflow-hidden" data-testid="gender-tabs">
              {[['', 'All'], ['F', 'Women'], ['M', 'Men']].map(([g, label]) => (
                <button key={g} type="button" onClick={() => setGenderFilter(g)}
                  className={`px-3 py-1 text-xs ${genderFilter === g ? 'bg-blue-600 text-white' : 'bg-gray-900 text-gray-400 hover:text-gray-200'}`}>
                  {label} <span className="opacity-70">{g ? initialRecords.filter((r) => r.gender === g).length : initialRecords.length}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowImport(!showImport)}
            className="px-3 py-1.5 text-sm bg-gray-700 hover:bg-gray-600 text-white rounded-lg transition-colors"
          >
            {showImport ? 'Close import' : 'Import from a file'}
          </button>
          <button
            onClick={() => { if (showAddForm) clearForm(); setShowAddForm(!showAddForm); }}
            className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors"
          >
            {showAddForm ? 'Cancel' : '+ Add Record'}
          </button>
        </div>
      </div>

      {showImport && <ImportRecords recordSetId={recordSetId} onClose={() => setShowImport(false)} />}

      {/* Add record form */}
      {showAddForm && (
        <form onSubmit={handleAddRecord} className="bg-gray-900 border border-gray-800 rounded-xl p-5 mb-4" data-testid="record-form">
          {editId && (
            <p className="text-sm text-gray-300 mb-3">
              Changing a record. <span className="text-gray-500">Its event and gender stay as they are; the change is kept in History and can be reverted.</span>
            </p>
          )}
          {addError && (
            <div className="px-3 py-2 mb-3 bg-red-500/10 border border-red-500/20 rounded text-sm text-red-400">
              {addError}
            </div>
          )}
          <div className="grid grid-cols-4 gap-3 mb-3">
            {/* Event selector */}
            <div className="relative" ref={eventDropdownRef}>
              <label className="block text-xs text-gray-400 mb-1">Event *</label>
              {eventCode ? (
                <div className="flex items-center gap-2">
                  <div className={`${inputClass} flex items-center justify-between`}>
                    <span className="font-medium text-gray-200">
                      {selectedEventDef?.shortName ?? eventCode}
                    </span>
                    {!editId && <button
                      type="button"
                      onClick={() => {
                        setEventCode('');
                        setEventSearch('');
                        setMark('');
                        setMarkSortable('');
                        setWind('');
                        setTimeout(() => eventInputRef.current?.focus(), 0);
                      }}
                      className="text-gray-500 hover:text-gray-300 ml-2"
                    >
                      &times;
                    </button>}
                  </div>
                </div>
              ) : (
                <input
                  ref={eventInputRef}
                  type="text"
                  value={eventSearch}
                  onChange={(e) => {
                    setEventSearch(e.target.value);
                    setShowEventDropdown(true);
                  }}
                  onFocus={() => setShowEventDropdown(true)}
                  onKeyDown={handleEventKeyDown}
                  placeholder="Search events..."
                  className={inputClass}
                  autoComplete="off"
                />
              )}
              {showEventDropdown && !eventCode && (
                <div className="absolute z-50 mt-1 w-72 max-h-64 overflow-y-auto bg-gray-800 border border-gray-600 rounded-lg shadow-xl">
                  {groupedEvents.length === 0 ? (
                    <div className="px-3 py-2 text-sm text-gray-500">No events found</div>
                  ) : (
                    groupedEvents.map((group) => (
                      <div key={group.category}>
                        <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500 bg-gray-850 border-b border-gray-700 sticky top-0 bg-gray-800">
                          {group.label}
                        </div>
                        {group.events.map((ev) => {
                          const flatIdx = flatGroupedEvents.indexOf(ev);
                          const isHighlighted = flatIdx === highlightedIndex;
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => handleSelectEvent(ev)}
                              onMouseEnter={() => setHighlightedIndex(flatIdx)}
                              className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between ${
                                isHighlighted ? 'bg-blue-600/30 text-white' : 'text-gray-300 hover:bg-gray-700'
                              }`}
                            >
                              <span>
                                <span className="font-mono font-medium">{ev.shortName}</span>
                                <span className="text-gray-500 ml-2">{ev.name !== ev.shortName ? ev.name : ''}</span>
                              </span>
                              <span className="text-[10px] text-gray-600">
                                {ev.venueFilter === 'indoor' ? 'IN' : ev.venueFilter === 'outdoor' ? 'OUT' : ''}
                                {ev.isWindAffected ? ' W' : ''}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ))
                  )}
                </div>
              )}
              {/* Show selected event info */}
              {selectedEventDef && (
                <div className="mt-1 text-[10px] text-gray-600">
                  {selectedEventDef.name}
                  {selectedEventDef.markFormat !== 'time' ? ` (${selectedEventDef.markFormat})` : ''}
                  {selectedEventDef.isWindAffected ? ' | Wind-affected' : ''}
                </div>
              )}
            </div>

            {/* Gender */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">Gender *</label>
              <select value={gender} onChange={(e) => setGender(e.target.value)} className={inputClass} disabled={!!editId}>
                <option value="M">Men</option>
                <option value="F">Women</option>
              </select>
            </div>

            {/* Mark */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">Mark *</label>
              <input
                type="text"
                value={mark}
                onChange={(e) => setMark(e.target.value)}
                placeholder={
                  selectedEventDef?.markFormat === 'distance' ? '8.95m'
                    : selectedEventDef?.markFormat === 'height' ? '2.37m'
                    : selectedEventDef?.markFormat === 'points' ? '8847'
                    : '9.58 or 1:45.67'
                }
                className={inputClass}
              />
            </div>

            {/* Sortable (auto-computed) */}
            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Sortable
                {markSortable && mark ? (
                  <span className="text-green-500 ml-1">(auto)</span>
                ) : (
                  <span className="text-gray-600 ml-1">(numeric)</span>
                )}
              </label>
              <input
                type="number"
                step="0.001"
                value={markSortable}
                onChange={(e) => setMarkSortable(e.target.value)}
                placeholder="auto-computed"
                className={`${inputClass} ${markSortable && mark ? 'border-green-800/50' : ''}`}
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3 mb-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1">Athlete</label>
              <input type="text" value={athleteName} onChange={(e) => setAthleteName(e.target.value)}
                placeholder="Usain Bolt" className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Team</label>
              <input type="text" value={teamName} onChange={(e) => setTeamName(e.target.value)}
                placeholder="Jamaica" className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Meet</label>
              <input type="text" value={meetName} onChange={(e) => setMeetName(e.target.value)}
                placeholder="2009 World Championships" className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Date</label>
              <input type="text" value={recordDate} onChange={(e) => setRecordDate(e.target.value)}
                placeholder="2024-02-10, or just 2004" className={inputClass} />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3 mb-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1">Level</label>
              <select value={level} onChange={(e) => setLevel(e.target.value)} className={inputClass}>
                <option value="">Any level</option>
                {RECORD_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </div>
            {courses.length > 0 ? (
              <div>
                <label className="block text-xs text-gray-400 mb-1">Course</label>
                <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className={inputClass}>
                  <option value="">No course</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}{c.isActive ? '' : ' (retired)'}</option>
                  ))}
                </select>
              </div>
            ) : <div />}
            <div>
              <label className="block text-xs text-gray-400 mb-1">Race (division)</label>
              <input type="text" value={divisionKey} onChange={(e) => setDivisionKey(e.target.value)}
                placeholder="Gold, Open… or blank" className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1" title="Part of the record: a 30in race never shares a 33in record">Hurdles / implement</label>
              <input type="text" value={eventSpec} onChange={(e) => setEventSpec(e.target.value)}
                placeholder="33in, 4kg… or blank" className={inputClass} />
              <label className="mt-1 flex items-center gap-1.5 text-xs text-gray-400">
                <input type="checkbox" checked={handTimed} onChange={(e) => setHandTimed(e.target.checked)} className="rounded border-gray-600" />
                Hand timed
              </label>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3">
            {showWind ? (
              <div>
                <label className="block text-xs text-gray-400 mb-1">Wind (m/s)</label>
                <input type="number" step="0.1" value={wind} onChange={(e) => setWind(e.target.value)}
                  placeholder="0.9" className={inputClass} />
              </div>
            ) : (
              <div />
            )}
            <div className={`${showWind ? 'col-span-3' : 'col-span-3 col-start-2'} flex items-end`}>
              <button
                type="submit"
                disabled={isPending}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg transition-colors disabled:opacity-50"
              >
                {editId ? (isPending ? 'Saving...' : 'Save changes') : (isPending ? 'Adding...' : 'Add Record')}
              </button>
            </div>
          </div>
        </form>
      )}

      {showGaps && initialRecords.length > 0 && gapGenders.some((g) => gapsFor(g).length > 0) && (
        <div className="mb-4 bg-gray-900 border border-gray-800 rounded-xl px-4 py-3" data-testid="record-gaps">
          <button type="button" onClick={() => setShowGapList(!showGapList)} className="flex items-center gap-2 text-sm text-gray-300 hover:text-white">
            <span className="text-amber-400">{gapGenders.map((g) => `${g === 'M' ? 'Men' : 'Women'}: ${gapsFor(g).length}`).join(' · ')}</span>
            <span className="text-gray-500">events with no record</span>
            <span className="text-xs text-blue-400">{showGapList ? 'Hide' : 'Show'}</span>
          </button>
          {showGapList && gapGenders.map((g) => gapsFor(g).length > 0 && (
            <div key={g} className="mt-3">
              <div className="text-[11px] uppercase tracking-wider text-gray-500 mb-1.5">{g === 'M' ? 'Men' : 'Women'}</div>
              <div className="flex flex-wrap gap-1.5">
                {gapsFor(g).map((e) => (
                  <button key={e.id} type="button" onClick={() => startRecordFor(e, g)} title="Add this record"
                    className="px-2 py-0.5 text-xs rounded-full border border-gray-700 text-gray-400 hover:border-blue-500 hover:text-blue-300">{e.shortName || e.name}</button>
                ))}
              </div>
            </div>
          ))}
          {showGapList && <p className="text-xs text-gray-600 mt-3">Not every set has every event. Press one to add its record.</p>}
        </div>
      )}

      {/* Records table */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="text-left text-xs text-gray-500 uppercase tracking-wider border-b border-gray-800">
              <th className="px-4 py-3">Event</th>
              <th className="px-4 py-3 w-10">Sex</th>
              <th className="px-4 py-3">Mark</th>
              <th className="px-4 py-3">Athlete</th>
              <th className="px-4 py-3">Team</th>
              <th className="px-4 py-3">Meet</th>
              <th className="px-4 py-3 w-24">Date</th>
              <th className="px-4 py-3 w-16">Wind</th>
              <th className="px-4 py-3 w-12"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-12 text-center text-gray-600">
                  No records yet. Click &quot;Add Record&quot; to get started.
                </td>
              </tr>
            ) : (
              filtered.map((record, idx) => {
                const prev = idx > 0 ? filtered[idx - 1] : null;
                const group = eventGroup(eventById.get(record.eventCode));
                const newGender = !prev || prev.gender !== record.gender;
                const newGroup = newGender || eventGroup(eventById.get(prev!.eventCode)) !== group;
                return (
                <Fragment key={record.id}>
                {newGroup && (
                  <tr className="bg-gray-800/40 border-b border-gray-800" data-testid="record-block">
                    <td colSpan={9} className="px-4 py-1.5 text-[11px] uppercase tracking-wider">
                      <span className="text-gray-300 font-semibold">{record.gender === 'F' ? 'Women' : record.gender === 'M' ? 'Men' : 'Mixed'}</span>
                      <span className="text-gray-500"> · {group}</span>
                    </td>
                  </tr>
                )}
                <tr className="border-b border-gray-800/50 hover:bg-gray-800/30">
                  <td className="px-4 py-3">
                    <div>
                      <span className="font-mono text-sm font-medium text-gray-200">
                        {eventNameMap.get(record.eventCode) ?? record.eventCode}
                      </span>
                      {eventNameMap.has(record.eventCode) && eventNameMap.get(record.eventCode) !== record.eventCode && (
                        <span className="text-[10px] text-gray-600 ml-1.5">{record.eventCode}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {record.courseId && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                          {courseName.get(record.courseId) ?? 'Course'}
                        </span>
                      )}
                      {record.level && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-blue-500/10 text-blue-300 border border-blue-500/20">
                          {levelLabel(record.level)}
                        </span>
                      )}
                      {record.divisionKey && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-gray-800 text-gray-300 border border-gray-700">
                          {record.divisionKey}
                        </span>
                      )}
                      {record.eventSpec && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-purple-500/10 text-purple-300 border border-purple-500/20">
                          {record.eventSpec}
                        </span>
                      )}
                      {record.autoTimed === false && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-gray-800 text-gray-400 border border-gray-700">hand timed</span>
                      )}
                      {record.altitudeAdjusted && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-gray-800 text-gray-400 border border-gray-700">altitude adjusted</span>
                      )}
                      {record.holderNo > 1 && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-gray-800 text-gray-400 border border-gray-700">tie</span>
                      )}
                      {record.carriedFromCourseId && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/10 text-amber-300 border border-amber-500/20"
                          title={`Set on ${courseName.get(record.carriedFromCourseId) ?? 'the previous layout'}`}>
                          previous layout
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-400">{record.gender}</td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-sm font-semibold text-blue-400">{record.mark}</span>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-300">{record.athleteName || '-'}</td>
                  <td className="px-4 py-3 text-sm text-gray-400">{record.teamName || '-'}</td>
                  <td className="px-4 py-3 text-sm text-gray-400">{record.meetName || '-'}</td>
                  <td className="px-4 py-3 text-xs text-gray-500">{record.recordDate || '-'}</td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {record.wind !== null ? `${Number(record.wind) > 0 ? '+' : ''}${Number(record.wind).toFixed(1)}` : '-'}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <button
                      onClick={() => startEdit(record)}
                      className="text-xs text-blue-400 hover:text-blue-300 mr-3"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => setDeleteId(record.id)}
                      className="text-xs text-red-400 hover:text-red-300"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
                </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* History */}
      <div className="mt-8">
        <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-1">History</h2>
        <p className="text-xs text-gray-500 mb-3">
          Every change, newest first, whether it came from a desk or from here. Revert puts the record back as it was before that change.
        </p>
        {revertError && (
          <div className="px-3 py-2 mb-3 bg-red-500/10 border border-red-500/20 rounded text-sm text-red-400">{revertError}</div>
        )}
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          {history.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-gray-600">No changes yet.</div>
          ) : (
            <ul className="divide-y divide-gray-800/60">
              {history.map((h) => {
                const rec = h.after ?? h.before;
                const event = rec ? (eventNameMap.get(rec.eventCode) ?? rec.eventCode) : 'Record';
                const where = rec
                  ? [rec.gender === 'M' ? 'Men' : rec.gender === 'F' ? 'Women' : rec.gender,
                     rec.courseId ? courseName.get(rec.courseId) : null,
                     rec.level ? levelLabel(rec.level) : null,
                     rec.divisionKey].filter(Boolean).join(' · ')
                  : '';
                const kind = KIND_LABEL[h.changeKind ?? ''] ?? (h.changeKind || 'Changed');
                return (
                  <li key={h.id} className="px-4 py-3 flex items-start gap-4">
                    <div className="w-28 shrink-0">
                      <span className={`inline-block px-2 py-0.5 text-[11px] rounded-full border whitespace-nowrap ${
                        h.changeKind === 'deleted' ? 'bg-red-500/10 text-red-300 border-red-500/20'
                          : h.changeKind === 'reverted' ? 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                          : h.changeKind === 'broken' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                          : 'bg-gray-800 text-gray-300 border-gray-700'}`}>
                        {kind}
                      </span>
                      <div className="text-[11px] text-gray-600 mt-1">{whenLabel(h.createdAt)}</div>
                    </div>
                    <div className="flex-1 min-w-0 text-sm">
                      <div className="text-gray-200">
                        <span className="font-medium">{event}</span>
                        {where && <span className="text-gray-500"> · {where}</span>}
                      </div>
                      <div className="text-gray-400 mt-0.5 font-mono text-xs">
                        {h.before ? `${h.before.mark} ${h.before.athleteName ?? ''}`.trim() : '(none)'}
                        <span className="text-gray-600 mx-2">→</span>
                        {h.after ? `${h.after.mark} ${h.after.athleteName ?? ''}`.trim() : '(removed)'}
                      </div>
                      <div className="text-[11px] text-gray-600 mt-0.5">
                        {h.changedBy ?? h.source ?? ''}
                        {h.before && h.after && changedFields(h) && (
                          <span className="text-gray-500"> · changed {changedFields(h)}</span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0">
                      {h.legacy ? (
                        <span className="text-[11px] text-gray-600" title="Written before full history was kept">—</span>
                      ) : (
                        <button
                          onClick={() => { setRevertError(''); setRevertId(h.id); }}
                          className="px-2.5 py-1 text-xs bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 rounded-lg"
                        >
                          Revert
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Revert confirmation */}
      {revertId && (() => {
        const h = history.find((x) => x.id === revertId);
        return (
          <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
            <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 max-w-sm w-full mx-4">
              <h3 className="text-lg font-semibold mb-2">Revert this change?</h3>
              <p className="text-sm text-gray-400 mb-6">
                {h?.before
                  ? `The record goes back to ${h.before.mark}${h.before.athleteName ? ` (${h.before.athleteName})` : ''}. Desks get it on their next pull, and the revert itself can be reverted.`
                  : 'This record was added by that change, so reverting removes it. The removal can be reverted too.'}
              </p>
              <div className="flex justify-end gap-3">
                <button onClick={() => setRevertId(null)} className="px-4 py-2 text-sm bg-gray-700 hover:bg-gray-600 rounded-lg transition-colors">
                  Cancel
                </button>
                <button
                  disabled={isPending}
                  onClick={() => startTransition(async () => {
                    const r = await revertRecordChange(revertId, recordSetId);
                    if (!r.ok) setRevertError(r.error ?? 'Could not revert');
                    setRevertId(null);
                  })}
                  className="px-4 py-2 text-sm bg-amber-600 hover:bg-amber-500 text-white rounded-lg transition-colors disabled:opacity-50"
                >
                  {isPending ? 'Reverting…' : 'Revert'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Delete confirmation */}
      {deleteId && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 max-w-sm w-full mx-4">
            <h3 className="text-lg font-semibold mb-2">Delete Record?</h3>
            <p className="text-sm text-gray-400 mb-6">
              It stays in the history below, where it can be put back.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setDeleteId(null)}
                className="px-4 py-2 text-sm bg-gray-700 hover:bg-gray-600 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDelete(deleteId)}
                disabled={isPending}
                className="px-4 py-2 text-sm bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors disabled:opacity-50"
              >
                {isPending ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
