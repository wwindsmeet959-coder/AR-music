import type { Track } from './types';

/**
 * Canonical moods used for mood-matched radio, mood tags on live songs and the
 * "Made for you" home shelf. The backend mirrors this table in
 * `server/lib/radio.mjs` — keep the ids in sync.
 */
export type MoodId =
  | 'sad'
  | 'romantic'
  | 'party'
  | 'chill'
  | 'happy'
  | 'focus'
  | 'workout'
  | 'devotional'
  | 'intense'
  | 'nostalgic'
  | 'normal';

export interface MoodDef {
  id: MoodId;
  /** Human label shown on chips and rows. */
  label: string;
  /** Short description for the mood picker. */
  blurb: string;
}

export const MOOD_DEFS: Record<MoodId, MoodDef> = {
  sad: { id: 'sad', label: 'Sad', blurb: 'Heartbreak, tears, letting go' },
  romantic: { id: 'romantic', label: 'Romance', blurb: 'Love songs and slow dances' },
  party: { id: 'party', label: 'Party', blurb: 'Dance floors, DJs and celebrations' },
  chill: { id: 'chill', label: 'Chill', blurb: 'Lo-fi, acoustic and slow evenings' },
  happy: { id: 'happy', label: 'Feel good', blurb: 'Sunshine, smiles and good vibes' },
  focus: { id: 'focus', label: 'Focus', blurb: 'Study, work and deep concentration' },
  workout: { id: 'workout', label: 'Workout', blurb: 'Gym, running and high energy' },
  devotional: { id: 'devotional', label: 'Devotional', blurb: 'Bhajans, Sufi, qawwali and prayers' },
  intense: { id: 'intense', label: 'Intense', blurb: 'Rock, rap, rage and gaming' },
  nostalgic: { id: 'nostalgic', label: 'Nostalgic', blurb: 'Old classics and throwbacks' },
  normal: { id: 'normal', label: 'Normal', blurb: 'Everyday hits and popular songs' },
};

/** Order used when rendering mood pickers. */
export const MOOD_IDS: MoodId[] = [
  'sad',
  'romantic',
  'party',
  'happy',
  'chill',
  'focus',
  'workout',
  'devotional',
  'nostalgic',
  'intense',
  'normal',
];

const MOOD_ID_SET = new Set<string>(MOOD_IDS);

export function isMoodId(value: unknown): value is MoodId {
  return typeof value === 'string' && MOOD_ID_SET.has(value);
}

export function moodLabel(mood: MoodId | string | null | undefined): string {
  if (isMoodId(mood)) return MOOD_DEFS[mood].label;
  return MOOD_DEFS.normal.label;
}

/**
 * Keyword patterns per mood. English words use word boundaries; romanised
 * Hindi/Punjabi words are matched as whole tokens too. More specific moods are
 * tested first so a "sad love song" lands in Sad rather than Romance.
 */
const PATTERNS: Array<[Exclude<MoodId, 'normal'>, RegExp]> = [
  [
    'devotional',
    /\b(devotional|bhajan|bhajans|bhakti|bhagwan|bhagat|god|gods|allah|khuda|krishna|kanha|kanhaiya|radha|shiva|shiv|mahadev|bhole|ganesh|ganpati|ganesha|bappa|rama|ram|raghav|hanuman|bajrang|durga|mata|lakshmi|saraswati|sai|guru|waheguru|gurbani|shabad|kirtan|aarti|aarti|mantra|chalisa|stotram|prayer|prayers|spiritual|worship|mandir|temple|masjid|dargah|sufi|qawwali|qawwali|hamd|naat|jai|jai)\b/i,
  ],
  [
    'sad',
    /\b(sad|sadness|heartbreak|heartbreaks|heartbroken|heart ?break|heart ?broken|breakup|breakups|break up|broken|tears|tear|tears?|cry|crying|cried|lonely|loneliness|alone|aloneness|goodbye|farewell|regret|regrets|sorrow|grief|pain|pains|hurt|hurts|hurting|missing|depressed|depression|melancholy|melancholic|melancholia|tragic|tragedy|unrequited|dard|gam|gham|tanha|tanhai|tanhaai|akela|akeli|judai|judaai|ruswai|ruswaiyan|ruswa|bewafa|bewafai|ansu|aansu|ansoo|aansoo|rona|rota|roti|rote|khoya|khoyi|toota|tooti|tuta|tuti|majboor|barbaad|barbad|naseeb|intezar|intezaar|juda|dhoka|zakhm|ashk|fariyaad|fariyad|shikayat|ashq|dil ?ka ?dard)\b/i,
  ],
  [
    'party',
    /\b(party|parties|dance|dancing|club|clubs|disco|dj|remix|remixes|bhangra|garba|dhamaka|celebration|celebrate|night ?out|banger|anthem|shots|booze|drink|drinks|daaru|daroo|sharaab|sharab|nach|nachna|nachle|nakhra|thumak|jashn|sangeet|holi|new ?year|birthday|wedding ?song)\b/i,
  ],
  [
    'workout',
    /\b(workout|workouts|gym|fitness|exercise|training|cardio|pump|beast ?mode|hustle|power|motivation|motivational|energize|energetic|sprint|sweat|bodybuilding|boxing|zumba|aerobics?|gym ?music|running ?music)\b/i,
  ],
  [
    'focus',
    /\b(focus|focused|study|studying|concentration|concentrate|instrumental|piano|meditation|meditate|mindful|mindfulness|yoga|reading|coding|deep ?work|work ?music|study ?music)\b/i,
  ],
  [
    'chill',
    /\b(chill|chilled|chilling|relax|relaxing|relaxation|laid ?back|soft|acoustic|peaceful|calm|slow|sleep|sleepy|bedtime|lullaby|lofi|lo-fi|rain|rainy|monsoon|coffee|sunset|breeze|unwind|stress ?relief|soothing|mellow|dreamy|ambient|spa|waves|ocean|moonlight|evening)\b/i,
  ],
  [
    'intense',
    /\b(intense|angry|anger|rage|aggressive|hardcore|metal|rock|rocker|revenge|fight|war|savage|hard|heavy|thunder|riot|scream|punk|rap|hip ?hop|hip-hop|trap|drill|gangsta|gaming|boss ?fight)\b/i,
  ],
  [
    'nostalgic',
    /\b(nostalgia|nostalgic|retro|old|oldschool|old ?school|classic|classics|90s|80s|70s|60s|90's|80's|yaadein|yaade|purane|purana|memory|memories|childhood|throwback|evergreen|golden ?era)\b/i,
  ],
  [
    'romantic',
    /\b(love|loves|loving|romance|romantic|valentine|kiss|hug|darling|sweetheart|girlfriend|boyfriend|pyar|pyaar|ishq|ishqa|mohabbat|mohabat|mohbbat|sanam|mehboob|mehbooba|channa|mereya|sajna|sajani|saiyaan|saajan|prem|prema|rishta|rishte|wafa|wafaa|milan|dulhan|dulha|banno|kashish|jaan|jaana|dil|dilbar|mahiya|mahiya|ve|sajni)\b/i,
  ],
  [
    'happy',
    /\b(happy|happiness|joy|joyful|feel ?good|good ?vibes|sunshine|sunny|smile|smiling|celebrate|celebration|fun|funny|cheerful|bright|summer|vacation|holiday|festival|diwali|eid|christmas|khushi|khush|masti|mazza|mazaa|anand|sukoon|hasi|hansi)\b/i,
  ],
];

/** Guess a canonical mood from free text (title, artist, album or search query). */
export function detectMoodId(text: string | null | undefined): MoodId {
  const value = String(text || '');
  if (!value.trim()) return 'normal';
  for (const [mood, pattern] of PATTERNS) {
    if (pattern.test(value)) return mood;
  }
  return 'normal';
}

/** Try to read a mood from a search query or shelf title (used before songs resolve). */
export function moodFromQuery(query: string | null | undefined): MoodId | null {
  const value = String(query || '').trim();
  if (!value) return null;
  const mood = detectMoodId(value);
  return mood === 'normal' ? null : mood;
}

/** The mood attached to a registered track at registration time, if any. */
export function storedTrackMood(track: Track): MoodId | null {
  if (track.remote && isMoodId(track.remote.mood)) return track.remote.mood;
  return null;
}

/** Best-effort mood for a track: stored mood first, then title/artist/album keywords. */
export function resolveTrackMood(track: Track | null | undefined): MoodId {
  if (!track) return 'normal';
  if (track.remote && isMoodId(track.remote.mood)) return track.remote.mood;
  if (track.remote) {
    const fromRemote = detectMoodId(
      `${track.title} ${track.remote.albumTitle || ''} ${track.remote.artistLine || ''} ${(track.remote.artistNames || []).join(' ')}`,
    );
    if (fromRemote !== 'normal') return fromRemote;
  }
  return detectMoodId(track.title);
}

export interface MoodSearchQuery {
  mood: MoodId;
  query: string;
}

/** Queries used to discover songs when searching by mood. */
export const MOOD_SEARCH_QUERIES: Record<MoodId, string> = {
  sad: 'sad songs',
  romantic: 'romantic love songs',
  party: 'party dance songs',
  chill: 'chill lofi songs',
  happy: 'feel good happy songs',
  focus: 'focus study instrumental music',
  workout: 'workout gym songs',
  devotional: 'devotional bhajan songs',
  intense: 'intense rock rap songs',
  nostalgic: 'old classic 90s songs',
  normal: 'top popular songs',
};
