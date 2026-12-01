# PO per area e rapportino d'intervento richiesto dall'ufficio — design

Data: 2026-11-24 · Stato: approvato da Fede (24/11) · Moduli: Purchase Order, Manutenzione (rapportini firmati)

Riferimenti: `docs/superpowers/specs/2026-11-23-signed-maintenance-reports-design.md` (rapportini firmati
dal telefono, su develop, **non ancora rilasciati**).

## Intento

I PO devono stare dentro le aree come il resto di Archie, e l'ufficio deve poter chiedere al tecnico che
segue il PO il rapporto d'intervento firmato, senza dare al tecnico l'accesso alla pagina PO. Il
rapportino è lo stesso modulo cartaceo (Biotron / Medical Imaging) già fatto per la manutenzione:
stesse firme col dito, stesso PDF, stessa numerazione.

## Decisioni di Fede

- Ogni PO ha un'**Area**, «come per il resto del sito».
- Il tecnico del PO è **«Seguito da»** (campo `followed_by` già esistente): si sceglie fra **tutti** gli
  utenti di Archie (non solo quelli dell'area) ed è **visibile in tabella**.
- **Un solo rapportino per PO**, anche se il lavoro dura più giornate.
- L'ufficio, dalla finestra del PO, usa **«Richiedi rapporto d'intervento»**; al tecnico arriva una
  **notifica** per creare il rapportino su quel PO.
- La richiesta si può fare **in qualsiasi stato** del PO; l'arrivo del rapportino **non cambia lo stato**.
- In tabella si deve vedere **se il rapportino c'è o no**.
- Il tecnico **non deve poter vedere la pagina PO**.
- Approccio **A**: il rapportino firmato diventa generale (legato a un rapportino di manutenzione *oppure*
  a un PO), non una copia separata.

## Non obiettivi

- Rapportini d'intervento fuori piano e fuori PO (rimandati; l'approccio A li prepara).
- Più rapportini sullo stesso PO.
- Cambi automatici di stato del PO.
- Email: solo notifica in-app (campanella).
- Il Portal non vede né PO né rapportini.

## Anti-obiettivi

- Un tecnico che, tramite la richiesta, arriva a vedere importi, documenti o altri PO.
- Una seconda numerazione o un secondo modulo PDF per i PO.
- Rompere il flusso dei rapportini di manutenzione appena fatto.

## Approcci considerati

- **A · Rapportino firmato generale — scelto.** `MaintenanceReport` è legato a un `MaintenanceEvent`
  **oppure** a un `PurchaseOrderEntry` (vincolo: esattamente uno). Un solo modello, una numerazione,
  un generatore PDF, un blocco; la pagina del telefono ha due ingressi.
- B · Rapportino separato nel modulo PO che riusa solo PDF e numerazione: blocco, Cestino, purge,
  pagina del telefono e controlli duplicati; scartato.

## 1. Area sui PO

- Nuovo campo `PurchaseOrderEntry.area` (FK all'area usata da Issue e piani di manutenzione, null =
  senza area). In creazione si propone l'area del profilo di chi crea; modificabile.
- Visibilità e modifica **come i piani di manutenzione** (`maintenance/visibility.py`): superuser o nuovo
  permesso `purchaseorders.view_all_areas` («Vede i PO di tutte le aree») → tutti; utente con area → i PO
  della sua area e quelli senza area; utente senza area → tutti. Modificano un PO con area solo i membri di
  quell'area (o il superuser); gli altri lo vedono in sola lettura.
- Vale su tutte le API dei PO (elenco, dettaglio, `summary`, `totals`, documenti, advance/revert,
  Cestino), su ricerca globale ed export se ci sono.
- Pagina PO: colonna **Area** e interruttore «Area» come in Scadenze e Piani (la propria, Senza area,
  Tutte; le altre per chi le vede tutte).
- PO esistenti: senza area (nessuna migrazione dati).

## 2. «Seguito da» in tabella

- Colonna «Seguito da» nell'elenco PO (se non c'è già) e filtro da intestazione. Scelta fra tutti gli
  utenti attivi di Archie, come oggi.

## 3. Richiesta del rapporto d'intervento

- Nuovo modello `PurchaseOrderReportRequest`: `entry` (FK PO), `requested_by`, `requested_at`,
  `assigned_to` (utente = `followed_by` al momento), `status` (`open` | `done` | `cancelled`),
  `done_at`, `report` (FK al rapportino quando fatto). Al massimo **una richiesta aperta** per PO.
- «Richiedi rapporto d'intervento» nella finestra del PO (permesso di modifica del PO): richiede un
  «Seguito da»; se manca, il pulsante lo dice («Prima scegli chi segue il PO»). Non disponibile se il PO
  ha già un rapportino firmato.
- Alla richiesta: notifica in-app a `assigned_to` (nuovo tipo, es. `po_report_request`) con titolo tipo
  «Rapporto d'intervento da fare» e sottotitolo cliente · PO; il link apre la pagina del telefono su
  quella richiesta.
- Cambio di «Seguito da» con richiesta aperta: la richiesta passa al nuovo utente (nuova notifica; quella
  del vecchio sparisce).
- «Annulla la richiesta» dall'ufficio (status `cancelled`, la notifica sparisce).
- Le notifiche di questo tipo non devono essere cancellate da `refresh_notifications` (che pulisce le
  scadenze rientrate): restano finché la richiesta è aperta.

## 4. Il rapportino su un PO (approccio A)

- `MaintenanceReport.event` diventa nullable; nuovo `MaintenanceReport.purchase_order` (FK
  `PurchaseOrderEntry`, PROTECT, `related_name="signed_report"` 1:1 o unico); vincolo «esattamente uno fra
  event e purchase_order». Il PDF di un rapportino su PO si salva in un nuovo `MaintenanceReport.pdf_file`
  oppure in un `PurchaseOrderDocument` di tipo nuovo «Rapportino» (scelta del builder; vedi 5). Per i
  rapportini di manutenzione resta in `MaintenanceEvent.pdf_file` come oggi.
- Stesso modulo, stesse intestazioni (Biotron / Medical Imaging scelte dal tecnico), **stessa numerazione
  per azienda** condivisa con la manutenzione.
- Precompilati dal PO: cliente (ragione sociale; sito/indirizzo se il PO ne ha uno, altrimenti vuoto),
  «Richiesta di intervento e motivazione» = descrizione del PO (modificabile), data dell'intervento = oggi.
  «Data richiesta o arrivo strumento» = data della richiesta. Tipo di intervento predefinito: «Riparazione
  fuori garanzia» per PO extra, «Riparazione su contratto» per PO ordinari (modificabile).
- **Apparecchio**: testo libero, con la possibilità di sceglierlo fra inventari e device seguiti del
  cliente del PO (riempie il testo). Obbligatorio.
- Niente esito OK/KO/Parziale (è della manutenzione) e niente tecnico dall'elenco Tecnici: il nome stampato
  sotto la firma del tecnico è quello dell'utente che firma (`assigned_to`).
- Firmato = bloccato, mai eliminato definitivamente (stesse regole dei firmati di manutenzione; il PO con
  un rapportino firmato non si elimina definitivamente). Spostare nel Cestino/ripristinare: dalla finestra
  del PO, per chi può modificare il PO.
- Invio idempotente con `client_uuid` come oggi. Alla firma: richiesta `done`, notifica a chi l'aveva
  fatta («Rapporto d'intervento firmato · PO …»).

## 5. Cosa vede l'ufficio

- Elenco PO: colonna **«Rapportino»**: «Firmato n. N» (Biotron/Medical Imaging), «Richiesto» (richiesta
  aperta, con a chi), vuoto. Filtro su questa colonna.
- Finestra del PO: riquadro «Rapporto d'intervento» con stato, richiesta (chi, quando, a chi), PDF del
  firmato (anteprima/apertura), «Richiedi…», «Annulla la richiesta», «Sposta nel Cestino».

## 6. Cosa vede il tecnico (senza pagina PO)

- Nessun permesso PO necessario. La pagina del telefono ha un nuovo ingresso
  `/m/rapportino/po/<request_id>` e, nell'elenco iniziale di `/m/rapportino`, una sezione «Richieste per
  te» con le richieste aperte assegnate all'utente.
- API dedicate (es. `GET /api/po-report-requests/mine/`, `GET /api/po-report-requests/<id>/`,
  `POST /api/po-report-requests/<id>/signed-report/`) che espongono **solo** numero PO, cliente (nome,
  sito/indirizzo), descrizione, data della richiesta, chi l'ha chiesta. Accesso solo se
  `assigned_to == request.user` e richiesta aperta (o superuser). Mai importi, documenti, stato, note.
- La pagina del telefono non deve più richiedere `maintenance.add_maintenanceevent` per l'ingresso PO:
  basta essere l'assegnatario. Barriera Portal/Archie e switch dei moduli: l'ingresso PO segue il modulo
  Purchase Order (spento → 404 per i non superuser).

## Scelte dopo la revisione (decise da Claude, Fede può correggerle)

- **PO senza cliente in anagrafica** (solo `customer_placeholder`): la richiesta si può fare; nel
  rapportino il cliente è il testo segnaposto, senza sito, e la scelta dell'apparecchio fra inventari e
  device non c'è (solo testo libero). L'istantanea del cliente nel rapportino resta testo.
- **Chi può ricevere la richiesta**: «Seguito da» resta scelto fra tutti gli utenti; la richiesta però si
  fa solo se quell'utente è attivo e può entrare in Archie (`core.access_archie` o superuser), altrimenti
  il pulsante spiega perché. Le API `/api/po-report-requests/` hanno la barriera Portal/Archie standard e
  nessun permesso PO o manutenzione: basta essere l'assegnatario.
- **Intestazione, firme, nome del tecnico**: nessun permesso in più; il nome stampato è quello
  dell'assegnatario.
- **Ciclo di vita della richiesta**: PO spostato nel Cestino → richiesta aperta annullata e notifica tolta
  (il ripristino del PO non la riapre); «Seguito da» tolto o utente disattivato → richiesta annullata;
  «Seguito da» cambiato → passa al nuovo (come sopra). Il cambio d'area del PO non tocca la richiesta.
- **Chi richiede e annulla**: chi può modificare il PO (quindi, per un PO con area, i membri dell'area o
  il superuser).
- **Rapportino firmato nel Cestino**: per il PO conta come assente, quindi si può fare una nuova
  richiesta e un nuovo rapportino; quello nel Cestino resta (mai eliminato definitivamente) e si può
  ripristinare solo se il PO non ne ha un altro attivo. Unicità: al massimo un rapportino **attivo** per PO.
- **Dove si vedono i rapportini su PO**: solo nella finestra e nell'elenco PO, non nella pagina
  Rapportini della manutenzione (che elenca i rapportini di manutenzione); seguono area e switch del
  modulo PO.
- **Migrazione**: `MaintenanceReport` è su develop e non rilasciato; la trasformazione (event nullable,
  nuovo legame al PO, vincolo «esattamente uno») si fa con una migrazione nuova senza perdere i rapportini
  di prova in dev.

## Vincoli

- Barriera `IsInternalOrPortalDedicatedApp` su ogni nuova vista/azione; registrare i nuovi segmenti API
  in `core/modules.py` e le route in `moduleRegistry.ts`.
- Media privata solo via API.
- Migrazioni nuove; mai modificare quelle applicate (in dev è applicata `maintenance.0013`/`0014`).
- Catena di verifica obbligatoria; test per visibilità per area (anche `summary`/`totals`/documenti), per
  l'accesso del tecnico solo alla sua richiesta, per i campi esposti al tecnico, per la numerazione
  condivisa, per blocco e purge.

## Lasciato al builder

- Dove salvare il PDF del rapportino su PO (campo sul rapportino o documento del PO), purché la finestra
  del PO lo mostri e sia servito solo via API.
- Disegno della sezione «Richieste per te» e del riquadro nella finestra del PO, nello stile esistente.
- Nome esatto del tipo di notifica.
