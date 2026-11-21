# Via il vendor dal cliente; Società dei contratti dall'elenco «Vendor» delle Impostazioni

Data: 2026-11-21 · Stato: in approvazione

## Perché

Con l'evoluzione di Archie il vendor (Biotron, Philips, Medical Imaging) non descrive più il **cliente**:
uno stesso cliente ha un PACS Philips, un sistema Biotron, un device Medical Imaging. Il vendor andrà
**sugli inventari e sui device** (lavoro successivo, non in questo). Qui lo si toglie del tutto dal cliente.

Il «vendor» del cliente oggi è il campo `Customer.status` (lookup `core.CustomerStatus`), mostrato come
«Vendor». Lo stesso lookup serve alla **Società** dei contratti (`Contract.company`), che va conservata.

## Obiettivi

1. Nessuna traccia del vendor sul cliente: modello, API, interfaccia, export, import, dati di partenza.
2. Eliminato il lookup `CustomerStatus` (tabella, API `/api/customer-statuses/`, admin).
3. La Società del contratto si sceglie da un elenco **«Vendor»** in **Impostazioni di Archie**, modificabile
   senza rilascio; è **obbligatoria** e **senza valore proposto**.
4. I 24 contratti esistenti (dev; in prod quelli che ci sono) conservano la loro Società.

## Non obiettivi

- Vendor su inventari e device: lavoro successivo; userà lo stesso elenco «Vendor». Andranno classificati
  a mano (scelta di Fede: si accetta di perdere il vendor del cliente, niente precompilazione).
- Nessuna conservazione di «Dismesso» (non usato con un significato da tenere).

## Approcci considerati (scelto: A)

- **A · Nome come testo sul contratto** (scelto). `Contract.company` diventa testo; in creazione/modifica
  si sceglie solo tra le voci dell'elenco; un contratto con una voce poi tolta dall'elenco la conserva e la
  mostra. Semplice; un rinomina non si propaga ai contratti vecchi (si sistemano a mano dal filtro).
- **B · Codice + nome nell'elenco.** Rinomina propagata, ma serve un editor a due colonne: di fatto un
  piccolo lookup rifatto, quello che si voleva evitare.
- Scartato: tenere il lookup solo per i contratti (resterebbe un'anagrafica da gestire nell'admin).

## Design

### Impostazioni

- Nuovo tipo di impostazione `lines`: una voce per riga, spazi tolti, righe vuote e doppioni
  (senza distinguere maiuscole) scartati, al massimo 50 voci da 64 caratteri.
- Nuova impostazione `general.vendors`, sezione nuova **«Anagrafiche»**, etichetta «Vendor»,
  default `Biotron`, `Philips`, `Medical Imaging`. Ogni modifica va nell'Audit come le altre.
- Lettura per chi non gestisce le impostazioni: `GET /api/vendors/` → `["Biotron", …]`, per ogni utente
  Archie autenticato (barriera Portal/Archie, nessun permesso di modulo; sempre attivo). Servirà anche a
  inventari e device.

### Contratti

- `Contract.company`: da FK a `CharField(max_length=64)`. Migrazione dati: il nuovo campo prende la
  `label` della vecchia voce (contratti senza Società: vuoto). Ordine: aggiungi testo → copia → togli FK →
  rinomina in `company`.
- API: `company` è il nome; via `company_label`. Filtro `?company=<nome>` (esatto); ordinamento sul testo.
- Validazione: in creazione obbligatoria e nell'elenco; in modifica nell'elenco **oppure** uguale al valore
  già salvato (le voci tolte non bloccano la modifica di altri campi). Via la proposta dal cliente.
- Promemoria email: `company_label` del template prende `contract.company`.
- Interfaccia: modulo e finestra del contratto con la scelta dall'elenco di `/api/vendors/` (più il valore
  attuale se non c'è più); filtro e colonna Società in elenco sul nome.

### Cliente

- Via `Customer.status` (migrazione `RemoveField`) e il modello `CustomerStatus` (`DeleteModel`, dopo le
  migrazioni di contratti e cliente).
- Backend: serializer e filtri clienti, `by_vendor` del riepilogo, colonna dell'export Excel del Site
  Repository, ricerca globale (`select_related`), `import_customers` (colonne status ignorate),
  cliente segnaposto delle issue, `seed_defaults`, admin, `CustomerStatusViewSet` e rotta.
- Frontend: colonna, filtro e tessera «Per vendor» dell'elenco Clienti; campo e chip nella finestra del
  cliente e nel record impilato; pallino nel Site Repository; modulo nuovo cliente; tipi e
  `generated.ts` rigenerato. Il Portal non usa il vendor del cliente (verificare comunque `shared/`).
- Le viste salvate con un vecchio filtro `status` lo ignorano.

### Test e rilascio

- I test che creano clienti smettono di creare `CustomerStatus`; test nuovi per il tipo `lines`,
  `/api/vendors/`, la migrazione dati dei contratti e la validazione della Società.
- Catena di verifica di `CLAUDE.md`; rebuild dello stack dev.
- CHANGELOG `[Unreleased]` (Changed/Removed come «Changed») con **Dopo il deploy**: `migrate`, controllare
  l'elenco «Vendor» in Impostazioni di Archie › Anagrafiche.

## Lasciato a chi costruisce

Nomi interni dei componenti, come rendere il campo `lines` nel pannello Impostazioni (area di testo, una
voce per riga), l'ordine delle migrazioni nel dettaglio.
