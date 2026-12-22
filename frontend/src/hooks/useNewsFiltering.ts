import { useMemo } from 'react'
import type { NewsItem } from '../services/api'

const MS_PER_DAY = 1000 * 60 * 60 * 24

function computeItemAge(item: NewsItem, nowMs: number): number {
  const date = item.publishedAt ?? item.fetchedAt
  if (!date) return Infinity
  return (nowMs - new Date(date).getTime()) / MS_PER_DAY
}

export function useNewsFiltering(
  allNews: NewsItem[],
  ageFilter: string | null,
  keywordFilter: string,
  keywordMode: 'AND' | 'OR',
  savedOnly = false,
) {
  const savedFiltered = useMemo(
    () => (savedOnly ? allNews.filter((item) => item.isSaved) : allNews),
    [allNews, savedOnly],
  )

  const ageFiltered = useMemo(() => {
    if (!ageFilter) return savedFiltered
    const nowMs = Date.now()
    const maxDays = Number(ageFilter)
    return savedFiltered.filter((item) => computeItemAge(item, nowMs) <= maxDays)
  }, [savedFiltered, ageFilter])

  const filtered = useMemo(() => {
    if (!keywordFilter) return ageFiltered
    const keywords = keywordFilter.split(/[,\s]+/).filter(Boolean).map((k) => k.toLowerCase())
    if (keywords.length === 0) return ageFiltered
    return ageFiltered.filter((item) => {
      const searchText = [item.title, item.summary || '', item.content || '', ...item.tags].join(' ').toLowerCase()
      return keywordMode === 'AND'
        ? keywords.every((k) => searchText.includes(k))
        : keywords.some((k) => searchText.includes(k))
    })
  }, [ageFiltered, keywordFilter, keywordMode])

  const itemAge = (item: NewsItem) => computeItemAge(item, Date.now())

  return { filtered, itemAge }
}
