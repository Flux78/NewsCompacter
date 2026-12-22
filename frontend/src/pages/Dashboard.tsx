import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { api, type NewsItem, type Topic, type TopicGroup, type LlmConfig, type TagPref } from '../services/api'
import NewsCard from '../components/NewsCard'
import SpinnerButton from '../components/SpinnerButton'
import LoadingState from '../components/LoadingState'
import DashboardSidebar from '../components/DashboardSidebar'
import { showToast } from '../components/Toast'
import { useLoadOnMount } from '../useLoadOnMount'
import { useNewsFiltering } from '../hooks/useNewsFiltering'
import { useNewsGrouping, groupId } from '../hooks/useNewsGrouping'
import { useNavigate, useSearchParams } from 'react-router-dom'

export default function Dashboard(): JSX.Element {
  const [allNews, setAllNews] = useState<NewsItem[]>([])
  const [topics, setTopics] = useState<Topic[]>([])
  const [topicGroups, setTopicGroups] = useState<TopicGroup[]>([])
  const [tagPrefs, setTagPrefs] = useState<TagPref[]>([])
  const [newsLoadError, setNewsLoadError] = useState('')
  const [fetching, setFetching] = useState(false)
  const [enriching, setEnriching] = useState(false)
  const [fetchMsg, setFetchMsg] = useState('')
  const [activeGroup, setActiveGroup] = useState<string | null>(null)
  const [activeTopic, setActiveTopic] = useState<string | null>(null)
  const [llmConfig, setLlmConfig] = useState<LlmConfig | null>(null)
  const [showLlmWarning, setShowLlmWarning] = useState(true)
  const [visibleLimit, setVisibleLimit] = useState(50)
  const [lastSeen, setLastSeen] = useState<number>(0)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const ageFilter = searchParams.get('age')
  const keywordFilter = searchParams.get('keyword') || ''
  const keywordMode = (searchParams.get('kmode') || 'OR').toUpperCase() === 'AND' ? 'AND' : 'OR'
  const savedOnly = searchParams.get('saved') === '1'

  const { filtered: keywordFilteredNews } = useNewsFiltering(allNews, ageFilter, keywordFilter, keywordMode, savedOnly)

  const {
    importantTags,
    unimportantTags,
    importantTopics,
    sortedGroups,
    groupTopicMap,
    itemMatchesTopic,
    entries,
    OTHER_GROUP,
  } = useNewsGrouping(keywordFilteredNews, topics, topicGroups, tagPrefs)

  const topicNewsCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const group of sortedGroups) {
      const groupTopics = importantTopics.filter((t) => t.groupId === group.id)
      for (const topic of groupTopics) {
        counts.set(topic.name, 0)
      }
      const groupEntries = entries.find(([name]) => name === group.name)?.[1] ?? []
      for (const item of groupEntries) {
        for (const topic of groupTopics) {
          if (itemMatchesTopic(item, topic.name.toLowerCase())) {
            counts.set(topic.name, (counts.get(topic.name) ?? 0) + 1)
          }
        }
      }
    }
    return counts
  }, [sortedGroups, importantTopics, entries, itemMatchesTopic])

  const { loading, reload } = useLoadOnMount(async () => {
    const newsPromise = api.news.list()
      .then((items) => ({ items, error: '' }))
      .catch((error: unknown) => ({
        items: null as NewsItem[] | null,
        error: error instanceof Error ? error.message : 'Unbekannter Fehler',
      }))
    const [items, t, prefs, llm, tg] = await Promise.all([
      newsPromise,
      api.topics.list().catch(() => [] as Topic[]),
      api.tagPrefs.list().catch(() => [] as TagPref[]),
      api.llmConfig.get().catch(() => null),
      api.topicGroups.list().catch(() => [] as TopicGroup[]),
    ])
    if (items.error) {
      setNewsLoadError(items.error)
    } else {
      setAllNews(items.items ?? [])
      setNewsLoadError('')
    }
    setTopics(t)
    setTagPrefs(prefs)
    setLlmConfig(llm)
    setTopicGroups(tg)
  })

  useEffect(() => {
    const stored = localStorage.getItem('news_last_seen')
    setLastSeen(stored ? Number(stored) : 0)
    const saveLastSeen = () => {
      localStorage.setItem('news_last_seen', String(Date.now()))
    }
    window.addEventListener('beforeunload', saveLastSeen)
    return () => window.removeEventListener('beforeunload', saveLastSeen)
  }, [])

  useEffect(() => {
    const handler = () => reload()
    window.addEventListener('enrich-done', handler)
    window.addEventListener('fetch-done', handler)
    return () => {
      window.removeEventListener('enrich-done', handler)
      window.removeEventListener('fetch-done', handler)
    }
  }, [reload])

  const handleFetchNow = async () => {
    setFetching(true)
    setFetchMsg('')
    try {
      const res = await api.fetch.now()
      const parts: string[] = []
      if (res.fetched > 0) parts.push(`${res.fetched} Nachrichten geladen`)
      if (res.enriched > 0) parts.push(`${res.enriched} getaggt`)
      const msg = parts.length > 0 ? parts.join(', ') + '.' : 'Keine neuen Nachrichten'
      setFetchMsg(msg)
      showToast(msg, 'success')
      await reload()
    } catch (e: unknown) {
      const msg = e instanceof Error && e.message && !e.message.startsWith('<!DOCTYPE')
        ? e.message
        : 'Netzwerk- oder Serverfehler – ist das Backend erreichbar?'
      const fullMsg = `Fehler beim Abruf: ${msg}`
      setFetchMsg(fullMsg)
      showToast(fullMsg, 'error')
    }
    setFetching(false)
  }

  const handleEnrich = async () => {
    setEnriching(true)
    setFetchMsg('')
    try {
      const res = await api.fetch.enrich()
      if (res.attempted === 0) {
        const msg = 'Keine Nachrichten mit fehlenden oder unvollständigen Tags gefunden.'
        setFetchMsg(msg)
        showToast(msg, 'info')
      } else if (res.enriched === res.attempted) {
        const msg = `${res.enriched} Nachrichten ausreichend getaggt.`
        setFetchMsg(msg)
        showToast(msg, 'success')
      } else {
        const msg =
          `Bei ${res.enriched} von ${res.attempted} Nachrichten konnten ausreichend Tags erzeugt werden. ` +
          'Fehlende Tags können erneut versucht werden; LLM-Konfiguration und Serverprotokoll prüfen.'
        setFetchMsg(msg)
        showToast(msg, 'info')
      }
      await reload()
    } catch (e: unknown) {
      const msg = e instanceof Error && e.message && !e.message.startsWith('<!DOCTYPE')
        ? e.message
        : 'Netzwerk- oder Serverfehler – ist das Backend erreichbar?'
      const fullMsg = `Fehler bei der Tag-Analyse: ${msg}`
      setFetchMsg(fullMsg)
      showToast(fullMsg, 'error')
    }
    setEnriching(false)
  }

  const handleSaveToggle = async (id: number, saved: boolean) => {
    try {
      await api.news.update(id, { is_saved: saved })
      setAllNews((prev) => prev.map((item) => (item.id === id ? { ...item, isSaved: saved } : item)))
    } catch (e) {
      showToast('Fehler beim Speichern', 'error')
      throw e
    }
  }

  const handleTagImportant = async (tag: string) => {
    await api.tagPrefs.set(tag, true)
    await reload()
  }

  const handleTagUnimportant = async (tag: string) => {
    await api.tagPrefs.set(tag, false)
    await reload()
  }

  const scrollToGroup = useCallback((name: string) => {
    setActiveGroup(name)
    setActiveTopic(null)
    const el = document.getElementById(groupId(name))
    el?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  const scrollToTopic = useCallback((groupName: string, topicName: string) => {
    setActiveGroup(groupName)
    setActiveTopic(topicName)
    const el = document.getElementById(groupId(groupName))
    el?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  const groupEntryRef = useRef<(string | null)[]>([])
  groupEntryRef.current = entries.map(([g]) => g)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'j' || e.key === 'J') {
        const groups = groupEntryRef.current
        const idx = activeGroup ? groups.indexOf(activeGroup) : -1
        const next = idx < groups.length - 1 ? groups[idx + 1] : groups[0]
        if (next) scrollToGroup(next)
      } else if (e.key === 'k' || e.key === 'K') {
        const groups = groupEntryRef.current
        const idx = activeGroup ? groups.indexOf(activeGroup) : -1
        const prev = idx > 0 ? groups[idx - 1] : groups[groups.length - 1]
        if (prev) scrollToGroup(prev)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [activeGroup, scrollToGroup])

  return (
    <div className="dash-layout">
      <DashboardSidebar
        entries={entries}
        groupTopicMap={groupTopicMap}
        activeGroup={activeGroup}
        activeTopic={activeTopic}
        otherGroup={OTHER_GROUP}
        topicNewsCounts={topicNewsCounts}
        onScrollToGroup={scrollToGroup}
        onScrollToTopic={scrollToTopic}
      />

      <main className="dash-main">
        <div className="page-header">
          <h2>Nachrichten</h2>
          <div className="page-header-actions">
            <SpinnerButton className="btn btn-outline btn-sm" onClick={handleEnrich} loading={enriching}>
              Tag-Analyse
            </SpinnerButton>
            <SpinnerButton className="btn" onClick={handleFetchNow} loading={fetching}>
              Jetzt aktualisieren
            </SpinnerButton>
          </div>
        </div>

        {llmConfig && !llmConfig.hasApiKey && showLlmWarning && (
          <div className="llm-warning">
            <span>Kein LLM-API-Key konfiguriert – Tags, Zusammenfassungen und intelligente Gruppierung sind nicht verfügbar.</span>
            <button className="btn btn-sm" onClick={() => navigate('/llm-config')}>Konfigurieren</button>
            <button className="btn btn-sm btn-outline llm-warning-dismiss" onClick={() => setShowLlmWarning(false)} aria-label="Schließen">✕</button>
          </div>
        )}

        {fetchMsg && <p className="dash-status-msg">{fetchMsg}</p>}
        {newsLoadError && (
          <div role="alert" className="empty-state">
            <p>Nachrichten konnten nicht geladen werden: {newsLoadError}</p>
            <button className="btn btn-outline" onClick={() => void reload()}>
              Erneut versuchen
            </button>
          </div>
        )}

        {loading ? (
          <LoadingState />
        ) : newsLoadError && allNews.length === 0 ? null : entries.length === 0 ? (
          <div className="empty-state">
            <p>
              {savedOnly
                ? 'Keine gespeicherten Nachrichten gefunden.'
                : keywordFilter
                  ? 'Keine Nachrichten mit diesen Schlagworten.'
                  : ageFilter
                    ? 'Keine Nachrichten für diesen Zeitraum.'
                    : 'Keine Nachrichten vorhanden.'}
            </p>
            {!savedOnly && !keywordFilter && !ageFilter && (
              <p className="empty-state-hint">
                Klicke auf "Jetzt aktualisieren" um die ersten Nachrichten zu laden.
              </p>
            )}
          </div>
        ) : (
          <>
            {entries.map(([group, items]) => {
              const topics = groupTopicMap.get(group)
              const filtered = activeTopic && topics?.includes(activeTopic)
                ? items.filter((item) => itemMatchesTopic(item, activeTopic.toLowerCase()))
                : items
              if (filtered.length === 0) return null
              const displayItems = filtered.slice(0, visibleLimit)
              return (
                <div key={group} id={groupId(group)}>
                  <div className="group-title">
                    {group === OTHER_GROUP ? 'Allgemein' : group}
                    {filtered.length > visibleLimit && ` (${visibleLimit} von ${filtered.length})`}
                  </div>
                  {activeTopic && topics?.includes(activeTopic) && (
                    <div className="group-subtitle">
                      <span>Thema: {activeTopic}</span>
                      <button
                        type="button"
                        className="group-subtitle-clear"
                        onClick={() => setActiveTopic(null)}
                        title="Themenfilter zurücksetzen"
                        aria-label="Themenfilter zurücksetzen"
                      >
                        ×
                      </button>
                    </div>
                  )}
                  {displayItems.map((item) => (
                    <NewsCard
                      key={`${group}-${item.id}`}
                      item={item}
                      isNew={new Date(item.fetchedAt).getTime() > lastSeen}
                      keywordFilter={keywordFilter}
                      onTagImportant={handleTagImportant}
                      onTagUnimportant={handleTagUnimportant}
                      importantTags={importantTags}
                      unimportantTags={unimportantTags}
                      onSaveToggle={handleSaveToggle}
                    />
                  ))}
                </div>
              )
            })}
            {entries.some(([group, items]) => {
              const gTopics = groupTopicMap.get(group)
              const filtered = activeTopic && gTopics?.includes(activeTopic)
                ? items.filter((item) => itemMatchesTopic(item, activeTopic.toLowerCase()))
                : items
              return filtered.length > visibleLimit
            }) && (
              <div className="dash-load-more">
                <button className="btn btn-outline" onClick={() => setVisibleLimit((n) => n + 50)}>
                  Mehr laden
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}
