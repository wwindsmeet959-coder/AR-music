import { useMemo, useState, type ReactNode } from 'react';
import {
  AudioLines,
  CircleHelp,
  Heart,
  Info,
  Library,
  Lock,
  Mic2,
  Palette,
  Play,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { ARGlassModal, ARGlassPanel } from '../glass';
import { useAppStore } from '../../store/useAppStore';

/**
 * Verbatim creator copy supplied for AR MUSIC (same words as the native
 * About the Creator screen). Rendered split only into paragraphs.
 */
export const CreatorCopy = {
  NAME: 'Nishant',
  ROLE: 'Founder & Creator of AR MUSIC',
  STORY:
    'AR MUSIC was created by Nishant, an independent young developer who started building this project at just 17 years old.\n\n' +
    'Driven by a passion for music, technology and beautiful user experiences, Nishant set out to create a music platform that combines immersive Liquid Glass design, smooth animations and a powerful music-listening experience.\n\n' +
    'AR MUSIC represents his vision of making music feel more personal, beautiful and enjoyable.\n\n' +
    'What started as an idea became a project built through experimentation, learning, creativity and continuous improvement.',
  VISION:
    'To build a premium music experience that brings beautiful design, powerful technology and the joy of music together.',
  MESSAGE:
    'Thank you for being part of the AR MUSIC journey. Every listener and every bit of feedback helps this project grow.',
};

export const APP_VERSION = '1.0.0';

function Paragraphs({ body, italic = false }: { body: string; italic?: boolean }) {
  return (
    <>
      {body.split('\n\n').map((paragraph, i) => (
        <p key={i} className={`about-copy ${italic ? 'about-copy--italic' : ''}`}>
          {paragraph}
        </p>
      ))}
    </>
  );
}

function CopyCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <ARGlassPanel kind="card" layer={124} radius={26} className="about-card" look={{ frost: 0.94, reflection: 1.02, tint: 0.075, bloom: 0.42 }}>
      <div className="about-card__head">
        <span className="about-card__icon" aria-hidden="true">{icon}</span>
        <span className="eyebrow">{title}</span>
      </div>
      <div className="about-card__body">{children}</div>
    </ARGlassPanel>
  );
}

function AboutRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="about-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function AboutCreatorOverlay() {
  const open = useAppStore((s) => s.aboutOpen);
  const setAboutOpen = useAppStore((s) => s.setAboutOpen);
  const year = new Date().getFullYear();

  return (
    <ARGlassModal
      open={open}
      onClose={() => setAboutOpen(false)}
      eyebrow="About the Creator"
      title="The person behind AR MUSIC"
      description="The story, vision and message from the founder of AR MUSIC."
      size="lg"
      className="about-modal"
      bodyClassName="about-guide-body"
    >
      {/* Founder card: intentional monogram placeholder — no invented portrait. */}
      <ARGlassPanel kind="card" layer={124} radius={28} className="about-founder" look={{ frost: 1.02, reflection: 1.08, thickness: 1.1, shadow: 1.12, tint: 0.07, bloom: 0.5 }}>
        <div className="about-founder__monogram" aria-hidden="true">N</div>
        <h3 className="about-founder__name">{CreatorCopy.NAME}</h3>
        <span className="chip chip--glass about-founder__role">
          <Star size={13} aria-hidden="true" />
          {CreatorCopy.ROLE}
        </span>
      </ARGlassPanel>

      <CopyCard icon={<Sparkles size={15} />} title="Developer story">
        <Paragraphs body={CreatorCopy.STORY} />
      </CopyCard>

      <CopyCard icon={<Heart size={15} />} title="Vision">
        <Paragraphs body={CreatorCopy.VISION} italic />
      </CopyCard>

      <CopyCard icon={<Mic2 size={15} />} title="A message from the developer">
        <p className="about-copy about-copy--italic">“{CreatorCopy.MESSAGE}”</p>
      </CopyCard>

      <ARGlassPanel kind="card" layer={124} radius={26} className="about-card" look={{ frost: 0.94, reflection: 1, tint: 0.075, bloom: 0.4 }}>
        <div className="eyebrow">App &amp; credits</div>
        <dl className="about-rows">
          <AboutRow label="App" value="AR MUSIC" />
          <AboutRow label="Version" value={`${APP_VERSION} · Web app`} />
          <AboutRow label="Design & development" value={CreatorCopy.NAME} />
          <AboutRow label="Playback engine" value="HTMLAudioElement + Web Audio API" />
          <AboutRow label="Interface" value="React · Liquid Glass (WebGL2)" />
          <AboutRow label="Catalogue & lyrics" value="AR Stream local backend · LRCLIB lyrics" />
        </dl>
        <p className="about-fineprint">© {year} AR MUSIC. All rights reserved.</p>
        <p className="about-fineprint">
          {CreatorCopy.NAME} has not supplied official social or contact links yet. None are invented here — official channels will appear on this
          screen only when provided.
        </p>
      </ARGlassPanel>
    </ARGlassModal>
  );
}

// ---------------------------------------------------------------------------
// Help & Guide — written against the features that actually exist in the web app.
// ---------------------------------------------------------------------------

interface GuideSectionData {
  id: string;
  title: string;
  icon: ReactNode;
  paragraphs: string[];
  steps?: string[];
}

export const GUIDE_SECTIONS: GuideSectionData[] = [
  {
    id: 'getting-started',
    title: 'Getting Started',
    icon: <Play size={17} />,
    paragraphs: [
      'AR MUSIC is a browser music app. Catalogue search, streaming, downloads and lyrics are served by the bundled local Node backend and play in this browser — no account or sign-in is needed.',
      'Navigate with Home, Search, Your Library and Profile. Settings opens from the sliders icon in the top bar or the sidebar. Press / (or Ctrl/Cmd + K) anywhere to jump to Search.',
      'On a fresh page load the cinematic launch plays on AMOLED black. Tap Skip (or press Escape) at any time, or turn the launch animation off under Settings → Launch Experience. It never replays on resize, rotation, tab switch/resume or restored state.',
    ],
    steps: [
      'Open Search and type a song, artist or album.',
      'Tap a result to play it immediately, or use the ••• menu for queue and playlist actions.',
      'Open Profile to create your local profile and pick a profile theme.',
    ],
  },
  {
    id: 'playback',
    title: 'Music Playback',
    icon: <AudioLines size={17} />,
    paragraphs: [
      'Playback uses HTMLAudioElement routed through a Web Audio graph with a five-band equalizer, analyser and master volume. Real songs stream through the AR Stream backend, and one transport drives the mini-player, full player, dock and media-session controls.',
      'Tap the mini-player to open the full player: artwork, seek bar, play/pause, previous/next, shuffle, repeat, queue, lyrics and add-to-playlist live there.',
      'Downloads are saved in this browser and play offline. Online streams buffer and report an unplayable upstream track clearly instead of replacing it with a different song.',
      'Playback settings (Settings → Playback): gapless queue playback, playback speed, volume/mute, crossfade seconds and the live visualizer. Settings → Equalizer has five bands (±12 dB) with Flat, Warm, Bright and Bass boost presets.',
    ],
  },
  {
    id: 'library',
    title: 'Music Library',
    icon: <Library size={17} />,
    paragraphs: [
      'Your Library has five tabs: Liked Songs, Playlists, Albums, Artists and Downloads.',
      'Create a playlist from the Library or from a track menu, add or remove tracks, and delete playlists you no longer need. Saved albums and followed artists live alongside them.',
      'Everything in the library is persisted in this browser. Profile → Export library writes a JSON file of your library; Import library reads a JSON export created by AR MUSIC.',
      'Downloads lists each saved song on this device. Remove a download from the track menu to free browser storage.',
    ],
  },
  {
    id: 'lyrics',
    title: 'Lyrics',
    icon: <Mic2 size={17} />,
    paragraphs: [
      'Open the lyric screen from the mini-player, the full player’s Lyrics pane or the full-screen lyric view. Lyrics are fetched on demand for the current track from LRCLIB through the local AR MUSIC backend.',
      'Synced lyrics follow the playhead, and word-synced tracks can highlight word by word with the Karaoke style. Instrumental tracks and plain-text lyrics are labelled with their status.',
      'Five lyric styles are available in Settings → Lyrics: Karaoke (Word fill), Apple (Soft focus), Holo (Iridescent), Classic (Editorial) and Minimal (Mono).',
      'Tap a lyric line to seek to that moment. If no synced match exists, the screen says so honestly and lets you retry later; lyrics never block or interrupt playback.',
    ],
  },
  {
    id: 'personalization',
    title: 'Personalization',
    icon: <Palette size={17} />,
    paragraphs: [
      'Appearance: choose Light, Dark or System theme. Reduce motion turns off liquid deformation, artwork transitions and auto-playing motion, and replaces the full launch take with a brief static monogram fade.',
      'Liquid Glass: glass intensity, frosting, refraction, reflection, thickness, animation speed and physics sensitivity all apply live across the interface.',
      'Profile: create a local profile with a display name, a username unique among profiles in this browser, bio, optional location, favourite genres and artists, a profile theme (Ember, Aurora, Dusk, Rose, Forest, Gold, Mono) and an optional picture.',
      'Profile themes tint your local avatar monogram and profile presentation; the live preview in the editor shows the theme before you save.',
    ],
  },
  {
    id: 'player-customization',
    title: 'Player Customization',
    icon: <SlidersHorizontal size={17} />,
    paragraphs: [
      'Artwork transitions in the full player: Scatter, Paper Crush, Disappear and Liquid Morph. Pick one in Settings → Artwork transitions; the preview tile animates the choice.',
      'Performance modes in Settings → Performance: Automatic adapts to the measured display cadence plus battery and memory signals the browser exposes, Balanced keeps full glass styling with a moderate render cost, High performance targets the highest measured display cadence up to 120 fps, and Battery saver simplifies shadows and glass effects with a 60 Hz target. Playback is never affected.',
      'Settings → Performance shows the resolved rendering tier and target, the reason, the available display/battery/power signals and a measured frame window from real requestAnimationFrame timestamps. Browsers cannot switch display refresh modes or use GPU FrameMetrics, so the app labels this honestly as browser frame cadence.',
      'Launch Experience settings: enable/disable the launch take, enable/disable the glass-pop sound, Reduce motion, duration (1.5–4 s with a 2.8 s default) and a live Preview that replays the configured take on top of the app, ignoring reduced motion.',
    ],
  },
  {
    id: 'troubleshooting',
    title: 'Troubleshooting',
    icon: <Settings size={17} />,
    paragraphs: [
      'A track will not play: the backend reports the exact reason (for example an upstream “not playable” refusal or a network timeout) in the player error banner. Try another result or retry — the app never substitutes a different song.',
      'Lyrics are missing: not every track has a synced or plain lyric entry in LRCLIB. Use Retry on the lyric screen; playback continues without lyrics.',
      'No artwork: a cover that cannot be fetched falls back to AR MUSIC’s original generated cover art for that track.',
      'Visualizer shows nothing: it reads the Web Audio analyser during playback. Browsers may keep audio suspended until you press Play or interact with the page once — press Play and the visualizer appears. The equalizer and playback work without it.',
      'Downloads fail or are slow: check the connection and free browser storage; partial files are discarded and can be retried from the track menu. Downloaded songs play offline from Library → Downloads.',
      'Device feels warm or battery is low: browser pages cannot read thermal state, so the app uses the signals it does have. Battery Saver, system Save-Data or a low unplugged battery switches Automatic to the Battery saver tier (simplified glass effects, 60 Hz target) while keeping playback untouched.',
      'Launch animation does not play: check Settings → Launch Experience → Enable launch animation. It runs only on a fresh page load, never on resize, rotation, tab resume or restored state. Use Preview in Settings to replay it on demand.',
    ],
  },
  {
    id: 'privacy',
    title: 'Privacy',
    icon: <Lock size={17} />,
    paragraphs: [
      'Profiles are local-first. Your profile details, picture, library, playlists, downloads and listening history are stored only in this browser (local storage and IndexedDB) — there is no AR MUSIC account, cloud sync or social network.',
      'Usernames are unique only among profiles saved in this browser. Nothing is uploaded, so a username does not claim global ownership and no other AR MUSIC user can see your profile.',
      'Profile privacy switches (private local presentation, listening history visibility, recently played visibility and picture visibility) control what the local profile screen shows. Profile pictures are centre-cropped and downscaled to at most 512×512 in the browser and stored locally.',
      'Catalogue search, streams, radio, artwork and lyrics requests go to the local AR MUSIC backend, which contacts the upstream catalogue and LRCLIB for that content. Listening history is not uploaded. Exporting your library creates a manual JSON file that you control.',
    ],
  },
];

function GuideSectionCard({ section, index }: { section: GuideSectionData; index: number }) {
  return (
    <ARGlassPanel kind="card" layer={124} radius={24} className="guide-card" look={{ frost: 0.94, reflection: 1, tint: 0.075, bloom: 0.4 }}>
      <div className="guide-card__head">
        <span className="guide-card__icon" aria-hidden="true">{section.icon}</span>
        <h3 className="guide-card__title">{section.title}</h3>
        <span className="guide-card__index">GUIDE {String(index + 1).padStart(2, '0')}/08</span>
      </div>
      <div className="guide-card__body">
        {section.paragraphs.map((paragraph, i) => (
          <p key={i} className="guide-card__copy">{paragraph}</p>
        ))}
        {section.steps && section.steps.length > 0 && (
          <ol className="guide-steps">
            {section.steps.map((step, i) => (
              <li key={i}>
                <span className="guide-steps__num" aria-hidden="true">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </ARGlassPanel>
  );
}

export function HelpGuideOverlay() {
  const open = useAppStore((s) => s.guideOpen);
  const setGuideOpen = useAppStore((s) => s.setGuideOpen);
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();
  const filtered = useMemo<{ section: GuideSectionData; index: number }[]>(() => {
    if (!q) return GUIDE_SECTIONS.map((section, index) => ({ section, index }));
    return GUIDE_SECTIONS.map((section, index) => ({ section, index })).filter(({ section }) => {
      return (
        section.title.toLowerCase().includes(q) ||
        section.paragraphs.some((p) => p.toLowerCase().includes(q)) ||
        (section.steps ?? []).some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [q]);

  const close = () => setGuideOpen(false);

  return (
    <ARGlassModal
      open={open}
      onClose={close}
      eyebrow="Help & Guide"
      title="How AR MUSIC works"
      description="An accurate guide to the features in this web build. Search it below."
      size="lg"
      className="guide-modal"
      bodyClassName="about-guide-body guide-body"
    >
      <div className="guide-search">
        <Search size={17} aria-hidden="true" />
        <input
          className="guide-search__input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value.slice(0, 60))}
          placeholder="Search the guide — e.g. lyrics, downloads, privacy"
          aria-label="Search the guide"
          data-testid="guide-search"
        />
        {query && (
          <button type="button" className="guide-search__clear" onClick={() => setQuery('')} aria-label="Clear guide search">
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <ARGlassPanel kind="card" layer={124} radius={24} className="guide-empty" look={{ frost: 0.94, reflection: 1, tint: 0.075, bloom: 0.4 }}>
          <p className="guide-empty__title">No guide section matches “{query.trim()}”.</p>
          <p className="guide-empty__hint">Try a shorter word like play, lyrics, profile, launch, downloads or privacy.</p>
        </ARGlassPanel>
      ) : (
        <>
          {q && (
            <p className="guide-count" role="status">
              {filtered.length} of {GUIDE_SECTIONS.length} sections match
            </p>
          )}
          {filtered.map(({ section, index }) => (
            <GuideSectionCard key={section.id} section={section} index={index} />
          ))}
        </>
      )}
    </ARGlassModal>
  );
}

/**
 * Brief creator credit at the very bottom of every page/tab. A short credit
 * only — tapping it opens the full About the Creator overlay.
 */
export function CreatorCreditFooter() {
  const setAboutOpen = useAppStore((s) => s.setAboutOpen);
  return (
    <button
      type="button"
      className="creator-credit"
      onClick={() => setAboutOpen(true)}
      aria-label={`Created by ${CreatorCopy.NAME}, ${CreatorCopy.ROLE} — open About the Creator`}
      data-testid="creator-credit-footer"
    >
      <span className="creator-credit__monogram" aria-hidden="true">N</span>
      <span className="creator-credit__copy">
        <span className="creator-credit__name">Created by {CreatorCopy.NAME}</span>
        <span className="creator-credit__role">{CreatorCopy.ROLE}</span>
      </span>
      <span className="creator-credit__about">ABOUT</span>
    </button>
  );
}

/** Compact Help/About entry used inside Settings → About & Help. */
export function AboutHelpEntries() {
  const setAboutOpen = useAppStore((s) => s.setAboutOpen);
  const setGuideOpen = useAppStore((s) => s.setGuideOpen);
  return (
    <div className="about-help-entries">
      <button type="button" className="about-help-entry" onClick={() => setAboutOpen(true)}>
        <span className="about-help-entry__icon" aria-hidden="true"><Info size={17} /></span>
        <span className="about-help-entry__copy">
          <span className="about-help-entry__title">About the Creator</span>
          <span className="about-help-entry__desc">The story, vision and message from Nishant, founder of AR MUSIC.</span>
        </span>
      </button>
      <button type="button" className="about-help-entry" onClick={() => setGuideOpen(true)}>
        <span className="about-help-entry__icon" aria-hidden="true"><CircleHelp size={17} /></span>
        <span className="about-help-entry__copy">
          <span className="about-help-entry__title">Help &amp; Guide</span>
          <span className="about-help-entry__desc">Searchable guide to playback, library, lyrics, performance modes, privacy and troubleshooting.</span>
        </span>
      </button>
    </div>
  );
}
