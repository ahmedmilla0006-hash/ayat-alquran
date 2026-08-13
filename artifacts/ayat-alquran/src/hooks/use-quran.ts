import { useQuery } from '@tanstack/react-query';
import { getJuz, getPage, getSurah, getSurahs, getTafsir, searchQuran } from '@/lib/quran';

export function useSurahs() {
  return useQuery({ queryKey: ['quran', 'surahs'], queryFn: getSurahs, staleTime: 1000 * 60 * 60 * 24 });
}

export function useSurah(id: number | null) {
  return useQuery({
    queryKey: ['quran', 'surah', id],
    queryFn: () => getSurah(id as number),
    enabled: Boolean(id),
    staleTime: 1000 * 60 * 60 * 24,
  });
}

export function useQuranPage(page: number) {
  return useQuery({
    queryKey: ['quran', 'page', page],
    queryFn: () => getPage(page),
    staleTime: 1000 * 60 * 60 * 24,
  });
}

export function useJuz(juz: number | null) {
  return useQuery({
    queryKey: ['quran', 'juz', juz],
    queryFn: () => getJuz(juz as number),
    enabled: Boolean(juz),
    staleTime: 1000 * 60 * 60 * 24,
  });
}

export function useTafsir(ayahNumber: number | null) {
  return useQuery({
    queryKey: ['quran', 'tafsir', ayahNumber],
    queryFn: () => getTafsir(ayahNumber as number),
    enabled: Boolean(ayahNumber),
    staleTime: 1000 * 60 * 60 * 24,
  });
}

export function useQuranSearch(keyword: string) {
  return useQuery({
    queryKey: ['quran', 'search', keyword],
    queryFn: () => searchQuran(keyword),
    enabled: keyword.trim().length > 1,
    staleTime: 1000 * 60 * 5,
  });
}