# Rapportini di manutenzione generati e firmati dal telefono — design

Data: 2026-11-23 · Stato: approvato da Fede (23/11) · Modulo: Manutenzione

## Intento

Oggi un rapportino di manutenzione (`maintenance.MaintenanceEvent`) è esito + data + tecnico + note
+ un PDF caricato a mano (la scansione del modulo cartaceo firmato). Il modulo cartaceo si compila
sul posto e lo firmano il tecnico e il cliente.

Vogliamo che il tecnico, **sul posto e dal telefono**, compili il «Rapporto d'intervento tecnico»
dentro Archie, lo faccia **firmare col dito** a sé stesso e al cliente, e che Archie generi il PDF e
lo salvi come PDF del rapportino. Niente carta, niente scansione, niente PDF "senza firma" da
rincorrere.

## Obiettivi

- Pagina dedicata al telefono per compilare e firmare un rapportino di una scadenza di manutenzione
  (inventari e device, come le Scadenze).
- Due intestazioni: **Biotron S.p.A.** e **Medical Imaging srl**, scelte **dal tecnico ogni volta**.
  Stesso schema del modulo cartaceo (`docs/moduli_cartacei/biotron.pdf`, `medical_imaging.pdf`) con
  le differenze di ciascuna azienda.
- PDF generato **sul server** (ReportLab), vettoriale, con numero progressivo per azienda, dati e due
  firme; salvato in `MaintenanceEvent.pdf_file` così tutto ciò che esiste (Rapportini, «Senza PDF»,
  anteprima, scheda dell'asset) funziona senza modifiche.
- Rapportino firmato = non più modificabile nel contenuto.

## Non obiettivi

- Rapportini d'intervento legati alle Issue o interventi fuori dai piani: dopo, si estenderà.
- Firma digitale qualificata / con valore legale (FEA/FEQ): è una firma grafica come quella su carta.
- Invio automatico del PDF al cliente via email (possibile passo successivo).
- Uso offline vero (service worker). Una bozza locale sul telefono sì, vedi sotto.
- Il Portal: non vede né usa questa funzione.

## Anti-obiettivi (sarebbe un fallimento anche se funziona)

- Un PDF che sembra una fotocopia della scansione.
- Una pagina da PC rimpicciolita: sul telefono deve essere comoda con una mano, la firma a tutto schermo.
- Un PDF firmato che poi si può sostituire o ritoccare senza traccia.
- Rompere il flusso d'ufficio di oggi (registra esito + carica PDF a mano resta identico).

## Approcci considerati

PDF:
- **A · ReportLab sul server, moduli ridisegnati a vettori — scelto.** Nitido, numerato e salvato dal
  server, firmato = immutabile, Audit. ReportLab è già nel backend (`expenses/pdf_export.py`).
- B · Scansione come sfondo + testo sopra: veloce ma storto/grigio, numero prestampato da coprire. Scartato.
- C · Stampa dal browser (come `planPdf.ts`): il PDF non resta sul server. Scartato.

Telefono:
- **1 · Pagina mobile dedicata — scelto.** Flusso a passi, firme a tutto schermo; il dialogo d'ufficio
  non si appesantisce.
- 2 · Adattare `RapportinoDialog` al telefono: più riuso ma scomodo e appesantisce l'ufficio. Scartato.

Fede ha scelto A + 1.

## Il modulo (contenuto, da entrambi i cartacei)

Comuni a entrambe le aziende:
- Numero (progressivo per azienda, assegnato dal server alla firma) e Data (= `performed_at`).
- Tipo di intervento, 4 caselle: Riparazioni in garanzia · Riparazione fuori garanzia ·
  Installazione, collaudo e training · Riparazione su contratto. *(Scelta: una sola casella;
  proposta predefinita «su contratto», il tecnico la cambia.)*
- Cliente: ragione sociale + sito/indirizzo (dal piano e dall'asset).
- Apparecchio: per inventario tipo · hostname/K-number · S/N; per device tipo · costruttore modello · S/N.
- Richiesta di intervento e motivazione: precompilata «Manutenzione programmata — <titolo piano>», modificabile.
- Data richiesta o arrivo strumento: precompilata con la scadenza, modificabile, può restare vuota.
- Lavoro eseguito: testo libero (obbligatorio). Diventa anche `notes` del rapportino.
- Ricambi sostituiti: elenco di righe libere (può essere vuoto).
- Luogo: In sede · Presso il cliente (predefinito) · Ritiro apparecchio · Altro (testo).
- Km percorsi (numero, facoltativo).
- Firma del tecnico (nome stampato sotto) e Firma del cliente, con **nome e cognome del firmatario
  scritto** (il cartaceo dice «Timbro e firma»: il timbro non c'è, il nome sì).
- La clausola «Non ricevendo il Vs. buono d'ordine entro 15 gg…» stampata come sul cartaceo.

Solo **Biotron**: Strumenti utilizzati (righe tipo · modello · S/N); Inizio lavoro e Fine lavoro (ora).
Solo **Medical Imaging**: Ore di lavoro (numero). *(Scelta: il telefono chiede sempre inizio/fine;
per Medical Imaging stampa le ore calcolate, modificabili.)*

In app (non stampati sul cartaceo, che non li ha): **Esito** OK / KO / Parziale (con la regola di oggi:
nota obbligatoria per KO e parziale) e **Tecnico** (`maintenance.Tech`, ricordato sul telefono come nel
dialogo d'ufficio). *(Scelta: l'esito non si stampa, per restare fedeli al modulo.)*

Righe lunghe: se lavoro, strumenti o ricambi non stanno nelle righe del modulo, il PDF aggiunge una
seconda pagina «Continuazione» con lo stesso numero. Niente testo tagliato.

Dati delle aziende (ragione sociale, indirizzo, telefono, fax, email, P.IVA/REA per Medical Imaging,
colore, logo) definiti nel codice come due modelli fissi. Loghi: Fede fornisce i file in buona
qualità; nel frattempo si ritagliano dalla scansione.

## Flusso sul telefono

Pagina `/m/rapportino` (fuori dal layout dell'app, stessa sessione e login di Archie; senza login
porta al login e poi ritorna). Permesso: `maintenance.add_maintenanceevent` + poter modificare il piano
(`can_edit_plan`, stessa regola per area). Modulo Manutenzione spento → 404 come il resto.

1. **Cosa**: elenco delle scadenze (scadute e prossimi 30 giorni, interruttore IT Asset | Device come
   in Scadenze) con ricerca per cliente / asset / S/N. Si sceglie una scadenza (piano + asset).
   Raggiungibile anche dalla finestra della scadenza in ufficio con «Compila sul telefono» (link/QR
   alla stessa pagina già posizionata su quella scadenza).
2. **Intestazione**: Biotron o Medical Imaging (due grandi pulsanti con il logo; ricordata l'ultima).
3. **Dati**: i campi sopra, a passi brevi, precompilati dove possibile.
4. **Riepilogo**: anteprima a testo di ciò che si firma.
5. **Firma del tecnico**, poi **firma del cliente** (+ nome), a tutto schermo orizzontale o
   verticale, con «Cancella» e «Conferma».
6. **Invio**: un'unica chiamata crea rapportino, numero, PDF; l'app mostra «Rapportino n. 31170
   salvato» con «Apri il PDF». La scadenza avanza come oggi.

Bozza: finché non si invia, la compilazione resta nel telefono (`localStorage`, per scadenza), così un
ricaricamento o un calo di rete non fa perdere il lavoro. Le firme non si salvano nella bozza
(si rifirmano). Se l'invio fallisce per rete, si riprova dallo stesso riepilogo senza rifirmare.

## Backend

- Nuovo modello `maintenance.MaintenanceReport` (uno a uno con `MaintenanceEvent`): azienda
  (`biotron` | `medical_imaging`), numero, tutti i campi del modulo (testo, scelte, JSON per le righe di
  strumenti e ricambi), nome del firmatario cliente, due immagini di firma (PNG, media privata
  `maintenance_reports/`, servite solo via API), `signed_at`, `created_by`.
- Numerazione: tabella contatore per azienda, assegnazione dentro la transazione con
  `select_for_update`, unicità `(azienda, numero)`. Il numero di partenza si imposta in **Impostazioni di
  Archie** (sezione Manutenzione: «Prossimo numero Biotron», «Prossimo numero Medical Imaging»), per
  proseguire da dove è arrivata la carta; vale solo se maggiore dell'ultimo usato.
- Endpoint `POST /api/maintenance-events/signed-report/` (azione sul viewset dei rapportini, eredita
  permessi e barriera Portal/Archie): riceve plan + inventory|device + dati + firme (PNG base64 o
  multipart), valida, in una transazione crea `MaintenanceEvent` + `MaintenanceReport`, genera il PDF e
  lo salva in `pdf_file`, ricalcola la scadenza, scrive l'Audit. Se la generazione del PDF fallisce non
  resta nulla (rollback, file rimossi).
- Generatore: `maintenance/report_pdf.py` (ReportLab, A4), un disegno comune con le varianti per azienda.
- Firmato = bloccato: per un rapportino con `MaintenanceReport` `upload-pdf` e `delete-pdf` rispondono 409
  e l'aggiornamento non può cambiare plan/target/data/esito/note. Per rifarlo si elimina il rapportino
  (Cestino, come oggi) e se ne compila uno nuovo; il numero eliminato non si riusa.
- Serializer dei rapportini: `report` in sola lettura (`{company, number}`) per mostrare in ufficio
  «Firmato · Biotron n. 31170».
- Nginx: coppia `location ^~ … { return 404; }` per `/media/maintenance_reports/` e `/api/media/…`.
- Modulo Manutenzione: la nuova azione sta sotto `/api/maintenance-events/`, già coperta dallo switch.

## Frontend

- Pagina mobile `frontend/src/pages/m/MaintenanceReportMobile.tsx` (o simile), route `/m/rapportino`
  (+ `/:planId/:target/:targetId`) registrata nel `moduleRegistry` della Manutenzione.
- Firma: canvas con eventi pointer (dito/penna), esporta PNG; libreria `signature_pad` o canvas
  scritto a mano (scelta del builder).
- Ufficio: in Rapportini e nella scheda del rapportino il segno «Firmato · Biotron n. 31170»; «Carica /
  Sostituisci / Rimuovi PDF» nascosti per i firmati; nuova vista/filtro non necessaria.
- Finestra della scadenza: «Compila sul telefono» (link + QR).

## Vincoli

- Barriera Portal/Archie e switch dei moduli come da CLAUDE.md; nessun accesso dal Portal.
- Media privata solo via API (nginx 404).
- Migrazioni nuove (`maintenance.00xx`), mai modificare le esistenti.
- Catena di verifica obbligatoria; test backend per numerazione concorrente, blocco dei firmati,
  rollback, permessi d'area; test vitest della pagina mobile.

## Eliminazione dei firmati (decisa da Fede)

Un rapportino firmato lo elimina (Cestino) chi oggi può eliminare i rapportini; ripristinato torna
firmato, bloccato e con il suo numero. Dal Cestino **non si elimina mai definitivamente** (purge
bloccato con motivo, anche in blocco): sparirebbero le firme e ci sarebbe un buco nella numerazione.
Il numero di un firmato eliminato non si riusa.

## Scelte dopo la revisione (decise da Claude, Fede può correggerle)

- **Blocco dei firmati**: tutto il rapportino è in sola lettura (plan, target, data, esito, note,
  tecnico, `pdf_file` anche via PATCH, e ogni campo del `MaintenanceReport`); restano solo eliminazione
  e ripristino.
- **Esito e scadenza**: identico a `perform_create` di oggi (si riusa la stessa logica, KO e parziale
  compresi; `can_edit_plan` uguale).
- **Istantanea**: cliente, sito/indirizzo, dati dell'apparecchio, nome del tecnico vengono copiati nel
  `MaintenanceReport` alla firma; il PDF e la scheda mostrano quei dati anche se l'asset cambia dopo.
  Campo mancante (es. sito o S/N vuoti) → spazio vuoto nel PDF, non errore.
- **Numerazione**: contatore unico per azienda (non per anno). In Impostazioni un «Prossimo numero» non
  maggiore dell'ultimo usato è rifiutato con un errore che indica l'ultimo numero.
- **Elenco sul telefono**: stessa API e stessi filtri di Scadenze (`todo`, visibilità per area,
  `?target=`).
- **Audit**: registra creazione, azienda e numero; non i byte delle firme.
- **Orari**: inizio e fine salvati sempre; ore = differenza esatta in ore e minuti (stampate «2 h 15»
  per Medical Imaging, modificabili); fine prima dell'inizio = oltre la mezzanotte.
- **Link/QR**: porta solo piano, target e id; il resto lo fa il login.

## Lasciato al builder

- Struttura esatta dei passi sul telefono e componenti.
- Libreria o canvas per la firma; dimensione/compressione dei PNG (limite ragionevole, es. 200 KB).
- Disposizione grafica precisa del PDF, purché fedele ai cartacei.
- Generazione del QR.
