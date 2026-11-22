# Manutenzione dei device (Device in Archie, fase 2)

Data: 2026-11-22 · Stato: approvato da Fede (22/11) · Segue: `2026-11-21-devices-in-archie-design.md`
Anteprima approvata: `design-previews/mtd-base.html`, variante **A · Interruttore**.

## Perché

I device seguiti da Biotron (vendor nell'elenco «Vendor») hanno manutenzioni programmate come gli
inventari: a inizio anno si fa il calendario e ogni device ha un numero preciso di interventi (1 l'anno,
1 ogni 6 mesi…), spesso fissato dal contratto. Il cliente chiede poi delle variazioni, che si gestiscono
spostando la data della singola scadenza (override). Oggi piani, scadenze, rapportini e riepiloghi
funzionano solo per gli inventari.

## Obiettivi

1. Un piano copre **inventari** (come oggi, per tipo) **oppure device** (scelti uno per uno). La scelta si
   fa alla creazione e non cambia più.
2. Un piano Device ha la stessa cadenza, prima scadenza, avviso, area e note dei piani di oggi. I device
   si aggiungono e si tolgono singolarmente; ognuno può avere la sua data (override) come gli inventari.
3. Scadenze, calendario, rapportini (con il PDF), «Non prevista», ricalcolo della scadenza, notifiche
   in-app e riepilogo delle 8:00 con l'email all'ufficio funzionano allo stesso modo per i device.
4. Le pagine **Scadenze, Piani e Rapportini** hanno l'interruttore **IT Asset | Device** (variante A):
   si vede un lato alla volta, come nel Site Repository; se l'altro lato ha scadute, l'interruttore ne
   mostra il numero in rosso.
5. Nella finestra del device, una card **Manutenzione** (chiesta da Fede il 22/11): piani che lo coprono,
   prossima scadenza, ultimo rapportino.

## Non obiettivi

- **Frequenza presa dal contratto**: rimandata. Il piano resta l'unità della cadenza; un domani potrà
  nascere da un contratto (i contratti hanno già i device collegati con `ContractDevice`).
- **Generazione dei rapportini**: rimandata. Si continua a caricare il PDF firmato; esito, tecnico, data e
  note restano campi separati, quindi saranno la base della generazione.
- **Issue sui device**: i device non hanno issue (decisione di Fede, 22/11). Un KO su un device non propone
  di aprire una issue.
- `MaintenanceNotification` (storico delle email per inventario, non più scritto da nessun job): non
  cambia.
- Il Portal non vede né la manutenzione né il vendor.

## Approcci considerati (scelto: A)

- **A · Stesse tabelle, `device` accanto a `inventory`** — il piano ha un campo `target`; l'evento ha
  `inventory` *oppure* `device` (vincolo nel database); i membri di un piano Device stanno in una tabella
  nuova. Le API, la logica delle scadenze e le pagine si allargano invece di duplicarsi. **Scelto.**
- **B · Modelli separati per i device** (piano, membri ed eventi a sé) — non tocca il codice di oggi, ma
  duplica il calcolo delle scadenze, il ricalcolo, i riepiloghi e le pagine, e due copie della stessa
  logica finirebbero per divergere.
- **C · Chiave generica** (`contenttypes`) — flessibile ma senza vincoli veri nel database, con query più
  lente e difficili da leggere; esagerato per due soli tipi.

Interfaccia: variante **A · Interruttore** scelta da Fede il 22/11 (la B, elenco misto con «Tutti», è
stata scartata).

## Progetto

### Modello (`backend/maintenance/models.py`)

- `MaintenancePlan.target`: `CharField` con le scelte `inventory` / `device`, default `inventory`
  (i piani esistenti restano inventari). Non modificabile dopo la creazione (il serializer lo rifiuta in
  update). `inventory_types` diventa facoltativo a livello di modello (`blank=True`); la validazione:
  - `target=inventory`: almeno un tipo, come oggi;
  - `target=device`: nessun tipo (se arrivano, errore).
- Nuovo `MaintenancePlanDevice(TimeStampedModel)`: `plan` (FK, CASCADE, `related_name="plan_devices"`),
  `device` (FK `device.Device`, CASCADE, `related_name="maintenance_memberships"`),
  `due_date_override` (DateField, null), `notes`. Vincolo unico `(plan, device)` sui record attivi.
  Per i piani Device è **la** lista dei membri (per gli inventari la pivot esiste solo per gli override).
- `MaintenanceEvent.inventory` diventa `null=True`; nuovo `MaintenanceEvent.device` (FK `device.Device`,
  PROTECT, null, `related_name="maintenance_events"`). `CheckConstraint`: esattamente uno dei due.
  Il serializer controlla anche che il campo corrisponda al `target` del piano e che il device sia
  membro attivo del piano.
- Migrazioni nuove (mai modificare quelle applicate): AddField/AlterField più il modello nuovo.

### Visibilità dei device

Un device conta per la manutenzione solo se è **visibile in Archie** (vendor in `vendor_list()`, non
eliminato) e appartiene al cliente del piano. Si riusa la regola della fase 1 (stessa funzione/queryset
usato da `device/api.py`, da estrarre in un helper se oggi è inline). Conseguenze:

- se un device perde il vendor (o la voce esce dall'elenco), sparisce dalle scadenze, dai conteggi e dai
  riepiloghi; membri e rapportini restano nel database e ricompaiono quando torna seguito;
- nei Rapportini gli eventi di device non visibili non si mostrano;
- aggiungere a un piano un device non visibile o di un altro cliente → 400.

Lo stato del device (`DeviceStatus`, nomi liberi) **non** filtra: contano tutti i device seguiti.
*(Scelta mia: gli stati dei device non hanno chiavi fisse come quelli degli inventari.)*

### API

- `maintenance-plans`: campo `target` (scrivibile solo in creazione), filtro `?target=`; per i piani
  Device `covered_count` conta i membri visibili. `inventory_type_labels` vuoto per i Device.
- `todo` / `todo-stats` / `plan-stats`: parametro `?target=inventory|device` (default `inventory`, così i
  client di oggi non cambiano). `_todo_rows` produce anche le righe dei piani Device, dai membri di
  `MaintenancePlanDevice`. Ogni riga ha `target`; le righe device hanno `device_id`, `device_label`
  (tipo + produttore + modello), `serial_number`, `reparto`, `room`, `type_label` (tipo device) e
  `plan_device_id` al posto di `inventory_id`/`plan_inventory_id`. Il ciclo corrente, gli esclusi
  (ok/ko/not_planned) e l'ultima esecuzione si calcolano allo stesso modo, con la coppia
  `(plan_id, device_id)`. `todo-stats` restituisce anche le scadute dell'altro lato (per il numero rosso
  sull'interruttore).
- Nuovo `maintenance-plan-devices` (come `maintenance-plan-inventories`): elenco per piano, aggiunta,
  rimozione (soft delete), override della data; stessi permessi e controllo d'area dei piani;
  `IsInternalOrPortalDedicatedApp` esplicito se la vista ha `permission_classes` proprie; registrato tra
  i segmenti del modulo `maintenance` in `core/modules.py`.
- `maintenance-events`: campo `device` (e `device_label`, `serial_number`), filtro `?device=` e
  `?target=`; ricerca anche per seriale del device. Il ricalcolo di `next_due_date` del piano non
  cambia (dipende solo dal piano).
- `todo_rows_for_jobs()` restituisce entrambi i lati (nessun filtro), così i job li vedono tutti.

### Job e notifiche

- `refresh_notifications`: `source_key` delle righe device = `"{plan_id}:d{device_id}"` (quelle degli
  inventari restano `"{plan_id}:{inventory_id}"`, per non duplicare le notifiche già aperte); il titolo
  usa `device_label`.
- `maintenance_office` (email delle 8:00): le righe device entrano nello stesso riepilogo, con
  etichetta e seriale; stessa chiave `d` per lo stato.
- Purge: un device con rapportini non si elimina definitivamente (FK PROTECT): va aggiunto il blocco
  «rapportini manutenzione» in `core/purge_policy.py` per i device, come per gli inventari.

### Frontend (`frontend/`)

- **Interruttore IT Asset | Device** nella testata di Manutenzione (Scadenze, Piani, Rapportini), stesso
  aspetto del Site Repository; la scelta si ricorda nel browser come lì. Con un lato scelto, tutte le
  chiamate passano `?target=`. Sull'altro lato, se ha scadute, compare il numero in rosso.
- **Colonne**: lato Device la colonna «Device» mostra il nome (tipo produttore modello) e sotto
  «SN … · Reparto › Sala»; il resto (scadenza, cliente·sito, tipo, piano, ultima esecuzione) non cambia.
  Il calendario e l'esportazione seguono il lato scelto.
- **Nuovo piano** (`PlanDialog`): prima scelta «Cosa copre» con le due schede (IT Asset · inventari per
  tipo / Device · scelti uno per uno), poi i campi di oggi; con Device, al posto dei tipi c'è l'elenco dei
  device seguiti del cliente divisi per sito, con ricerca, «Scegli tutti» e il segno «già in un piano» /
  «senza piano»; la riga «N interventi l'anno per ogni device» sotto la cadenza. In modifica il tipo del
  piano non si cambia.
- **Finestra del piano** (`PlanDetailCard`): per i Device la scheda «Device» con «Aggiungi device» e la
  rimozione dei singoli membri.
- **Finestra della scadenza** (`TodoDetailCard`): per i device la sezione «Device» (produttore e modello,
  seriale, sito › reparto › sala) con «Apri la scheda del device»; «Modifica scadenza» scrive l'override
  su `maintenance-plan-devices`.
- **Rapportino** (`RapportinoDialog`): invia `device` invece di `inventory`; con righe device l'interruttore
  «Apri una issue» per i KO non compare e non si crea nessuna issue.
- **Rapportini** ed **EventDetailCard**: colonna/riga «Device» con seriale.
- **Finestra del device** (`DeviceDetailModal`): sezione «Manutenzione» (piani, prossima scadenza,
  ultimo rapportino, link alla scadenza) — come `InventoryMaintenancePanel` per gli inventari.
- **Widget della Dashboard** di Manutenzione: conta entrambi i lati (approvato da Fede).
- Rigenerare il client tipizzato (`npm run gen:api`).

### Test

- Backend: vincoli e validazioni del modello e del serializer (target, tipi, membro del piano, cliente,
  device non visibile); righe `todo` dei device (override, ciclo corrente, ok/ko/not_planned, partial
  ancora visibile, device che perde il vendor); `todo-stats` per lato; `maintenance-plan-devices` (area,
  barriera Portal/Archie, 400 sui device non validi); job di notifica ed email con le righe device;
  purge bloccato.
- Frontend: interruttore e `?target=`, `PlanDialog` con la scelta e il picker, rapportino sui device.

### Rilascio

`migrate`; nessun permesso nuovo (valgono quelli dei piani e dei device). Voce nel CHANGELOG sotto
`## [Unreleased]`. Pubblicazione sullo stack dev.

## Lasciato a chi costruisce

Nomi interni di helper e componenti, come estrarre la regola di visibilità dei device, la forma del
componente di scelta dei device nel dialogo (riuso di `DevicePicker` o un elenco dedicato come
nell'anteprima), l'ordine delle migrazioni.
