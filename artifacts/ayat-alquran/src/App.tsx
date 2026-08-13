import { type FormEvent, type ReactNode, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { audioUrl, RECITERS, type PageAyah, type Surah } from '@/lib/quran';
import { useJuz, useQuranPage, useQuranSearch, useSurah, useSurahs, useTafsir } from '@/hooks/use-quran';
import {
  ArrowLeft, ArrowRight, BookMarked, BookOpen, Check, ChevronLeft, ChevronRight, CircleHelp,
  Copy, Download, Headphones, Heart, Home as HomeIcon, Pause, Play, Search,
  Settings as SettingsIcon, Share2, Sparkles, Volume2, X,
} from 'lucide-react';
import { Link, Route, Switch, useLocation, useParams, Router as WouterRouter } from 'wouter';

const queryClient = new QueryClient();
const STORAGE = {
  prefs: 'ayat-prefs-v1',
  favorites: 'ayat-favorites-v1',
};

type Favorite = { key: string; surahId: number; surahName: string; ayahNumber: number; text: string };
type Preferences = {
  theme: 'light' | 'dark';
  fontSize: number;
  displayMode: 'continuous' | 'cards';
  reciter: string;
  lastReading: { surahId: number; ayah: number } | null;
  lastPage: number | null;
  recentSurahs: number[];
};

const defaultPrefs: Preferences = {
  theme: 'light', fontSize: 2.05, displayMode: 'continuous',
  reciter: RECITERS[1].id, lastReading: null, lastPage: null, recentSurahs: [],
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback as object, ...JSON.parse(raw) } as T : fallback;
  } catch { return fallback; }
}

function readList<T>(key: string): T[] {
  try { return JSON.parse(localStorage.getItem(key) || '[]') as T[]; } catch { return []; }
}

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('تعذر نسخ النص');
}

type AppContextValue = {
  prefs: Preferences;
  setPrefs: (value: Preferences | ((previous: Preferences) => Preferences)) => void;
  favorites: Favorite[];
  setFavorites: (value: Favorite[] | ((previous: Favorite[]) => Favorite[])) => void;
};
const AppContext = createContext<AppContextValue | null>(null);
function useAppState() {
  const state = useContext(AppContext);
  if (!state) throw new Error('App state is missing');
  return state;
}

const navItems = [
  { href: '/', label: 'الرئيسية', icon: HomeIcon },
  { href: '/mushaf', label: 'المصحف', icon: BookOpen },
  { href: '/recitation', label: 'التلاوة', icon: Headphones },
  { href: '/favorites', label: 'المفضلة', icon: Heart },
  { href: '/settings', label: 'الإعدادات', icon: SettingsIcon },
];

function Navigation({ mobile = false }: { mobile?: boolean }) {
  const [location] = useLocation();
  return <nav className={mobile ? 'mobile-nav' : 'nav-stack'} aria-label="التنقل الرئيسي">
    {navItems.map(({ href, label, icon: Icon }) => {
      const active = href === '/' ? location === href : location.startsWith(href);
      return <Link key={href} href={href} data-testid={`link-nav-${label}`} className={`nav-item ${active ? 'active' : ''}`}>
        <Icon size={19} strokeWidth={active ? 2.3 : 1.8} /><span>{label}</span>
      </Link>;
    })}
  </nav>;
}

function Shell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const title = navItems.find((item) => item.href !== '/' && location.startsWith(item.href))?.label || 'مساحة قراءة هادئة';
  return <div className="app-shell">
    <aside className="desktop-rail">
      <Link href="/" className="brand-row" data-testid="link-brand">
        <span className="brand-mark" aria-hidden="true">آ</span>
        <span><span className="brand-title">آيات القرآن</span><span className="brand-subtitle">رفيقك في كل يوم</span></span>
      </Link>
      <p className="rail-label">مساحتي</p>
      <Navigation />
      <div className="rail-footer">نص المصحف بالرسم العثماني<br />من AlQuran.cloud</div>
    </aside>
    <div className="main-column">
      <header className="topbar">
        <div><div className="topbar-kicker">آيات القرآن</div><div className="topbar-title">{title}</div></div>
        <div className="top-actions">
          <Link href="/search" aria-label="البحث" title="البحث" data-testid="link-top-search" className="icon-btn"><Search size={18} /></Link>
          <Link href="/settings" aria-label="الإعدادات" title="الإعدادات" data-testid="link-top-settings" className="icon-btn"><SettingsIcon size={18} /></Link>
        </div>
      </header>
      <main>{children}</main>
      <Navigation mobile />
    </div>
  </div>;
}

function ErrorNotice({ retry }: { retry?: () => void }) {
  return <div className="error-state" data-testid="status-api-error">
    <p>لم نتمكن من الوصول إلى مصدر القرآن الآن.</p>
    <small>تحقق من اتصال الشبكة ثم حاول مرة أخرى.</small>
    {retry && <div><button type="button" className="ghost-btn" onClick={retry} data-testid="button-retry">إعادة المحاولة</button></div>}
  </div>;
}

function Home() {
  const { prefs } = useAppState();
  const { data: surahs, isLoading, isError, refetch } = useSurahs();
  const lastSurah = useMemo(() => surahs?.find((s) => s.number === prefs.lastReading?.surahId), [surahs, prefs.lastReading?.surahId]);
  const recent = useMemo(() => (prefs.recentSurahs || []).map((id) => surahs?.find((s) => s.number === id)).filter(Boolean) as Surah[], [prefs.recentSurahs, surahs]);
  const today = new Intl.DateTimeFormat('ar-SA', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const continueHref = lastSurah ? `/mushaf/${lastSurah.number}` : '/mushaf';
  return <div className="page-wrap">
    <section className="hero-card">
      <div className="hero-ornament" aria-hidden="true" />
      <div className="hero-content">
        <div className="hero-date">{today}</div>
        <h1 className="hero-title">وردك، ولو آية.</h1>
        <p className="hero-copy">افتح المصحف في هدوء. نحتفظ بمكانك لتعود إلى القراءة من حيث توقفت، بلا تعقيد.</p>
        <Link href={continueHref} className="primary-btn" data-testid="button-hero-read"><BookOpen size={17} />{lastSurah ? 'متابعة القراءة' : 'افتح المصحف'}</Link>
      </div>
    </section>
    <section className="quick-grid" style={{ marginTop: 14 }}>
      <Link href="/mushaf" className="quick-card" data-testid="card-quick-mushaf"><span className="quick-icon"><BookOpen size={19} /></span><span><span className="quick-label">المصحف</span><span className="quick-meta">السور والآيات</span></span></Link>
      <Link href="/recitation" className="quick-card" data-testid="card-quick-recitation"><span className="quick-icon"><Headphones size={19} /></span><span><span className="quick-label">التلاوة</span><span className="quick-meta">استمع بخشوع</span></span></Link>
      <Link href="/search" className="quick-card" data-testid="card-quick-search"><span className="quick-icon"><Search size={19} /></span><span><span className="quick-label">ابحث في القرآن</span><span className="quick-meta">كلمة أو موضوع</span></span></Link>
      <Link href="/favorites" className="quick-card" data-testid="card-quick-favorites"><span className="quick-icon"><Heart size={19} /></span><span><span className="quick-label">آياتي المحفوظة</span><span className="quick-meta">عد إليها لاحقًا</span></span></Link>
    </section>
    <section>
      <div className="section-head"><div><div className="eyebrow">من حيث توقفت</div><h2 className="section-title">قراءة اليوم</h2></div></div>
      {lastSurah ? <div className="surface continue-card" data-testid="card-continue-reading">
        <div><div className="surah-sub">السورة {lastSurah.number} · الآية {prefs.lastReading?.ayah || 1}</div><div className="surah-title">{lastSurah.name}</div><div className="surah-sub">{lastSurah.englishNameTranslation} · {lastSurah.numberOfAyahs} آية</div></div>
        <div className="continue-progress"><div className="surah-sub">تقدمك في السورة</div><div className="progress-track"><div className="progress-fill" style={{ width: `${Math.min(100, ((prefs.lastReading?.ayah || 1) / lastSurah.numberOfAyahs) * 100)}%` }} /></div></div>
        <Link href={`/mushaf/${lastSurah.number}`} className="secondary-btn" data-testid="button-continue-reading">متابعة <ChevronLeft size={16} /></Link>
      </div> : <div className="surface empty-state" data-testid="empty-reading"><div className="empty-icon"><BookMarked size={22} /></div><div>لم تبدأ رحلتك بعد</div><small>اختر سورة لتظهر هنا آخر قراءة لك.</small></div>}
    </section>
    <section>
      <div className="section-head"><div><div className="eyebrow">اختياراتك الأخيرة</div><h2 className="section-title">السور التي زرتها</h2></div><Link className="text-link" href="/mushaf/index" data-testid="link-all-surahs">كل السور <ChevronLeft size={13} style={{ verticalAlign: 'middle' }} /></Link></div>
      {isLoading ? <div className="loading-grid">{[1, 2, 3].map((item) => <div className="skeleton loading-item" key={item} />)}</div> : isError ? <ErrorNotice retry={refetch} /> : recent.length ? <div className="recent-grid">{recent.slice(0, 3).map((surah) => <Link key={surah.number} href={`/mushaf/${surah.number}`} className="surface recent-card" data-testid={`card-recent-surah-${surah.number}`}><span className="surah-number">{surah.number}</span><span className="surah-title">{surah.name}</span><span className="surah-sub">{surah.numberOfAyahs} آية · {surah.revelationType === 'Meccan' ? 'مكية' : 'مدنية'}</span></Link>)}</div> : <div className="surface empty-state" data-testid="empty-recent"><div className="empty-icon"><Sparkles size={22} /></div><div>ستظهر السور هنا بعد أول زيارة</div></div>}
    </section>
  </div>;
}

function MushafIndex() {
  const { data: surahs, isLoading, isError, refetch } = useSurahs();
  const [filter, setFilter] = useState<'all' | 'meccan' | 'medinan'>('all');
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => (surahs || []).filter((s) => {
    const region = filter === 'all' || (filter === 'meccan' ? s.revelationType === 'Meccan' : s.revelationType !== 'Meccan');
    return region && (s.name.includes(query) || s.englishName.toLowerCase().includes(query.toLowerCase()) || String(s.number).includes(query));
  }), [surahs, filter, query]);
  return <div className="page-wrap">
    <div className="eyebrow">المصحف الشريف</div><h1 className="page-heading">كل السور، قريبة منك.</h1><p className="page-lead">تصفح سور القرآن الكريم بالرسم العثماني، واقرأ بالوتيرة التي تناسبك.</p>
    <div className="toolbar"><label className="search-box"><Search size={17} color="hsl(var(--muted-foreground))" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث باسم السورة أو رقمها" aria-label="ابحث في السور" data-testid="input-surah-filter" /></label><div className="filters">{[['all', 'الكل'], ['meccan', 'مكية'], ['medinan', 'مدنية']].map(([value, label]) => <button type="button" key={value} onClick={() => setFilter(value as typeof filter)} className={`filter-btn ${filter === value ? 'active' : ''}`} data-testid={`button-filter-${value}`}>{label}</button>)}</div></div>
    {isLoading ? <div className="loading-grid">{Array.from({ length: 9 }, (_, i) => <div className="skeleton loading-item" key={i} />)}</div> : isError ? <ErrorNotice retry={refetch} /> : filtered.length ? <div className="surah-list">{filtered.map((surah) => <Link href={`/mushaf/${surah.number}`} key={surah.number} className="surface surah-card" data-testid={`link-surah-${surah.number}`}><span className="surah-number">{surah.number}</span><span><h3>{surah.name}</h3><p>{surah.englishName} · {surah.numberOfAyahs} آية · {surah.revelationType === 'Meccan' ? 'مكية' : 'مدنية'}</p></span><ChevronLeft size={16} color="hsl(var(--muted-foreground))" style={{ marginInlineStart: 'auto' }} /></Link>)}</div> : <div className="empty-state"><div className="empty-icon"><Search size={22} /></div><div>لا توجد سورة بهذا الاسم</div><small>جرّب البحث برقم السورة أو اكتب اسمًا أقصر.</small></div>}
  </div>;
}

function MushafAyahMenu({
  ayah,
  saved,
  playing,
  onPlay,
  onFavorite,
  onCopy,
  onShare,
  onTafsir,
}: {
  ayah: PageAyah;
  saved: boolean;
  playing: boolean;
  onPlay: () => void;
  onFavorite: () => void;
  onCopy: () => void;
  onShare: () => void;
  onTafsir: () => void;
}) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const flash = (message: string) => {
    setFeedback(message);
    window.setTimeout(() => setFeedback(null), 1600);
  };
  return <div className="ayah-action-menu" role="toolbar" aria-label={`خيارات الآية ${ayah.numberInSurah}`} onClick={(event) => event.stopPropagation()}>
    <button type="button" className="ayah-action" onClick={onPlay} data-testid={`button-play-ayah-${ayah.surah.number}-${ayah.numberInSurah}`}><span className="ayah-action-icon">{playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}</span>{playing ? 'إيقاف التلاوة' : 'تشغيل التلاوة'}</button>
    <button type="button" className={`ayah-action ${saved ? 'saved' : ''}`} onClick={onFavorite} data-testid={`button-favorite-ayah-${ayah.surah.number}-${ayah.numberInSurah}`}><Heart size={14} fill={saved ? 'currentColor' : 'none'} />{saved ? 'في المفضلة' : 'حفظ'}</button>
    <button type="button" className="ayah-action" onClick={onCopy} data-testid={`button-copy-ayah-${ayah.surah.number}-${ayah.numberInSurah}`}><Copy size={14} />نسخ</button>
    <button type="button" className="ayah-action" onClick={onShare} data-testid={`button-share-ayah-${ayah.surah.number}-${ayah.numberInSurah}`}><Share2 size={14} />مشاركة</button>
    <button type="button" className="ayah-action" onClick={onTafsir} data-testid={`button-tafsir-ayah-${ayah.surah.number}-${ayah.numberInSurah}`}><BookOpen size={14} />التفسير</button>
    {feedback && <span className="verse-feedback" role="status">{feedback}</span>}
  </div>;
}

function MushafReader() {
  const params = useParams<{ surahId: string }>();
  const routeSurahId = params.surahId && params.surahId !== 'index' ? Number(params.surahId) : null;
  const { prefs, setPrefs, favorites, setFavorites } = useAppState();
  const [page, setPage] = useState(() => Math.min(604, Math.max(1, prefs.lastPage || 1)));
  const [pageDraft, setPageDraft] = useState(String(page));
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [selectedSurah, setSelectedSurah] = useState(routeSurahId || prefs.lastReading?.surahId || 1);
  const [selectedAyah, setSelectedAyah] = useState(routeSurahId === prefs.lastReading?.surahId ? (prefs.lastReading?.ayah || 1) : 1);
  const [surahJumpId, setSurahJumpId] = useState<number | null>(routeSurahId);
  const [juzJumpId, setJuzJumpId] = useState<number | null>(null);
  const [pendingAyah, setPendingAyah] = useState<number | null>(
    routeSurahId === prefs.lastReading?.surahId ? (prefs.lastReading?.ayah || 1) : null,
  );
  const [tafsirNumber, setTafsirNumber] = useState<number | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const { data: pageData, isLoading, isError, refetch } = useQuranPage(page);
  const { data: surahs, isLoading: surahsLoading } = useSurahs();
  const { data: jumpSurah } = useSurah(surahJumpId);
  const { data: jumpJuz } = useJuz(juzJumpId);
  const { data: tafsir, isLoading: tafsirLoading } = useTafsir(tafsirNumber);

  const goToPage = (nextPage: number) => {
    const safePage = Math.min(604, Math.max(1, Math.round(nextPage)));
    setPage(safePage);
    setPageDraft(String(safePage));
    setActiveKey(null);
    setTafsirNumber(null);
  };

  useEffect(() => {
    setPrefs((previous) => previous.lastPage === page ? previous : { ...previous, lastPage: page });
    setPageDraft(String(page));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [page, setPrefs]);

  useEffect(() => {
    if (!jumpSurah?.ayahs[0]) return;
    goToPage(jumpSurah.ayahs[0].page);
    setPendingAyah(pendingAyah || null);
    setSurahJumpId(null);
  }, [jumpSurah]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!jumpJuz?.ayahs[0]) return;
    goToPage(jumpJuz.ayahs[0].page);
    setJuzJumpId(null);
  }, [jumpJuz]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pageData || pageData.number !== page || pendingAyah === null) return;
    const target = pageData.ayahs.find((ayah) => ayah.surah.number === selectedSurah && ayah.numberInSurah === pendingAyah);
    if (target) {
      setActiveKey(`${target.surah.number}-${target.numberInSurah}`);
      setPrefs((previous) => ({ ...previous, lastReading: { surahId: target.surah.number, ayah: target.numberInSurah }, lastPage: page }));
    }
    setPendingAyah(null);
  }, [pageData, pendingAyah, selectedSurah, page, setPrefs]);

  useEffect(() => {
    if (!pageData) return;
    const firstAyah = pageData.ayahs[0];
    if (firstAyah) {
      setPrefs((previous) => ({ ...previous, recentSurahs: [firstAyah.surah.number, ...previous.recentSurahs.filter((item) => item !== firstAyah.surah.number)].slice(0, 6) }));
    }
  }, [pageData, setPrefs]);

  const toggleFavorite = (ayah: PageAyah) => {
    const key = `${ayah.surah.number}-${ayah.numberInSurah}`;
    setFavorites((previous) => previous.some((item) => item.key === key) ? previous.filter((item) => item.key !== key) : [...previous, { key, surahId: ayah.surah.number, surahName: ayah.surah.name, ayahNumber: ayah.numberInSurah, text: ayah.text }]);
  };

  const savePosition = (ayah: PageAyah) => {
    setPrefs((previous) => ({ ...previous, lastReading: { surahId: ayah.surah.number, ayah: ayah.numberInSurah }, lastPage: page }));
    setActiveKey(`${ayah.surah.number}-${ayah.numberInSurah}`);
  };

  const copyAyah = async (ayah: PageAyah) => {
    try { await copyText(ayah.text); } catch { /* the inline menu remains available if clipboard permissions are denied */ }
  };

  const shareAyah = async (ayah: PageAyah) => {
    try {
      if (navigator.share) await navigator.share({ title: `سورة ${ayah.surah.name} · الآية ${ayah.numberInSurah}`, text: ayah.text });
      else await copyText(ayah.text);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  };

  const playAyah = (ayah: PageAyah) => {
    const audio = audioRef.current;
    const key = `${ayah.surah.number}-${ayah.numberInSurah}`;
    if (!audio) return;
    if (playingKey === key) {
      audio.pause();
      setPlayingKey(null);
      return;
    }
    audio.src = audioUrl(prefs.reciter, ayah.surah.number, ayah.numberInSurah);
    audio.load();
    audio.play().then(() => setPlayingKey(key)).catch(() => setPlayingKey(null));
  };

  const submitPage = (event: FormEvent) => {
    event.preventDefault();
    const nextPage = Number(pageDraft);
    if (Number.isFinite(nextPage)) goToPage(nextPage);
  };
  const submitSurah = (event: FormEvent) => {
    event.preventDefault();
    setPendingAyah(selectedAyah > 0 ? selectedAyah : null);
    setSurahJumpId(selectedSurah);
  };
  const submitJuz = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(new FormData(event.currentTarget as HTMLFormElement).get('juz'));
    if (value >= 1 && value <= 30) setJuzJumpId(value);
  };

  if (isLoading) return <div className="page-wrap"><div className="skeleton" style={{ height: 96, marginBottom: 18 }} /><div className="mushaf-page skeleton" style={{ height: 620 }} /></div>;
  if (isError || !pageData) return <div className="page-wrap"><ErrorNotice retry={refetch} /></div>;

  const pageSections = pageData.ayahs.reduce<Array<{ surah: Surah; ayahs: PageAyah[] }>>((sections, ayah) => {
    const current = sections[sections.length - 1];
    if (current?.surah.number === ayah.surah.number) current.ayahs.push(ayah);
    else sections.push({ surah: ayah.surah, ayahs: [ayah] });
    return sections;
  }, []);
  const activeAyah = pageData.ayahs.find((ayah) => `${ayah.surah.number}-${ayah.numberInSurah}` === activeKey) || null;
  const tafsirText = tafsirNumber && tafsir?.number === tafsirNumber ? tafsir.text : null;

  return <div className="page-wrap">
    <div className="mushaf-heading">
      <div><div className="eyebrow">المصحف الشريف</div><h1 className="page-heading">صفحات تتلوها بهدوء.</h1><p className="page-lead">قراءة متتابعة بالرسم العثماني، من صفحة إلى صفحة.</p></div>
      <Link href="/mushaf/index" className="secondary-btn index-btn" data-testid="button-back-to-surahs"><BookOpen size={15} />فهرس السور</Link>
    </div>
    <div className="mushaf-jump-panel">
      <form className="mushaf-jump-form page-jump-form" onSubmit={submitPage}>
        <label htmlFor="mushaf-page">رقم الصفحة</label>
        <input id="mushaf-page" inputMode="numeric" min="1" max="604" value={pageDraft} onChange={(event) => setPageDraft(event.target.value.replace(/\D/g, ''))} data-testid="input-mushaf-page" />
        <button type="submit" className="secondary-btn" data-testid="button-jump-page">انتقال</button>
      </form>
      <form className="mushaf-jump-form" onSubmit={submitSurah}>
        <label htmlFor="mushaf-surah">السورة</label>
        <select id="mushaf-surah" value={selectedSurah} onChange={(event) => setSelectedSurah(Number(event.target.value))} disabled={surahsLoading} data-testid="select-mushaf-surah">
          {(surahs || []).map((surahItem) => <option key={surahItem.number} value={surahItem.number}>{surahItem.number}. {surahItem.name}</option>)}
        </select>
        <input aria-label="رقم الآية" inputMode="numeric" min="1" value={selectedAyah} onChange={(event) => setSelectedAyah(Number(event.target.value) || 1)} data-testid="input-mushaf-ayah" />
        <button type="submit" className="secondary-btn" data-testid="button-jump-surah-ayah">انتقال</button>
      </form>
      <form className="mushaf-jump-form" onSubmit={submitJuz}>
        <label htmlFor="mushaf-juz">الجزء</label>
        <select id="mushaf-juz" name="juz" defaultValue="" data-testid="select-mushaf-juz">
          <option value="" disabled>اختر الجزء</option>
          {Array.from({ length: 30 }, (_, index) => <option key={index + 1} value={index + 1}>الجزء {index + 1}</option>)}
        </select>
        <button type="submit" className="secondary-btn" data-testid="button-jump-juz">انتقال</button>
      </form>
    </div>
    <div className="mushaf-page-turner" aria-label="تقليب صفحات المصحف">
      <button type="button" className="secondary-btn" disabled={page <= 1} onClick={() => goToPage(page - 1)} data-testid="button-mushaf-previous-page"><ArrowRight size={16} />الصفحة السابقة</button>
      <span>صفحة <strong>{page}</strong> من 604</span>
      <button type="button" className="secondary-btn" disabled={page >= 604} onClick={() => goToPage(page + 1)} data-testid="button-mushaf-next-page">الصفحة التالية<ArrowLeft size={16} /></button>
    </div>
    <article className="mushaf-page" data-testid={`reader-page-${page}`}>
      <header className="mushaf-page-header"><span>الجزء {pageData.ayahs[0]?.juz || '—'}</span><span className="mushaf-page-number">{page}</span><span>آيات القرآن</span></header>
      {pageSections.map(({ surah: pageSurah, ayahs }) => <section className="mushaf-surah-block" key={pageSurah.number}>
        <div className="mushaf-surah-heading"><span>سورة</span><h2>{pageSurah.name}</h2><span>{pageSurah.revelationType === 'Meccan' ? 'مكية' : 'مدنية'}</span></div>
        <div className="mushaf-text" lang="ar">
          {ayahs.map((ayah) => {
            const key = `${ayah.surah.number}-${ayah.numberInSurah}`;
            const selected = activeKey === key;
            return <span key={ayah.number} id={`mushaf-ayah-${key}`} className={`mushaf-ayah ${selected ? 'selected' : ''}`} role="button" tabIndex={0} onClick={() => savePosition(ayah)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') savePosition(ayah); }} data-testid={`verse-${ayah.surah.number}-${ayah.numberInSurah}`}>
              {ayah.text} <span className="ayah-marker" aria-label={`الآية ${ayah.numberInSurah}`}>{new Intl.NumberFormat('ar').format(ayah.numberInSurah)}</span>{' '}
            </span>;
          })}
        </div>
      </section>)}
      {activeAyah && <MushafAyahMenu ayah={activeAyah} saved={favorites.some((item) => item.key === activeKey)} playing={playingKey === activeKey} onPlay={() => playAyah(activeAyah)} onFavorite={() => toggleFavorite(activeAyah)} onCopy={() => copyAyah(activeAyah)} onShare={() => shareAyah(activeAyah)} onTafsir={() => setTafsirNumber(activeAyah.number)} />}
      {tafsirNumber && activeAyah?.number === tafsirNumber && <div className="mushaf-tafsir" role="status"><div className="mushaf-tafsir-head"><strong>التفسير الميسر</strong><button type="button" className="icon-btn" aria-label="إغلاق التفسير" title="إغلاق التفسير" onClick={() => setTafsirNumber(null)}><X size={15} /></button></div>{tafsirLoading ? <div className="skeleton tafsir-loading" /> : <p>{tafsirText || 'تعذر تحميل التفسير الآن.'}</p>}<small>المصدر: AlQuran.cloud</small></div>}
      <div className="mushaf-page-footer"><span>نص عثماني من مصدر موثوق</span><span>{page}</span></div>
    </article>
    <div className="mushaf-page-turner bottom" aria-label="تقليب صفحات المصحف">
      <button type="button" className="secondary-btn" disabled={page <= 1} onClick={() => goToPage(page - 1)} data-testid="button-mushaf-previous-page-bottom"><ArrowRight size={16} />الصفحة السابقة</button>
      <span>اضغط على آية لخياراتها</span>
      <button type="button" className="secondary-btn" disabled={page >= 604} onClick={() => goToPage(page + 1)} data-testid="button-mushaf-next-page-bottom">الصفحة التالية<ArrowLeft size={16} /></button>
    </div>
    <audio ref={audioRef} onEnded={() => setPlayingKey(null)} onPause={() => setPlayingKey(null)} aria-label="تلاوة الآية" />
  </div>;
}

function SearchPage() {
  const [value, setValue] = useState('');
  const [submitted, setSubmitted] = useState('');
  const { data, isLoading, isError } = useQuranSearch(submitted);
  const submit = (event: FormEvent) => { event.preventDefault(); setSubmitted(value.trim()); };
  return <div className="page-wrap">
    <div className="eyebrow">بحث موثوق</div><h1 className="page-heading">ابحث عن آية تلامس قلبك.</h1><p className="page-lead">اكتب كلمة أو عبارة قصيرة للبحث في النص العثماني من مصدر القرآن الكريم.</p>
    <form className="toolbar" onSubmit={submit}><label className="search-box"><Search size={18} color="hsl(var(--muted-foreground))" /><input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="مثال: الصبر، الرحمة، النور" aria-label="عبارة البحث" data-testid="input-quran-search" /></label><button type="submit" className="primary-btn" disabled={value.trim().length < 2} data-testid="button-submit-search"><Search size={17} />بحث</button></form>
    {!submitted ? <div className="empty-state" style={{ marginTop: 35 }} data-testid="empty-search"><div className="empty-icon"><Search size={22} /></div><div>ابدأ بكلمة من القرآن</div><small>ستظهر النتائج مع اسم السورة ورقم الآية.</small></div> : isLoading ? <div className="search-results">{[1, 2, 3].map((i) => <div className="surface skeleton" style={{ height: 145 }} key={i} />)}</div> : isError ? <ErrorNotice /> : data?.matches.length ? <div className="search-results" data-testid="search-results"><div className="surah-sub">{data.count} نتيجة بحث</div>{data.matches.map((result) => <Link href={`/mushaf/${result.surah.number}`} className="surface result-card" key={`${result.surah.number}-${result.numberInSurah}`} data-testid={`result-${result.surah.number}-${result.numberInSurah}`}><div className="result-top"><span>سورة {result.surah.name}</span><span>الآية {result.numberInSurah}</span></div><p className="result-text">{result.text}</p><div style={{ display: 'flex', justifyContent: 'end', marginTop: 10 }}><ChevronLeft size={16} color="hsl(var(--primary))" /></div></Link>)}</div> : <div className="empty-state" style={{ marginTop: 25 }} data-testid="empty-search-results"><div className="empty-icon"><X size={22} /></div><div>لم نجد نتيجة مطابقة</div><small>جرّب كلمة أخرى أو اكتب جزءًا أقصر من العبارة.</small></div>}
  </div>;
}

function RecitationPage() {
  const { prefs, setPrefs } = useAppState();
  const { data: surahs, isLoading: surahsLoading, isError: surahsError } = useSurahs();
  const [selected, setSelected] = useState(prefs.lastReading?.surahId || 1);
  const [ayahIndex, setAyahIndex] = useState(Math.max(0, (prefs.lastReading?.ayah || 1) - 1));
  const [repeat, setRepeat] = useState<'off' | 'ayah' | 'surah'>('off');
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement>(null);
  const { data: surah } = useSurah(selected);
  const currentAyah = surah?.ayahs[ayahIndex];
  useEffect(() => { setAyahIndex(0); setPlaying(false); setProgress(0); }, [selected]);
  useEffect(() => { if (audioRef.current && currentAyah) { audioRef.current.src = audioUrl(prefs.reciter, selected, currentAyah.numberInSurah); audioRef.current.load(); } }, [currentAyah, prefs.reciter, selected]);
  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !currentAyah) return;
    if (playing) { audio.pause(); setPlaying(false); } else { audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); }
  };
  const onEnded = () => {
    if (repeat === 'ayah') { if (audioRef.current) { audioRef.current.currentTime = 0; audioRef.current.play(); } return; }
    if (surah && ayahIndex < surah.ayahs.length - 1) { setAyahIndex((i) => i + 1); setTimeout(() => audioRef.current?.play().then(() => setPlaying(true)), 80); }
    else if (repeat === 'surah') { setAyahIndex(0); setTimeout(() => audioRef.current?.play().then(() => setPlaying(true)), 80); }
    else setPlaying(false);
  };
  const currentSurah = surahs?.find((item) => item.number === selected);
  return <div className="page-wrap">
    <div className="eyebrow">صوت الآيات</div><h1 className="page-heading">استمع بحضور القلب.</h1><p className="page-lead">اختر القارئ والسورة، واترك التلاوة ترافق وقتك بهدوء.</p>
    <div className="recitation-layout" style={{ marginTop: 28 }}>
      <section className="surface player-card">
        <div><div className="eyebrow">التلاوة الآن</div><div className="player-meta">{RECITERS.find((r) => r.id === prefs.reciter)?.name}</div><div className="player-surah">{currentSurah?.name || 'جاري التحميل'}</div><div className="player-ayah">{currentAyah ? `الآية ${currentAyah.numberInSurah}` : 'اختر سورة للبدء'}</div></div>
        <div><div className="player-progress"><div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }} /></div><div className="player-time"><span>يُشغّل الآن</span><span>{Math.round(progress)}%</span></div></div><div className="player-controls"><button type="button" className="circle-btn" aria-label="الآية السابقة" onClick={() => setAyahIndex((i) => Math.max(0, i - 1))} data-testid="button-audio-previous"><ChevronRight size={19} /></button><button type="button" className="play-button" aria-label={playing ? 'إيقاف التلاوة' : 'تشغيل التلاوة'} onClick={togglePlay} data-testid="button-audio-play">{playing ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" />}</button><button type="button" className="circle-btn" aria-label="الآية التالية" onClick={() => setAyahIndex((i) => Math.min((surah?.ayahs.length || 1) - 1, i + 1))} data-testid="button-audio-next"><ChevronLeft size={19} /></button></div></div>
        <audio ref={audioRef} onEnded={onEnded} onTimeUpdate={(e) => setProgress(e.currentTarget.duration ? (e.currentTarget.currentTime / e.currentTarget.duration) * 100 : 0)} onPause={() => setPlaying(false)} aria-label="مشغل التلاوة" />
      </section>
      <section className="surface player-side">
        {surahsError && <ErrorNotice />}
        <div className="form-group"><label className="field-label" htmlFor="reciter-select">القارئ</label><select id="reciter-select" className="select-field" value={prefs.reciter} onChange={(e) => setPrefs((p) => ({ ...p, reciter: e.target.value }))} data-testid="select-reciter">{RECITERS.map((reciter) => <option key={reciter.id} value={reciter.id}>{reciter.name} · {reciter.style}</option>)}</select></div>
        <div className="form-group"><label className="field-label" htmlFor="surah-select">السورة</label><select id="surah-select" className="select-field" value={selected} onChange={(e) => setSelected(Number(e.target.value))} disabled={surahsLoading} data-testid="select-recitation-surah">{(surahs || []).map((item) => <option key={item.number} value={item.number}>{item.number}. {item.name}</option>)}</select></div>
        <div className="form-group"><span className="field-label">التكرار</span><div className="repeat-row">{[['off', 'بدون'], ['ayah', 'الآية'], ['surah', 'السورة']].map(([value, label]) => <button type="button" key={value} className={`repeat-option ${repeat === value ? 'active' : ''}`} onClick={() => setRepeat(value as typeof repeat)} data-testid={`button-repeat-${value}`}>{label}</button>)}</div></div>
        <div className="recitation-note"><Volume2 size={15} style={{ verticalAlign: 'middle', marginInlineEnd: 5 }} /> الصوت من EveryAyah، ويحتاج إلى اتصال بالإنترنت. ستنتقل التلاوة آليًا بين الآيات.</div>
      </section>
    </div>
  </div>;
}

function FavoritesPage() {
  const { favorites, setFavorites } = useAppState();
  return <div className="page-wrap">
    <div className="eyebrow">محفوظاتك</div><h1 className="page-heading">آيات قريبة من القلب.</h1><p className="page-lead">كل ما تحفظه يبقى على هذا الجهاز، لتعود إليه حين تحتاج.</p>
    <div style={{ marginTop: 28 }}>{favorites.length ? <div className="search-results">{favorites.map((favorite) => <div className="surface result-card" key={favorite.key} data-testid={`favorite-${favorite.key}`}><div className="result-top"><Link href={`/mushaf/${favorite.surahId}`} className="text-link" data-testid={`link-favorite-${favorite.key}`}>سورة {favorite.surahName} · الآية {favorite.ayahNumber}</Link><button type="button" className="verse-tool saved" aria-label="حذف الآية" title="حذف الآية" onClick={() => setFavorites((previous) => previous.filter((item) => item.key !== favorite.key))} data-testid={`button-delete-favorite-${favorite.key}`}><X size={16} /></button></div><p className="result-text">{favorite.text}</p></div>)}</div> : <div className="empty-state" data-testid="empty-favorites"><div className="empty-icon"><Heart size={22} /></div><div>لم تحفظ أي آية بعد</div><small>اضغط علامة القلب بجانب أي آية لتظهر هنا.</small><div style={{ marginTop: 18 }}><Link href="/mushaf" className="primary-btn" data-testid="button-browse-for-favorites"><BookOpen size={16} />تصفح المصحف</Link></div></div>}</div>
  </div>;
}

function SettingsPage() {
  const { prefs, setPrefs } = useAppState();
  const [saved, setSaved] = useState(false);
  const save = (next: Preferences) => { setPrefs(next); setSaved(true); setTimeout(() => setSaved(false), 1500); };
  return <div className="page-wrap">
    <div className="eyebrow">مساحتي</div><h1 className="page-heading">إعدادات القراءة.</h1><p className="page-lead">اجعل آيات القرآن أقرب إلى طريقتك، مرة واحدة فقط.</p>
    <div className="settings-grid" style={{ marginTop: 28 }}>
      <section className="surface settings-card"><h2>المظهر والقراءة</h2>
        <div className="setting-row"><div><div className="setting-name">الوضع الليلي</div><div className="setting-description">ألوان مريحة للعين في المساء</div></div><button type="button" className={`switch ${prefs.theme === 'dark' ? 'on' : ''}`} onClick={() => save({ ...prefs, theme: prefs.theme === 'dark' ? 'light' : 'dark' })} aria-label="تبديل الوضع الليلي" data-testid="switch-dark-mode" /></div>
        <div className="setting-row"><div><div className="setting-name">حجم الخط</div><div className="setting-description">اضبطه كما تحب أثناء القراءة</div></div><div className="segmented"><button type="button" className="segment" onClick={() => save({ ...prefs, fontSize: Math.max(1.5, +(prefs.fontSize - .15).toFixed(2)) })} data-testid="button-settings-font-decrease">أصغر</button><button type="button" className="segment active" data-testid="text-current-font-size">{Math.round(prefs.fontSize * 10)}%</button><button type="button" className="segment" onClick={() => save({ ...prefs, fontSize: Math.min(3, +(prefs.fontSize + .15).toFixed(2)) })} data-testid="button-settings-font-increase">أكبر</button></div></div>
        <div className="setting-row"><div><div className="setting-name">طريقة العرض</div><div className="setting-description">صفحات متتابعة تشبه المصحف الورقي</div></div><span className="setting-fixed">صفحات</span></div>
      </section>
      <section className="surface settings-card"><h2>التلاوة</h2>
        <div className="setting-row" style={{ display: 'block', padding: '15px 0' }}><label className="field-label" htmlFor="default-reciter">القارئ الافتراضي</label><select id="default-reciter" className="select-field" value={prefs.reciter} onChange={(e) => save({ ...prefs, reciter: e.target.value })} data-testid="select-default-reciter">{RECITERS.map((reciter) => <option key={reciter.id} value={reciter.id}>{reciter.name}</option>)}</select></div>
        <div className="setting-row"><div><div className="setting-name">حفظ موضع القراءة</div><div className="setting-description">{prefs.lastReading ? 'آخر موضع محفوظ جاهز للمتابعة' : 'سيظهر بعد حفظ أول آية'}</div></div>{prefs.lastReading ? <Check size={18} color="hsl(var(--primary))" /> : <BookMarked size={18} color="hsl(var(--muted-foreground))" />}</div>
        <div className="setting-row"><div><div className="setting-name">التنزيل للاستخدام دون شبكة</div><div className="setting-description">قريبًا، مع الحفاظ على مصدر موثوق</div></div><Download size={18} color="hsl(var(--muted-foreground))" /></div>
      </section>
      <section className="surface settings-card full"><div className="about-mark brand-mark" aria-hidden="true">آ</div><h2>عن آيات القرآن</h2><p className="about-copy">مساحة قراءة شخصية هادئة، صُممت لتجعل فتح المصحف عادة يومية بسيطة. نص القرآن الكريم بالرسم العثماني يصل مباشرة من AlQuran.cloud، والتلاوات الصوتية من EveryAyah.</p><div className="data-source">alquran.cloud/v1 · everyayah.com</div></section>
    </div>
    {saved && <div style={{ position: 'fixed', bottom: 92, insetInlineStart: '50%', transform: 'translateX(-50%)', background: 'hsl(var(--primary))', color: 'hsl(var(--primary-foreground))', padding: '10px 17px', borderRadius: 12, fontSize: 12 }} data-testid="status-settings-saved">تم حفظ الإعداد</div>}
  </div>;
}

function AppRouter() {
  return <Shell><Switch>
    <Route path="/" component={Home} />
    <Route path="/mushaf/index" component={MushafIndex} />
    <Route path="/mushaf" component={MushafReader} />
    <Route path="/mushaf/:surahId" component={MushafReader} />
    <Route path="/search" component={SearchPage} />
    <Route path="/recitation" component={RecitationPage} />
    <Route path="/favorites" component={FavoritesPage} />
    <Route path="/settings" component={SettingsPage} />
    <Route component={() => <div className="page-wrap"><div className="empty-state"><div className="empty-icon"><CircleHelp size={22} /></div><div>هذه الصفحة غير موجودة</div><Link href="/" className="primary-btn" style={{ marginTop: 18 }} data-testid="button-back-home">العودة للرئيسية</Link></div></div>} />
  </Switch></Shell>;
}

function App() {
  const [prefs, setPrefs] = useState<Preferences>(() => readStorage(STORAGE.prefs, defaultPrefs));
  const [favorites, setFavorites] = useState<Favorite[]>(() => readList<Favorite>(STORAGE.favorites));
  useEffect(() => { localStorage.setItem(STORAGE.prefs, JSON.stringify(prefs)); document.documentElement.classList.toggle('dark', prefs.theme === 'dark'); document.documentElement.style.setProperty('--reading-size', `${prefs.fontSize}rem`); }, [prefs]);
  useEffect(() => { localStorage.setItem(STORAGE.favorites, JSON.stringify(favorites)); }, [favorites]);
  const context = useMemo(() => ({ prefs, setPrefs, favorites, setFavorites }), [prefs, favorites]);
  return <QueryClientProvider client={queryClient}><AppContext.Provider value={context}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><ErrorBoundary><AppRouter /></ErrorBoundary></WouterRouter><Toaster /></TooltipProvider></AppContext.Provider></QueryClientProvider>;
}

export default App;