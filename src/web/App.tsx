import { Suspense, useEffect } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { BrowserRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useActiveTime } from './lib/activeTime';
import { installComputerKeyboard } from './midi/computerKeyboard';
import { MidiProvider, useMidi } from './midi/provider';
import { MascotCompanion } from './mascot/MascotCompanion';
import { PianoNav } from './pianoNav/PianoNav';
import { ChatDock } from './teacher/ChatPanel';
import { TeacherChatProvider } from './teacher/TeacherChatProvider';
import { LessonPage, PathPage } from './pages/Path';
import { PiecesPage } from './pages/Pieces';
import { PracticePage } from './pages/Practice';
import { TodayPage } from './pages/Today';
import { scrollRoot } from './lib/scrollRoot';
import { useRouteTitle } from './lib/docTitle';
import { lazyPage } from './lib/lazyPage';
import { AuthGate } from './auth';
import { AppProvider, useApp } from './state';
import { useT } from './i18n';
import { shellMsg } from './shell.i18n';

// pages off the daily path load on first visit (lib/lazyPage.ts)
const EarTrainer = lazyPage(() => import('./pages/EarTrainer'), 'EarTrainer');
const SightreadTrainer = lazyPage(() => import('./pages/SightreadTrainer'), 'SightreadTrainer');
const NotationDemoPage = lazyPage(() => import('./pages/NotationDemo'), 'NotationDemoPage');
const MascotGalleryPage = lazyPage(() => import('./pages/MascotGallery'), 'MascotGalleryPage');
const WidgetGalleryPage = lazyPage(() => import('./teacher/widgets/WidgetGallery'), 'WidgetGalleryPage');
const IntervalTrainer = lazyPage(() => import('./pages/IntervalTrainer'), 'IntervalTrainer');
const ProgressPage = lazyPage(() => import('./pages/Progress'), 'ProgressPage');
const ReadingTrainer = lazyPage(() => import('./pages/ReadingTrainer'), 'ReadingTrainer');
const RhythmTrainer = lazyPage(() => import('./pages/RhythmTrainer'), 'RhythmTrainer');
const SettingsPage = lazyPage(() => import('./pages/Settings'), 'SettingsPage');
const TeacherPage = lazyPage(() => import('./pages/Teacher'), 'TeacherPage');
const TrainerPage = lazyPage(() => import('./pages/Trainer'), 'TrainerPage');

const GEAR = 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1';

// Icons are 24×24 stroke paths; on phones the nav becomes a bottom tab bar.
const NAV = [
  { to: '/', label: 'navToday', end: true, icon: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z' },
  { to: '/lernpfad', label: 'navPath', icon: 'M4 20l6-6 4 3 6-9M18 4h3v3' },
  { to: '/trainer', label: 'navTrainer', icon: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 11.5v1' },
  { to: '/stuecke', label: 'navPieces', icon: 'M9 18V5l11-2v13M6 15a3 3 0 1 0 0 6a3 3 0 1 0 0-6M17 13a3 3 0 1 0 0 6a3 3 0 1 0 0-6' },
  { to: '/lehrer', label: 'navTeacher', icon: 'M4 5h16v11H9l-5 4z' },
  { to: '/fortschritt', label: 'navProgress', icon: 'M5 20v-8M12 20V5M19 20v-5' },
  { to: '/einstellungen', label: 'navSettings', icon: GEAR, settings: true },
] as const satisfies readonly { to: string; label: keyof typeof shellMsg.de; icon: string; end?: boolean; settings?: boolean }[];

function MidiPill() {
  const midi = useMidi();
  const t = useT(shellMsg);
  const connected = midi.activeInputs.length > 0;
  const label = connected ? midi.activeInputs[0].name : midi.status === 'pending' ? 'MIDI …' : t('noPiano');
  return (
    <NavLink
      to="/einstellungen" className={`midi-pill${connected ? ' on' : ''}`} data-testid="midi-pill" data-connected={String(connected)} title={t('midiSettings')}
      aria-label={connected ? t('pianoConnected', { name: midi.activeInputs[0].name }) : t('noPianoTitle')}
    >
      {/* a small keyboard with the status dot on it: readable on phones where the text is hidden */}
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="midi-icon"><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M7.5 6v7M12 6v7M16.5 6v7" /></svg>
      <i />
      <span>{label}</span>
    </NavLink>
  );
}

const TRAINER_TITLES = {
  noten: 'titleReading', rhythmus: 'titleRhythm', intervalle: 'titleIntervals', blattspiel: 'titleSightread', gehoer: 'titleEar',
} as const satisfies Record<string, keyof typeof shellMsg.de>;

/** document.title for every route; pages with a more specific name set it themselves (lib/docTitle.ts) */
function RouteTitle() {
  const { pathname } = useLocation();
  const t = useT(shellMsg);
  const [, first = '', second = ''] = pathname.split('/');
  const nav = NAV.find((n) => n.to === `/${first}`);
  const page = first === 'trainer' && second in TRAINER_TITLES ? t(TRAINER_TITLES[second as keyof typeof TRAINER_TITLES])
    : first === 'ueben' ? t('titlePractice')
    : nav ? t(nav.label)
    : null;
  useRouteTitle(pathname, page);
  return null;
}

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => scrollRoot().scrollTo(0, 0), [pathname]);
  return null;
}


function NavItems() {
  const t = useT(shellMsg);
  return (
    <>
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={'end' in n} className={({ isActive }) => `${isActive ? 'active' : ''}${'settings' in n ? ' nav-settings' : ''}`}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="nav-icon"><path d={n.icon} /></svg>
          <span>{t(n.label)}</span>
        </NavLink>
      ))}
    </>
  );
}

function Shell() {
  const { state, saveSettings } = useApp();
  const { pathname } = useLocation();
  const t = useT(shellMsg);
  useEffect(() => installComputerKeyboard(), []);
  useActiveTime();
  return (
    <MidiProvider
      output={state.settings.output} channel={state.settings.midiOutChannel} metronomeVolume={state.settings.metronomeVolume}
      velocityDetected={state.settings.velocityDetected} onVelocityDetected={(v) => void saveSettings({ velocityDetected: v })}
    >
      <TeacherChatProvider>
      <ScrollTop />
      <RouteTitle />
      <a className="skip-link" href="#main">{t('skipToContent')}</a>
      <div className="shell">
        <header className="topbar">
          <NavLink to="/" className="brand" aria-label={t('brandHome')}>
            <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
              <path d="M17 22 14 9l12 8M47 22l3-13-12 8" className="b-fill" />
              <ellipse cx="32" cy="36" rx="21" ry="19" className="b-fill" />
              <circle cx="25" cy="31" r="2.8" className="b-ink" /><circle cx="39" cy="31" r="2.8" className="b-ink" />
              <rect x="20" y="39" width="24" height="9" rx="2.5" className="b-keys" />
              <path d="M24.5 39h3v5h-3zM30.5 39h3v5h-3zM36.5 39h3v5h-3z" className="b-ink" />
            </svg>
            <span>Tastentier</span>
          </NavLink>
          <nav aria-label={t('mainNav')} className="topnav">
            <NavItems />
          </nav>
          <MidiPill />
          <NavLink to="/einstellungen" className={({ isActive }) => `top-settings${isActive ? ' active' : ''}`} aria-label={t('navSettings')}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="nav-icon"><path d={GEAR} /></svg>
          </NavLink>
        </header>
        {/* phone: bottom tab bar, a direct child of the shell – a fixed element inside the sticky header
            scrolls along with the page on Android Chrome while the address bar collapses */}
        <nav aria-label={t('mainNav')} className="tabbar">
          <NavItems />
        </nav>
        <main id="main" tabIndex={-1}>
          <ErrorBoundary key={pathname}>
          <Suspense fallback={<div className="page narrow" aria-busy="true" data-testid="page-loading"><p className="muted">{t('loading')} …</p></div>}>
          <Routes>
            <Route path="/" element={<TodayPage />} />
            <Route path="/lernpfad" element={<PathPage />} />
            <Route path="/lernpfad/:lessonId" element={<LessonPage />} />
            <Route path="/ueben/:scoreId" element={<PracticePage />} />
            <Route path="/trainer" element={<TrainerPage />} />
            <Route path="/trainer/noten" element={<ReadingTrainer />} />
            <Route path="/trainer/rhythmus" element={<RhythmTrainer />} />
            <Route path="/trainer/intervalle" element={<IntervalTrainer />} />
            <Route path="/trainer/blattspiel" element={<SightreadTrainer />} />
            <Route path="/trainer/gehoer" element={<EarTrainer />} />
            <Route path="/stuecke" element={<PiecesPage />} />
            <Route path="/lehrer" element={<TeacherPage />} />
            <Route path="/fortschritt" element={<ProgressPage />} />
            <Route path="/einstellungen" element={<SettingsPage />} />
            <Route path="/notation" element={<NotationDemoPage />} />
            <Route path="/maskottchen" element={<MascotGalleryPage />} />
            <Route path="/teacher-widgets" element={<WidgetGalleryPage />} />
            <Route path="*" element={<div className="page narrow"><h1>{t('notFound')}</h1><NavLink className="btn" to="/">{t('toHome')}</NavLink></div>} />
          </Routes>
          </Suspense>
          </ErrorBoundary>
        </main>
        <MascotCompanion />
        {/* the leader chord on the instrument opens the command mode (src/web/pianoNav) */}
        <PianoNav nav={NAV.map((n) => ({ to: n.to, label: t(n.label) }))} />
        {/* the Tastentier to ask, on every page: the floating chat */}
        <ChatDock />
      </div>
      </TeacherChatProvider>
    </MidiProvider>
  );
}

export function App() {
  return (
    <BrowserRouter>
      {/* local accounts: login, setup and signup pages come first – outside the shell, without navigation */}
      <AuthGate>
        <AppProvider>
          <Shell />
        </AppProvider>
      </AuthGate>
    </BrowserRouter>
  );
}
