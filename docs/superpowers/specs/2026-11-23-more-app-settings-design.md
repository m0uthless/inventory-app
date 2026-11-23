# Più impostazioni in «Impostazioni di Archie»

Data: 2026-11-23 · Stato: approvato da Fede (23/11) · Segue: `2026-11-20-contracts-renewal-reminders-design.md`

## Perché

Fede vuole Archie il più configurabile possibile: valori oggi scritti fissi nel codice diventano voci delle
Impostazioni di Archie (superuser o `core.manage_app_settings`), come già Vendor, Contratti e Manutenzione.

## Voci nuove (chiave · etichetta · tipo · predefinito · limiti)

**Manutenzione**
- `maintenance.office_window_days` · Finestra dell'email all'ufficio · int · 30 · 1–365 (giorni)
- `maintenance.notify_window_days` · Notifiche «in scadenza» · int · 30 · 1–365 (giorni)
- `maintenance.default_alert_days` · Avviso predefinito per i piani nuovi · int · 14 · 0–365 (giorni)

**Issue**
- `issues.autoclose_days` · Chiusura automatica delle risolte dopo · int · 2 · 1–30 (giorni). *In giorni e non in ore: la data di chiusura delle issue è un giorno senza ora (oggi «48 ore» = 2 giorni).*
- `issues.waiting_reasons` · Motivi dell'attesa · lines · Philips, Elco, Cliente, Exprivia, Altro · max 20 voci

**Contratti**
- `contracts.expiring_days` · Contratti «in scadenza» · int · 60 · 1–365 (giorni)

**Notifiche**
- `notifications.digest_hour` · Ora dei riepiloghi giornalieri · int · 8 · 0–23 (ora locale)
- `notifications.deadline_days` · Anticipo del riepilogo delle scadenze · int · 3 · 1–30 (giorni)

**Task di area**
- `area_tasks.hide_completed_days` · Nascondi i completati dopo · int · 3 · 0–60 (giorni)

**Allegati** (MB, tetto 25 = `client_max_body_size` di nginx)
- `uploads.issue_max_mb` · Issue · 25 · 1–25
- `uploads.contract_max_mb` · Contratti · 15 · 1–25
- `uploads.po_max_mb` · Purchase Order · 15 · 1–25
- `uploads.expense_max_mb` · Scontrini dei rimborsi · 15 · 1–25
- `uploads.feedback_max_mb` · Screenshot di Bug e feature · 10 · 1–25

Allegati di Wiki e Drive: invariati (configurazione propria). Motivi delle assenze: invariati.

## Regole

- **Motivi dell'attesa**: la chiave salvata su issue e task è il nome in minuscolo senza spazi doppi
  (`philips`, `elco`, …: le voci di oggi restano valide). Un motivo tolto dall'elenco resta sulle issue e sui
  task che l'hanno e si mostra col suo nome (dall'elenco o, se non c'è più, con la chiave in maiuscolo
  iniziale); per i nuovi si sceglie solo tra quelli in elenco (validazione lato server). Lo leggono tutti gli
  utenti di Archie (come `/api/vendors/`).
- **Limiti degli allegati**: valgono per i caricamenti nuovi; i file già caricati restano.
- **Ora dei riepiloghi**: una sola ora per `send_deadline_digest` e `send_contract_reminders`.
- Ogni modifica va nell'Audit come le altre impostazioni (già così per il registro).

## Tariffa €/km nella finestra Utente

`ExpenseKmRate.rate_per_km` (oggi solo dall'admin di Django) diventa il campo «Tariffa €/km» nella finestra
Utente, letto e scritto con le API degli utenti (`/api/admin-users/`, chi gestisce gli utenti), 0–9,999 con 3
decimali; riga creata alla prima scrittura. Resta anche nell'admin di Django.

## Approcci considerati (scelto: A)

- **A · Registro esistente** (`core/app_settings.py`) con due campi in più su `SettingDef` (`unit`, `help`)
  e le sezioni nuove; la pagina mostra le voci nuove con un componente generico per numeri ed elenchi.
- B · Pagina scritta a mano voce per voce come oggi: più lavoro e più codice per ogni voce futura.

## Lasciato a chi costruisce

Testi di aiuto, ordine delle voci nella pagina, nomi interni.
