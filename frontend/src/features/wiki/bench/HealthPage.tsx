import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { CircularProgress, Box } from '@mui/material'
import { api } from '@shared/api/client'
import { apiErrorToMessage } from '@shared/api/error'
import { useToast } from '@shared/ui/toast'
import { useAuth } from '../../../auth/AuthProvider'
import { PERMS } from '../../../auth/perms'
import { CampoIcon, PageHead } from '../../../ui/campo'
import type { WikiHealth } from './model'
import { WikiRoot } from './parts'

/*
 * Salute della Wiki (anteprima a-banco.html › Salute), al posto delle statistiche: cosa manca e cosa invecchia.
 * Le ricerche senza risultato dicono quali pagine scrivere, le pagine ferme o con voti bassi quali rivedere.
 */
export default function HealthPage() {
  const toast = useToast()
  const navigate = useNavigate()
  const { hasPerm } = useAuth()
  const canAdd = hasPerm(PERMS.wiki.page.add)
  const [h, setH] = React.useState<WikiHealth | null>(null)
  React.useEffect(() => { api.get<WikiHealth>('/wiki-health/').then((r) => setH(r.data)).catch((e) => toast.error(apiErrorToMessage(e))) }, [toast])

  return (
    <>
      <PageHead title="Salute della Wiki" />
      <WikiRoot>
        <div className="wrap">
          {!h ? <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}><CircularProgress size={24} /></Box> : (
            <>
              <div className="kpi">
                <div><div className="l">Pagine pubblicate</div><div className="v">{h.published}</div><div className="s">{h.drafts ? `${h.drafts} ${h.drafts === 1 ? 'bozza' : 'bozze'} in corso` : 'nessuna bozza'}</div></div>
                <div><div className="l">Trovate al primo colpo</div><div className="v">{h.found_rate == null ? '—' : `${h.found_rate}%`}</div><div className="s">delle ricerche degli ultimi 30 giorni</div></div>
                <div><div className="l">Ricerche</div><div className="v">{h.searches}</div><div className="s">negli ultimi 30 giorni</div></div>
                <div><div className="l">Da rivedere</div><div className={`v${h.to_review ? ' warn' : ''}`}>{h.to_review}</div><div className="s">ferme da più di un anno</div></div>
              </div>
              <div className="health">
                <section className="panel">
                  <header><h2><CampoIcon name="search" size={16} />Cercate e non trovate</h2><span className="end"><span className="n">ultimi 30 giorni</span></span></header>
                  {h.misses.length ? (
                    <>
                      <div className="rows">
                        {h.misses.map((m) => (
                          <div key={m.query} className="row" style={{ cursor: 'default' }}>
                            <span className="lead"><CampoIcon name="search" size={15} /></span>
                            <span className="t mono" style={{ fontWeight: 500 }}>{m.query}</span>
                            <span className="cnt">{m.count} {m.count === 1 ? 'volta' : 'volte'}</span>
                          </div>
                        ))}
                      </div>
                      {canAdd ? <div className="pb" style={{ borderTop: '1px solid var(--line)' }}><button type="button" className="btn sm" onClick={() => navigate(`/wiki/new?titolo=${encodeURIComponent(h.misses[0].query)}`)}><CampoIcon name="plus" size={13} />Scrivi una pagina da «{h.misses[0].query}»</button></div> : null}
                    </>
                  ) : <div className="empty">Nessuna ricerca andata a vuoto: quello che cercano c'è.</div>}
                </section>
                <section className="panel">
                  <header><h2><CampoIcon name="clock" size={16} />Da rivedere</h2><span className="end"><span className="n">ferme o con voti bassi</span></span></header>
                  {h.review.length ? (
                    <div className="rows">
                      {h.review.map((r) => (
                        <button key={`${r.reason}-${r.id}`} type="button" className="row" onClick={() => navigate(`/wiki/${r.id}`)}>
                          <span className="lead"><CampoIcon name="file" size={15} /></span>
                          <span><div className="t">{r.title}</div><div className="d">{r.reason === 'stale' ? `ferma da ${r.months} mesi · ${r.view_count} letture` : `voto ${String(r.rating).replace('.', ',')} su ${r.votes} voti`}</div></span>
                          <span className="badge warn">{r.reason === 'stale' ? `${r.months} mesi` : 'voti bassi'}</span>
                        </button>
                      ))}
                    </div>
                  ) : <div className="empty">Niente da rivedere: tutte aggiornate nell'ultimo anno.</div>}
                </section>
                <section className="panel">
                  <header><h2><CampoIcon name="eye" size={16} />Le più lette</h2></header>
                  {h.top.length ? (
                    <div className="rows">
                      {h.top.map((p) => (
                        <button key={p.id} type="button" className="row" onClick={() => navigate(`/wiki/${p.id}`)}>
                          <span className="lead kb">{p.kb_code?.replace(/^KB0*/, 'KB')}</span>
                          <span className="t">{p.title}</span>
                          <span className="cnt">{p.view_count}</span>
                        </button>
                      ))}
                    </div>
                  ) : <div className="empty">Ancora nessuna pagina letta.</div>}
                </section>
              </div>
            </>
          )}
        </div>
      </WikiRoot>
    </>
  )
}
