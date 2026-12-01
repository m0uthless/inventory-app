# Device in Archie (fase 1): vendor, visibilità, pagina e finestra

Data: 2026-11-21 · Stato: in approvazione · Segue: `2026-11-21-remove-customer-vendor-design.md`

## Perché

I device sono i dispositivi **non IT** di un cliente (modalità, apparecchiature). Oggi nascono dal Portal ed
esistono solo per i clienti col Portal. Una parte di questi è **venduta o in assistenza a Biotron**: quelli
devono vivere anche in Archie, essere collegati ai contratti e, in una fase successiva, avere i piani di
manutenzione. Archie deve poter creare un device anche per un cliente **senza** Portal.

Il vendor (Biotron, Philips, Medical Imaging…) è stato appena tolto dal cliente proprio per metterlo qui.

## Obiettivi

1. Campo **vendor** sul device, scelto dall'elenco «Vendor» delle Impostazioni (`general.vendors`).
2. **Regola di visibilità**: in Archie esiste solo un device con il vendor **uguale a una voce attuale**
   dell'elenco. Vendor vuoto o fuori elenco → il device per Archie non c'è (anche togliendo una voce
   dall'elenco: i suoi device spariscono da Archie). Il Portal non cambia: vede tutti i device del cliente.
3. **Pagina Device** in Archie (menu, come Inventari) con la **finestra del record** (`RecordModal`).
4. **Creazione** di un device da Archie per qualunque cliente, con Portal o senza; il vendor è **obbligatorio**
   nel modulo (altrimenti appena salvato sparirebbe).
5. **Admin Django** dei Device per assegnare il vendor ai device già presenti dal Portal: colonna Vendor
   modificabile in elenco, filtri, azione multipla. Le modifiche vanno anche nell'**Audit** di Archie.

## Non obiettivi

- **Piani di manutenzione sui device**: fase 2, con un design suo (oggi piani, scadenze, rapportini e
  notifiche ruotano tutti attorno agli inventari).
- **Issue sui device**: no.
- Interfaccia per «seguire» un device del Portal da Archie: no, per ora si fa dall'admin Django.
- Il vendor nel Portal: non compare e non si modifica dal Portal.
- Ricerca globale e Site Repository: oggi non mostrano device; restano così.

## Approcci considerati (scelto: A)

- **A · Regola sul server** (scelta). `DeviceViewSet` in **contesto Archie** restituisce solo i device con
  `vendor ∈ vendor_list()`; in contesto Portal nessun cambiamento. La regola vale ovunque Archie legga
  `/api/devices/` (pagina, finestra del cliente, selettore dei contratti) senza ripeterla. Prezzo: da Archie
  i device non seguiti non si leggono proprio; si «adottano» dall'admin Django, come deciso.
- **B · Solo nell'interfaccia.** API invariata, ogni schermata filtra: più veloce, ma la regola si ripete in
  più punti e prima o poi uno la dimentica.
- Scartato: vincolo a livello di database (la regola dipende da un'impostazione che cambia).

## Design

### Dati

- `Device.vendor = CharField("Vendor", max_length=64, blank=True, default="")` — come `Contract.company`:
  il nome, non un id. Migrazione `device.00NN` con solo `AddField`: tutti i device partono senza vendor e
  quindi invisibili in Archie finché non vengono classificati dall'admin.
- Nessun interruttore separato «seguito da Biotron»: **seguito ⇔ vendor in elenco**.

### Contesto Archie vs Portal

- «Contesto Archie» = la sessione **non** ha `ambito == "portal"` (`portal.permissions.SESSION_AMBITO_KEY`).
  Si guarda l'ambito e non `_bypasses_portal_scope`, perché quest'ultima è vera anche per un superuser che
  lavora dal Portal: lì deve continuare a vedere tutto.
- Utente Portal puro: sempre contesto Portal (nessun filtro vendor, scoping cliente come oggi).

### API `/api/devices/`

- In contesto Archie il queryset aggiunge `vendor__in=vendor_list()`: lista, dettaglio, modifica,
  eliminazione, ripristino, cestino. Un device non seguito risponde **404** da Archie.
- `vendor` nel serializer, in lettura e scrittura. Scrittura:
  - da Archie: **obbligatorio in creazione**; il valore deve essere nell'elenco (stesso messaggio dei
    Contratti, «Scegli un vendor dall'elenco.»); in modifica può cambiare solo verso un'altra voce
    dell'elenco o restare uguale. Svuotarlo da Archie non è previsto (si smette di seguire dall'admin).
  - dal Portal: il campo è **ignorato** (né letto né scritto dal Portal), così il Portal non può staccare un
    device da Archie.
- Filtro `?vendor=<nome>`, ordinamento `vendor`.
- **Campi scrivibili da Archie** (allargati rispetto a oggi): `customer` (solo in creazione), `site`,
  `type`, `status`, `manufacturer`, `model`, `serial_number`, `note`, `vendor`, **`reparto`, `room`,
  `location`** (sempre, indipendentemente dal Portal). Restano **solo Portal**: `inventario`, `ip`,
  `aetitle`, `vlan`, `wifi`, `rispacs`, `dose`, configurazione WiFi, collegamenti RIS/PACS, anagrafiche
  tipi/produttori. Oggi la limitazione sta nel frontend (`DEVICE_BASE_FIELDS`); qui va **anche** applicata
  sul server in contesto Archie (i campi solo Portal inviati da Archie vengono ignorati o rifiutati: scelta
  del builder, purché non vengano mai scritti).
- Seriale: il vincolo `ux_devices_serial_active` è globale. Se da Archie si crea un device con un seriale già
  presente (magari un device del Portal non seguito, invisibile), il messaggio dice: «Esiste già un device
  con questo seriale: se è un device del Portal non ancora seguito, assegnagli il vendor dall'admin.»

### Contratti

- Il selettore dei device del contratto legge `/api/devices/`: mostra solo i device seguiti.
- Un contratto già collegato a un device che poi perde il vendor lo **mostra ancora** nel dettaglio
  (`devices_detail` viene dal contratto, non da `/api/devices/`) e non lo stacca; non è selezionabile per
  collegamenti nuovi. Il serializer del contratto accetta nei `devices` quelli già collegati più quelli
  seguiti; un device non seguito aggiunto ex novo → 400.

### Admin Django (`device/admin.py`, `DeviceAdmin`)

- `list_display` con **Vendor modificabile in elenco** (`list_editable`), scelte = voci dell'elenco più
  «—» (vuoto) e il valore attuale se fuori elenco.
- `list_filter`: cliente, vendor (con «Senza vendor» e «Fuori elenco»), tipo; `search_fields`: seriale,
  modello, inventario, cliente.
- Azioni: «Imposta vendor…» (pagina intermedia con la scelta dalla lista) e «Togli il vendor».
- Ogni cambio di vendor dall'admin scrive un evento nell'**Audit** di Archie (`log_event`, azione `update`,
  `changes={"vendor": {"from", "to"}}`), come una modifica dall'app.

### Frontend Archie

- **Pagina Device** (`/devices`, voce di menu nel gruppo Anagrafiche accanto a Inventari; permesso
  `device.view_device`; non spegnibile, come Inventari): elenco con le colonne Cliente, Sito, Tipo,
  Produttore, Modello, Seriale, Vendor, Stato, Reparto; filtri da intestazione (cliente, vendor, tipo,
  stato); ricerca; «Nuovo device» con `device.add_device`.
- **Finestra del device** (`RecordModal`, lettura poi «Modifica» dal ⋯, come l'inventario):
  - *Identità*: cliente (link), sito, tipo, produttore (col logo se c'è), modello, seriale, vendor, stato,
    note — modificabili.
  - *Dove si trova*: reparto, stanza/sala, posizione — modificabili.
  - *Dal Portal* (sola lettura, con la nota «Si modificano dal Portal»): numero di inventario, IP, AE title,
    VLAN, WiFi sì/no, RIS/PACS sì/no con i sistemi collegati, DoseSR. Niente segreti WiFi.
  - *Contratti*: i contratti che lo coprono (link).
- **Finestra del cliente**: la sezione Device mostra i device seguiti e ha «Aggiungi device» anche quando il
  cliente non ne ha ancora (oggi la sezione compare solo se ce ne sono).
- **Modulo nuovo/modifica device** (`DeviceDialog`): vendor obbligatorio dall'elenco `/api/vendors/`;
  reparto, stanza, posizione aggiunti; `DEVICE_BASE_FIELDS` aggiornato di conseguenza (senza `inventario`).
- I device creati da Archie per un cliente col Portal compaiono anche nel Portal (scoping per cliente già
  esistente), con i campi solo Portal vuoti da completare lì.

### Frontend Portal

- Nessun cambiamento visibile. Il Portal non invia mai `vendor`.

### Test e rilascio

- Backend: regola di visibilità (Archie vede solo vendor in elenco; Portal vede tutto; superuser col Portal
  vede tutto; device non seguito → 404 da Archie); vendor obbligatorio/in elenco in creazione; campi solo
  Portal non scritti da Archie; Portal non scrive `vendor`; seriale duplicato con il messaggio nuovo;
  contratto con device che perde il vendor; admin: azione multipla e Audit.
- Frontend: finestra del device (sezioni, sola lettura del Portal), modulo con vendor obbligatorio, sezione
  Device del cliente vuota con «Aggiungi device».
- CHANGELOG `[Unreleased]` con **Dopo il deploy**: `migrate`; dall'admin Django assegnare il vendor ai
  device del Portal seguiti da Biotron (prima di farlo in Archie non si vede nessun device).
- Catena di verifica di `CLAUDE.md`; rebuild dello stack dev; aggiornare in `CLAUDE.md` la regola sulla
  esclusività dei campi Device.

## Scelte di dettaglio (decise da chi ha scritto il design, dopo la lettura del builder)

1. **Endpoint collegati**: `DeviceWifiViewSet`, `DeviceRispacsViewSet` e ogni altro endpoint che espone un
   device a Archie applicano la stessa regola in contesto Archie (`device__vendor__in=vendor_list()`). La
   finestra del device legge da lì i RIS/PACS collegati in sola lettura.
2. **Ambito**: il Portal ha un suo dominio e un suo cookie di sessione (`SESSION_COOKIE_DOMAIN` non
   impostato), e chi entra dal Portal fa il login con `ambito="portal"`. Una sessione interna senza
   `ambito="portal"` è quindi sempre Archie: la regola sull'ambito basta. La 404 vale per **tutte** le
   operazioni da Archie, compresi cestino, ripristino ed eliminazione definitiva.
3. **Campi solo Portal inviati da Archie**: vengono **ignorati** in silenzio (il frontend non li manda mai).
   `site`, `type`, `status` restano obbligatori come oggi: il modulo di Archie li chiede.
4. **Seriale duplicato**: il messaggio nuovo vale solo in contesto Archie, sia in creazione sia in modifica,
   in entrambi i punti (`validate` e mappa degli `IntegrityError`); il Portal tiene il messaggio di oggi.
5. **`vendor` nel Portal**: assente dalle risposte in contesto Portal e ignorato in ingresso.
6. **Contratto con un device non più seguito**: nel dettaglio del contratto il device compare come testo,
   **senza link** (aprirlo da Archie darebbe 404).
7. **Permessi**: la pagina Device usa `device.view_device` / `add_device` / `change_device`; nel
   **Dopo il deploy** si aggiunge: controllare che i gruppi dei tecnici abbiano questi permessi.
8. **Audit dall'admin**: un evento per device, anche per le azioni multiple e per «Togli il vendor»
   (`to: ""`), con la stessa forma degli eventi di modifica dei device fatti dall'app.

## Lasciato a chi costruisce

Nomi dei componenti e dei test, posizione esatta della voce di menu, come rendere il filtro «Fuori elenco»
nell'admin, dettagli grafici della finestra (riusando `ui/campo/RecordParts`).
