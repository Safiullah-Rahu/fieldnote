export interface Note {
  /** Source ID shown next to the quote, e.g. "P08" or "N-02". */
  id: string;
  /** The excerpt, exactly as it is searched and displayed. */
  text: string;
  /** Optional context about the speaker (sample interviews only). */
  role?: string;
}

export interface Collection {
  kind: 'sample' | 'mine';
  /** Display name, e.g. "Sample interviews". */
  label: string;
  notes: Note[];
  /** Bumped whenever the notes change, so the worker knows to rebuild its embeddings. */
  version: number;
}

/**
 * Twelve fictional excerpts from interviews about a team collaboration app.
 * Every participant, company and event here is invented for the demo.
 */
export const SAMPLE_NOTES: Note[] = [
  {
    id: 'P01',
    role: 'Operations manager, regional logistics company',
    text: 'I invited the whole warehouse crew on day one, and half the invites landed in spam.',
  },
  {
    id: 'P02',
    role: 'Product manager, payments startup',
    text: 'Six months after we went annual-only, a new hire asked about it and nobody could find where we’d agreed.',
  },
  {
    id: 'P03',
    role: 'Office manager, architecture studio',
    text: 'Our invoice said twelve seats, but there are nine of us. The clients we’d invited for one review were billed as full members.',
  },
  {
    id: 'P04',
    role: 'Producer, creative agency',
    text: 'When we switched tools after the merger, the export gave us the files but none of the comments.',
  },
  {
    id: 'P05',
    role: 'Freelance brand designer',
    text: 'I added a client to our board so they could see the drafts, and they could read our internal comments about their budget too.',
  },
  {
    id: 'P06',
    role: 'Research operations lead, health-tech company',
    text: 'Now I keep a running list of decisions at the top of every project, because scrolling back through chat never found the one we needed.',
  },
  {
    id: 'P07',
    role: 'Founder, five-person startup',
    text: 'The trial ended and our card was charged before anyone saw the email. I found out from my bank.',
  },
  {
    id: 'P08',
    role: 'Studio lead, video production company',
    text: 'I wanted to leave, but I didn’t know whether my team would lose their files.',
  },
  {
    id: 'P09',
    role: 'Engineering manager, software consultancy',
    text: 'We had a contractor for two weeks, and there was no way to give them just one project, so I made a whole separate workspace.',
  },
  {
    id: 'P10',
    role: 'Head of customer support, online retailer',
    text: 'I only found out who approved the refund policy because I remembered it came up the week of the offsite.',
  },
  {
    id: 'P11',
    role: 'Finance lead, engineering firm',
    text: 'The auditors needed a receipt with our VAT number, and the only copy went to the person who first signed up, who’d left the year before.',
  },
  {
    id: 'P12',
    role: 'Program coordinator, community nonprofit',
    text: 'On my last day it wouldn’t let me step down as admin until someone else took ownership, and nobody wanted the bill.',
  },
];

export const SAMPLE_LABEL = 'Sample interviews';
export const MY_NOTES_LABEL = 'Your notes';

/** The excerpt used in the "How search works" explanation. */
export const EXPLAINER_NOTE_ID = 'P08';

export const EXAMPLE_QUERIES = [
  'Why are people nervous about canceling?',
  'Finding an old decision again',
  'What happens when you bring clients or contractors in?',
] as const;

/**
 * Pre-filled, editable query shown on first load. It shares no words with the excerpt it
 * is meant to find (P08), which is why "How search works" uses it as its example.
 */
export const INITIAL_QUERY = "Who worried that quitting might wipe out everyone's documents?";

/** Upper bound on pasted excerpts, to keep embedding time reasonable on a phone. */
export const MAX_MY_NOTES = 500;

/**
 * Turns pasted text into notes: one excerpt per line, blank lines ignored.
 * IDs follow the order of the non-blank lines (N-01, N-02, ...), so the same paste
 * always produces the same IDs.
 */
export function parseMyNotes(raw: string): { notes: Note[]; skipped: number } {
  const lines = raw
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const kept = lines.slice(0, MAX_MY_NOTES);
  const width = Math.max(2, String(kept.length).length);
  return {
    notes: kept.map((text, i) => ({ id: `N-${String(i + 1).padStart(width, '0')}`, text })),
    skipped: lines.length - kept.length,
  };
}
