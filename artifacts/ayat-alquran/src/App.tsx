import { type FormEvent, type ReactNode, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { audioUrl, RECITERS, type Ayah, type Surah } from '@/lib/quran';
import { useQuranSearch, useSurah, useSurahs } from '@/hooks/use-quran';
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
  recentSurahs: number[];
};

const defaultPrefs: Preferences = {
  theme: 'light', fontSize: 2.05, displayMode: 'continuous',
  reciter: RECITERS[1].id, lastReading: null, recentSurahs: [],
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

function IconButton({ label, children, onClick, testId }: { label: string; children: ReactNode; onClick?: () => void; testId: string }) {
  return <button type="button" aria-label={label} title={label} data-testid={testId} className="icon-btn" onClick={onClick}>{children}</button>;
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
      <div className="section-head"><div><div className="eyebrow">اختياراتك الأخيرة</div><h2 className="section-title">السور التي زرتها</h2></div><Link className="text-link" href="/mushaf" data-testid="link-all-surahs">كل السور <ChevronLeft size={13} style={{ verticalAlign: 'middle' }} /></Link></div>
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

function VerseActions({ surah, ayah, saved, onFavorite, onSavePosition }: { surah: Surah; ayah: Ayah; saved: boolean; onFavorite: () => void; onSavePosition: () => void }) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const flash = (message: string) => {
    setFeedback(message);
    window.setTimeout(() => setFeedback(null), 1600);
  };
  const copy = async () => {
    try {
      await copyText(ayah.text);
      flash('تم نسخ الآية');
    } catch {
      flash('تعذر نسخ الآية');
    }
  };
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: `سورة ${surah.name} · الآية ${ayah.numberInSurah}`, text: ayah.text });
        flash('تمت مشاركة الآية');
      } else {
        await copy();
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      flash('تعذرت مشاركة الآية');
    }
  };
  return <div className="verse-meta"><span className="verse-badge">{ayah.numberInSurah}</span><div className="verse-tools">
    <button type="button" className={`verse-tool ${saved ? 'saved' : ''}`} aria-label={saved ? 'حذف من المفضلة' : 'حفظ في المفضلة'} title={saved ? 'حذف من المفضلة' : 'حفظ في المفضلة'} onClick={onFavorite} data-testid={`button-favorite-ayah-${surah.number}-${ayah.numberInSurah}`}><Heart size={16} fill={saved ? 'currentColor' : 'none'} /></button>
    <button type="button" className="verse-tool" aria-label="نسخ الآية" title="نسخ الآية" onClick={copy} data-testid={`button-copy-ayah-${surah.number}-${ayah.numberInSurah}`}><Copy size={15} /></button>
    <button type="button" className="verse-tool" aria-label="مشاركة الآية" title="مشاركة الآية" onClick={share} data-testid={`button-share-ayah-${surah.number}-${ayah.numberInSurah}`}><Share2 size={15} /></button>
    <button type="button" className="verse-tool" aria-label="حفظ موضع القراءة" title="حفظ موضع القراءة" onClick={onSavePosition} data-testid={`button-save-position-${surah.number}-${ayah.numberInSurah}`}><BookMarked size={15} /></button>
  </div>{feedback && <span className="verse-feedback" role="status">{feedback}</span>}</div>;
}

function MushafReader() {
  const params = useParams<{ surahId: string }>();
  const id = Number(params.surahId);
  const { data: surah, isLoading, isError, refetch } = useSurah(Number.isFinite(id) ? id : null);
  const { prefs, setPrefs, favorites, setFavorites } = useAppState();
  const [activeAyah, setActiveAyah] = useState<number | null>(
    prefs.lastReading?.surahId === id ? prefs.lastReading.ayah : null,
  );
  useEffect(() => {
    if (!surah) return;
    const savedAyah = prefs.lastReading?.surahId === surah.number ? prefs.lastReading.ayah : 1;
    setActiveAyah(Math.min(savedAyah, surah.numberOfAyahs));
    setPrefs((previous) => ({ ...previous, recentSurahs: [surah.number, ...previous.recentSurahs.filter((item) => item !== surah.number)].slice(0, 6) }));
  }, [surah, setPrefs]);
  const toggleFavorite = (ayah: Ayah) => {
    const key = `${surah?.number}-${ayah.numberInSurah}`;
    setFavorites((previous) => previous.some((item) => item.key === key) ? previous.filter((item) => item.key !== key) : [...previous, { key, surahId: surah!.number, surahName: surah!.name, ayahNumber: ayah.numberInSurah, text: ayah.text }]);
  };
  const savePosition = (ayah: Ayah) => { setPrefs((previous) => ({ ...previous, lastReading: { surahId: surah!.number, ayah: ayah.numberInSurah } })); setActiveAyah(ayah.numberInSurah); };
  const focusAyah = (ayahNumber: number) => {
    const currentSurah = surah;
    if (!currentSurah) return;
    const target = currentSurah.ayahs.find((ayah) => ayah.numberInSurah === ayahNumber);
    if (!target) return;
    savePosition(target);
    window.setTimeout(() => {
      document.getElementById(`verse-${currentSurah.number}-${target.numberInSurah}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 0);
  };
  if (isLoading) return <div className="page-wrap"><div className="skeleton" style={{ height: 110, marginBottom: 18 }} /><div className="surface"><div className="skeleton" style={{ height: 480 }} /></div></div>;
  if (isError || !surah) return <div className="page-wrap"><ErrorNotice retry={refetch} /></div>;
  const currentIndex = Math.max(0, (activeAyah || 1) - 1);
  const currentAyah = surah.ayahs[currentIndex];
  return <div className="page-wrap">
    <div className="reader-head">
      <div className="reader-nav"><Link href="/mushaf" className="secondary-btn index-btn" data-testid="button-back-to-surahs"><BookOpen size={15} />فهرس السور</Link><div className="surah-nav-buttons"><Link href={surah.number > 1 ? `/mushaf/${surah.number - 1}` : '/mushaf'} aria-label="السورة السابقة" title="السورة السابقة" className="icon-btn" data-testid="button-previous-surah"><ChevronRight size={19} /></Link><Link href={surah.number < 114 ? `/mushaf/${surah.number + 1}` : '/mushaf'} aria-label="السورة التالية" title="السورة التالية" className="icon-btn" data-testid="button-next-surah"><ChevronLeft size={19} /></Link></div></div>
      <div className="reader-title"><h1>{surah.name}</h1><p>{surah.number} · {surah.numberOfAyahs} آية · {surah.revelationType === 'Meccan' ? 'مكية' : 'مدنية'}</p></div>
      <div className="reader-actions"><IconButton label="تصغير الخط" testId="button-font-decrease" onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.max(1.5, +(p.fontSize - .15).toFixed(2)) }))}><span style={{ fontSize: 12 }}>أ</span></IconButton><IconButton label="تكبير الخط" testId="button-font-increase" onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.min(3, +(p.fontSize + .15).toFixed(2)) }))}><span style={{ fontSize: 20 }}>أ</span></IconButton></div>
    </div>
    <div className="reader-verse-nav" aria-label="التنقل بين الآيات">
      <button type="button" className="secondary-btn verse-nav-btn" disabled={currentIndex === 0} onClick={() => focusAyah(Math.max(1, currentIndex))} data-testid="button-previous-ayah"><ArrowRight size={15} />الآية السابقة</button>
      <span>الآية {currentAyah?.numberInSurah || 1} من {surah.numberOfAyahs}</span>
      <button type="button" className="secondary-btn verse-nav-btn" disabled={currentIndex === surah.ayahs.length - 1} onClick={() => focusAyah(Math.min(surah.numberOfAyahs, currentIndex + 2))} data-testid="button-next-ayah">الآية التالية<ArrowLeft size={15} /></button>
    </div>
    <article className={`surface verses-panel ${prefs.displayMode === 'cards' ? 'cards-mode' : ''}`} data-testid={`reader-surah-${surah.number}`}>
      {surah.ayahs.map((ayah) => {
        const saved = favorites.some((item) => item.key === `${surah.number}-${ayah.numberInSurah}`);
        return <div key={ayah.number} id={`verse-${surah.number}-${ayah.numberInSurah}`} className={`verse-row ${activeAyah === ayah.numberInSurah ? 'active' : ''}`} onClick={() => savePosition(ayah)} data-testid={`verse-${surah.number}-${ayah.numberInSurah}`}>
          <p className="verse-text">{ayah.text}</p>
          <VerseActions surah={surah} ayah={ayah} saved={saved} onFavorite={() => toggleFavorite(ayah)} onSavePosition={() => savePosition(ayah)} />
        </div>;
      })}
    </article>
    <div className="reader-footer"><Link href={surah.number > 1 ? `/mushaf/${surah.number - 1}` : '/mushaf'} className="secondary-btn" data-testid="button-reader-previous"><ArrowRight size={16} />السورة السابقة</Link><Link href={surah.number < 114 ? `/mushaf/${surah.number + 1}` : '/mushaf'} className="primary-btn" data-testid="button-reader-next">السورة التالية<ArrowLeft size={16} /></Link></div>
    <small style={{ display: 'block', textAlign: 'center', color: 'hsl(var(--muted-foreground))', marginTop: 20 }}>صفحة {surah.ayahs[0]?.page || currentIndex + 1} · احفظ موضعك من زر العلامة بجوار الآية</small>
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
        <div className="setting-row"><div><div className="setting-name">طريقة العرض</div><div className="setting-description">بطاقات منفصلة أو صفحة متصلة</div></div><div className="segmented"><button type="button" className={`segment ${prefs.displayMode === 'continuous' ? 'active' : ''}`} onClick={() => save({ ...prefs, displayMode: 'continuous' })} data-testid="button-display-continuous">متصل</button><button type="button" className={`segment ${prefs.displayMode === 'cards' ? 'active' : ''}`} onClick={() => save({ ...prefs, displayMode: 'cards' })} data-testid="button-display-cards">بطاقات</button></div></div>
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
    <Route path="/mushaf" component={MushafIndex} />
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