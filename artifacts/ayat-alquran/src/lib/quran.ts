export type Surah = {
  number: number;
  name: string;
  englishName: string;
  englishNameTranslation: string;
  numberOfAyahs: number;
  revelationType: string;
};

export type Ayah = {
  number: number;
  text: string;
  numberInSurah: number;
  juz: number;
  page: number;
};

export type SurahDetail = Surah & { ayahs: Ayah[] };

export type PageAyah = Ayah & { surah: Surah };
export type QuranPage = { number: number; ayahs: PageAyah[] };
export type JuzDetail = { number: number; ayahs: PageAyah[] };
export type TafsirResult = { number: number; text: string };

export type SearchMatch = {
  number: number;
  numberInSurah: number;
  text: string;
  surah: Surah;
};

const API = 'https://api.alquran.cloud/v1';

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${API}${path}`);
  if (!response.ok) throw new Error('تعذر الاتصال بمصدر القرآن');
  const payload = await response.json() as { code: number; data: T };
  if (payload.code !== 200) throw new Error('لم تصل البيانات بشكل صحيح');
  return payload.data;
}

export function getSurahs() {
  return request<Surah[]>('/surah');
}

export function getSurah(id: number) {
  return request<SurahDetail>(`/surah/${id}/quran-uthmani`);
}

export function getPage(page: number) {
  return request<QuranPage>(`/page/${page}/quran-uthmani`);
}

export function getJuz(juz: number) {
  return request<JuzDetail>(`/juz/${juz}/quran-uthmani`);
}

export function getTafsir(ayahNumber: number) {
  return request<TafsirResult>(`/ayah/${ayahNumber}/ar.muyassar`);
}

export function searchQuran(keyword: string) {
  return request<{ count: number; matches: SearchMatch[] }>(`/search/${encodeURIComponent(keyword)}/all/quran-uthmani`);
}

export const RECITERS = [
  { id: 'Abdul_Basit_Murattal_192kbps', name: 'عبد الباسط عبد الصمد', style: 'مرتل' },
  { id: 'Alafasy_128kbps', name: 'مشاري راشد العفاسي', style: 'مرتل' },
  { id: 'MaherAlMuaiqly128kbps', name: 'ماهر المعيقلي', style: 'مرتل' },
  { id: 'Husary_128kbps', name: 'محمود خليل الحصري', style: 'مرتل' },
] as const;

export function audioUrl(reciter: string, surah: number, ayah: number) {
  return `https://everyayah.com/data/${reciter}/${String(surah).padStart(3, '0')}${String(ayah).padStart(3, '0')}.mp3`;
}