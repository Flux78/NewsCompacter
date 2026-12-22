import { useState } from 'react'
import { api, type SourceItem } from '../services/api'
import { useLoadOnMount } from '../useLoadOnMount'
import SpinnerButton from '../components/SpinnerButton'
import LoadingState from '../components/LoadingState'

export default function SourceManager(): JSX.Element {
  const [sources, setSources] = useState<SourceItem[]>([])
  const { loading, reload } = useLoadOnMount(async () => {
    const s = await api.sources.list().catch(() => [] as SourceItem[])
    setSources(s)
  })
  const [suggestions, setSuggestions] = useState<{ name: string; url: string; sourceType: string }[] | null>(null)
  const [suggestLoading, setSuggestLoading] = useState(false)
  const [newName, setNewName] = useState('')
  const [newUrl, setNewUrl] = useState('')
  const [newType, setNewType] = useState('rss')

  const handleCreate = async () => {
    const name = newName.trim()
    const url = newUrl.trim()
    if (!name || !url) return
    await api.sources.create(name, url, newType)
    setNewName('')
    setNewUrl('')
    await reload()
  }

  const handleToggle = async (src: SourceItem) => {
    await api.sources.update(src.id, { enabled: !src.enabled })
    await reload()
  }

  const handleDelete = async (id: number) => {
    if (!window.confirm('Quelle wirklich löschen?')) return
    await api.sources.delete(id)
    await reload()
  }

  const handleSuggest = async () => {
    setSuggestLoading(true)
    try {
      const res = await api.sources.suggest()
      setSuggestions(res.suggestions)
    } catch {
      setSuggestions([])
    }
    setSuggestLoading(false)
  }

  const addSuggestion = async (s: { name: string; url: string; sourceType: string }) => {
    await api.sources.create(s.name, s.url, s.sourceType)
    setSuggestions(null)
    await reload()
  }

  if (loading) {
    return <div className="container"><LoadingState /></div>
  }

  return (
    <div className="container container-narrow">
      <h2>News-Quellen</h2>

      <div className="card">
        <div className="form-row">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Name (z.B. Heise)"
          />
          <input
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="RSS-URL"
          />
        </div>
        <div className="form-row source-form-row-end">
          <select value={newType} onChange={(e) => setNewType(e.target.value)} className="source-type-select">
            <option value="rss">RSS</option>
            <option value="google_news">Google News (pro Thema)</option>
          </select>
          <button className="btn" onClick={handleCreate}>Hinzufügen</button>
        </div>
      </div>

      <div className="source-actions">
        <SpinnerButton className="btn btn-outline btn-sm" onClick={handleSuggest} loading={suggestLoading}>
          Intelligente Vorschläge (LLM)
        </SpinnerButton>
        {suggestions && (
          <button className="btn btn-outline btn-sm" onClick={() => setSuggestions(null)}>Vorschläge ausblenden</button>
        )}
      </div>

      {suggestions && suggestions.length > 0 && (
        <div className="card source-suggest-card">
          <h3 className="source-suggest-title">Vorgeschlagene Quellen</h3>
          {suggestions.map((s) => (
            <div key={s.url} className="topic-row source-suggest-row">
              <span className="source-suggest-name">{s.name}</span>
              <span className="source-suggest-url">{s.url}</span>
              <span className="tag source-tag">{s.sourceType}</span>
              <button className="btn btn-sm" onClick={() => addSuggestion(s)}>+</button>
            </div>
          ))}
        </div>
      )}

      {sources.length === 0 ? (
        <div className="empty-state"><p>Keine Quellen konfiguriert.</p></div>
      ) : (
        <div className="topic-list">
          {sources.map((src) => (
            <div key={src.id} className="topic-row">
              <span className={`topic-dot ${src.enabled ? 'dot-imp' : 'dot-unimp'}`} />
              <span className="topic-name">{src.name}</span>
              <span className="tag source-tag">{src.sourceType}</span>
              <span className="source-url">
                {src.url}
              </span>
              <button className="btn btn-sm btn-outline" onClick={() => handleToggle(src)}>
                {src.enabled ? 'Deaktivieren' : 'Aktivieren'}
              </button>
              <button className="btn btn-sm btn-outline topic-del" onClick={() => handleDelete(src.id)} aria-label="Quelle löschen">✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
