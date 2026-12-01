/**
 * Etichette dei due mondi di Site Repository e Manutenzione: gli IT Asset (inventari) li segue
 * il gruppo HCIS, i device il gruppo MI. Scelta di Fede del 24/11/2026: al posto di «IT Asset» e
 * «Device» in navigazione, interruttori, scelte, intestazioni ed export si mostra il gruppo.
 *
 * Rollback: rimettere qui 'IT Asset' e 'Device' (ed eventualmente i testi dei test che le citano).
 * Tutte le etichette dell'app passano da questa costante.
 */
export const TARGET_LABEL = { inventory: 'HCIS', device: 'MI' } as const
