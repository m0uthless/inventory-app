# Lato predefinito IT Asset / Device per gruppo e utente

Data: 2026-11-23 · Stato: approvato da Fede (23/11) · Segue: `2026-11-22-device-maintenance-design.md`

## Perché

In Biotron ci sono due squadre tecniche, IT e Device, che lavorano quasi sempre su cose diverse; coordinatori
e ufficio seguono entrambe. Fede ha scartato di separare i permessi (tutti vedono IT Asset e Device): vuole
solo che ognuno apra Site Repository e Manutenzione già sul lato che gli serve.

## Obiettivi

1. Un **lato predefinito** (IT Asset o Device) impostabile **per gruppo** e **per utente**.
2. In **Site Repository** e nelle tre pagine **Manutenzione** (Scadenze, Piani, Rapportini) la pagina si apre
   **sempre** sul lato predefinito; l'interruttore cambia lato solo per la visita (finché si resta nella
   pagina). L'ultima scelta **non** si ricorda più nel browser (decisione di Fede).
3. Un link con il lato nell'indirizzo (`?lato=device|inventory`, es. dalla notifica di un device o da
   «Apri il piano») apre quel lato, come oggi.

## Non obiettivi

- Nessuna restrizione: chi può vedere i device li vede come oggi (`device.view_device`). Chi non ha quel
  permesso non vede l'interruttore e resta su IT Asset anche con predefinito Device (va dato il permesso).
- Nessuna preferenza scelta dall'utente da sé (Profilo): la impostano gli amministratori degli utenti.

## Regole (proposte di Claude, accettate con la scelta A)

- Valori: utente «Come il gruppo» (default) / «IT Asset» / «Device»; gruppo «Nessuno» (default) /
  «IT Asset» / «Device».
- Precedenza: impostazione dell'utente > gruppi. Se l'utente è «Come il gruppo»: se i suoi gruppi che hanno
  un lato indicano tutti lo stesso, vale quello; se indicano lati diversi o nessuno → IT Asset.
- Lo calcola il server e lo manda in `GET /api/me/` (campo `default_asset_side`: `inventory` | `device`).

## Approcci considerati (scelto: A)

- **A · Nelle finestre di utente e gruppo** — campo nel profilo utente e un piccolo dato nuovo collegato al
  gruppo, modificati nelle finestre Utente e Gruppo che esistono già. **Scelto da Fede.**
- B · Elenco dei gruppi in «Impostazioni di Archie» — niente tabella nuova, ma la scelta sta lontana dal
  gruppo e richiede anche il permesso sulle Impostazioni.

## Progetto

- **Modello (`core`)**: `UserProfile.default_asset_side` (`""` = come il gruppo, `inventory`, `device`);
  nuovo `GroupProfile` (OneToOne con `auth.Group`, `default_asset_side`: `""` = nessuno, `inventory`,
  `device`). Migrazione nuova.
- **API**: il campo nella lettura/scrittura di utenti e gruppi in `core/admin_users_api.py` (stessi permessi
  di oggi per gestire utenti e gruppi, con Audit come gli altri campi); `default_asset_side` calcolato in
  `/api/me/`.
- **Frontend**: campo «Lato predefinito» nelle finestre Utente e Gruppo (`features/users/`);
  `useMtTarget` (Manutenzione) e il modo del Site Repository partono da `?lato=` se c'è, altrimenti dal
  predefinito di `me`; niente più `localStorage` per il lato (si tolgono `archie-maintenance-target` e
  `archie-siterepo-mode`).
- **Test**: precedenza utente/gruppi (gruppi concordi, discordi, nessuno), `/api/me/`, scrittura da
  utenti e gruppi con i permessi; frontend: pagina che apre sul predefinito, `?lato=` che vince,
  nessuna memoria tra le visite.

## Lasciato a chi costruisce

Nomi interni, come mostrare il campo nelle due finestre (in linea con gli altri campi), l'eventuale
voce nell'Audit dei gruppi se oggi non c'è.
