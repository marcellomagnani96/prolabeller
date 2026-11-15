# M3 — Propagazione temporale + revisione — Design

Stato: deciso in chat il 2026-11-14/15 (grilling in 4 giri + layout di prova, scelta la versione 1).
Specifica generale: `../../../../human/PLAN.md`. Layout scelto: `../../../../human/mockups/2026-11-15_m3-layout-prova.html`, versione 1.

## Obiettivo
Partire dai frame etichettati dall'utente e far proporre a SAM 2.1 video le stesse strutture sui frame vicini,
poi rivederle in fretta. Due usi, sempre disponibili:
- **dal frame corrente**: etichettare gli stessi frame di oggi, ma più in fretta;
- **su un intervallo** scelto dall'utente: ottenere tutti i frame tra due frame etichettati (dataset denso).
  Lecito solo se il team divide train/test **per video** (domanda aperta nel PLAN; l'utente è quasi sicuro di sì).

## Decisioni
| Tema | Decisione |
|---|---|
| Comandi | Due comandi separati, sempre disponibili. Nessuna impostazione che cambia il significato di un tasto. |
| Tasti e bottoni | **Ogni comando da tastiera ha anche un bottone sullo schermo.** `P` passa alla propagazione: lo strumento Poligono (era `P` da M1) si sposta su **`D`** (*draw*), deciso dall'utente il 2026-11-15. |
| Dal frame corrente | `P` / bottone "Propagate forward" = avanti; `Shift+P` / "Propagate back" = indietro. N frame, predefinito **10**, campo regolabile accanto ai bottoni (1–100, ricordato sul computer). Si ferma prima di un frame dell'utente. |
| Intervallo | `[` / "Inizio" sul primo frame, `]` / "Fine" sull'ultimo, poi "Propaga intervallo". Intervallo evidenziato sulla timeline. Inizio e fine devono essere frame dell'utente. Ogni tratto tra due frame dell'utente consecutivi dentro l'intervallo viene riempito **da entrambi i lati**. Solo il video corrente. |
| Intervalli lunghi | Nessun limite. Se un tratto da riempire supera **30 frame**, avviso "Intervallo lungo… il risultato può essere meno affidabile" e si propaga solo dopo conferma. |
| Scelta strutture | Ogni propagazione apre prima un popup con le strutture (tag) presenti nei frame di partenza, tutte spuntate; l'utente toglie quelle da non propagare. |
| Durante il calcolo | L'app aspetta: finestra con barra di avanzamento ("Frame k di n") e **Cancel** (`Esc`). Annullando si butta via tutto: nessun frame cambia. |
| Fine calcolo | Messaggio con il riepilogo (frame propagati, sospetti). La revisione si apre sul primo sospetto. |
| Undo | `⌘Z` / bottone Undo della toolbar annulla l'intera propagazione in un passo, dopo la conferma **"Sei sicuro di voler annullare la propagazione?"**. Non annulla mai le revisioni già fatte. |
| Sovrascrittura | Una propagazione scrive solo su frame vuoti o su frame propagati **non ancora rivisti** (anche rifiutati). Mai sui frame dell'utente, mai su frame accettati o corretti. |
| Frame "dell'utente" | Disegnato dall'utente con qualunque strumento (o venuto da VoTT), oppure propagato e poi **accettato** o **corretto**. Valgono come punto di partenza per `P` e come inizio/fine intervallo. Il sidecar conserva che erano propagati. |
| Revisione | Versione 1 del layout: striscia sotto la timeline, un quadratino per frame propagato. |
| Accetta / rifiuta | Per **frame intero**: `Invio` / "Accept", `Canc` / "Reject" (toglie tutte le regioni del frame). Per una sola struttura sbagliata la si modifica o cancella: il frame diventa "corretto". `Canc` con una regione selezionata cancella solo quella (come oggi); senza selezione rifiuta il frame. `Invio` accetta solo con lo strumento Select e niente in sospeso da confermare. Accept e Reject si annullano con `⌘Z` come le altre modifiche. |
| Rifiuto | Non permanente: una nuova propagazione sul tratto riempie di nuovo il frame, che torna "da rivedere". |
| Promote & re-propagate | Bottone "★ Promote & re-propagate": il frame corrente diventa frame dell'utente e si ripropagano i frame non rivisti **prima e dopo**, fino ai frame dell'utente più vicini (stesso popup strutture). |
| Sospetti | (a) SAM poco sicuro; (b) area di una struttura cambiata di colpo rispetto al frame prima, o struttura sparita. In revisione vengono per primi; il riquadro del video ha il **bordo rosso** e un cartellino col motivo. |
| Modello | Lo stesso SAM 2.1 di M2 (large con MPS/CUDA, base+ su CPU, tendina di M2), predittore video della libreria `sam2`. Valutato SAM 3.1 (marzo 2026): sul Mac solo tramite port MLX non ufficiali, ~2,5 s/frame contro 0,48, prompt da maschera non verificato → non ora. Il modello sta dietro un'interfaccia piccola (un solo modulo), così SAM 3.x o le varianti di memoria di SAM 2.1 (SAMURAI, DAM4SAM…) si possono provare cambiando solo quel modulo. Da riconsiderare in M4. |

## Uso nell'editor (layout versione 1)
### Barra di propagazione
Sopra il video, sempre visibile quando un video è aperto:
`DA QUESTO FRAME  [◀ Propagate back ⇧P] [Propagate forward ▶ P]  N [10]  |  INTERVALLO  [Inizio [] [Fine ]] [Propaga intervallo]`
- "Propagate…" è disattivato se il frame corrente non è un frame dell'utente con almeno una regione
  (spiegazione nel suggerimento del bottone).
- "Inizio"/"Fine" su un frame che non è dell'utente → messaggio "L'inizio dell'intervallo deve essere un tuo frame etichettato".
  Fine prima di inizio → i due vengono scambiati. "Propaga intervallo" è attivo solo con inizio e fine scelti;
  `Esc` (o un clic su "Inizio" già scelto) toglie la selezione.

### Popup strutture
Titolo con cosa sta per succedere ("Propagate forward · 10 frames", "Propaga intervallo · frame 100–160").
Elenco dei tag presenti nei frame di partenza (colore + sigla + nome), tutti spuntati. `Invio` / "Propagate", `Esc` / "Cancel".
Senza nessuna spunta il bottone è disattivato.

### Banner del frame
Sostituisce LABELLED/UNLABELLED: `KEY FRAME` (frame dell'utente), `PROPAGATED` (da rivedere o sospetto),
`PROPAGATED · ACCEPTED`, `PROPAGATED + CORRECTED`, `PROPAGATED · REJECTED`, `UNLABELLED`.

### Striscia di revisione
Sotto la timeline. Mostra i frame propagati del video corrente in ordine di tempo, con i frame dell'utente come
linee blu tra un tratto e l'altro; scorre in orizzontale e resta centrata sul frame corrente.
- Colori: grigio da rivedere · rosso sospetto · verde accettato · giallo corretto · barrato rifiutato.
- Contatori: "n da rivedere · n sospetti · n accettati · n corretti · n rifiutati".
- Filtri: Tutti / Da rivedere / Solo sospetti (gli esclusi restano visibili, sbiaditi).
- Clic o trascinamento sulla striscia = vai al frame; `←/→` come oggi.
- Bottoni sulla riga della striscia: "✓ Accept", "✕ Reject", "★ Promote & re-propagate".
- Dopo Accept/Reject si passa al prossimo frame da rivedere secondo il filtro. Dopo una propagazione con sospetti
  il filtro parte da "Solo sospetti"; finiti i sospetti passa da solo a "Da rivedere".
- Modificare a mano una regione di un frame propagato (vertici, cancella, aggiungi) lo rende "corretto".

### Conferme e avvisi
- Undo di una propagazione: "Sei sicuro di voler annullare la propagazione?" + quanti frame verranno tolti;
  i frame rivisti nel frattempo restano. "No, tieni" / "Sì, annulla propagazione".
- Intervallo con un tratto oltre 30 frame: avviso con la lunghezza in frame e secondi, "Cancel" / "Propaga comunque".

## Motore
Nuovo modulo `engine/src/prolabeller/seed/propagate.py` (accanto a SAM di M2, stesso modello caricato una volta sola).
Tutto ciò che è specifico di SAM 2.1 video sta in un'unica classe con un'interfaccia minima
(`track(frames, start_masks_by_tag, direction) -> per frame: mask_by_tag + confidenza`): il resto del motore non importa `sam2`.
1. **Tratti**: dati i frame di partenza, il comando calcola la lista dei tratti da riempire e le direzioni
   (avanti da sinistra, indietro da destra, o entrambe). Logica pura, testabile senza SAM.
2. **Oggetti**: ogni tag spuntato è un oggetto SAM; la sua maschera di partenza è l'unione dei poligoni di quel tag
   nel frame di partenza.
3. **Calcolo**: frame decodificati solo con PyAV sulla griglia a 15 fps del progetto; predittore video SAM 2.1.
   Con due lati, per ogni frame e oggetto vale il risultato del frame di partenza **più vicino** (a pari distanza quello prima).
4. **Poligoni**: `mask_to_polygons` di M2 con lo stesso Detail (slider di M2, predefinito 30). Maschera vuota → nessun poligono per quella struttura in quel frame, frame segnato sospetto ("struttura sparita").
5. **Sospetti**: confidenza SAM sotto soglia, oppure area che cambia oltre una soglia rispetto al frame prima
   (soglie fissate nella prova di fattibilità sul video reale, all'inizio circa ×1,5 / ÷1,5). Il motivo è salvato.
6. **Annullamento**: il calcolo gira nel thread di lavoro di M2 e controlla una richiesta di stop tra un frame e l'altro.
   Nulla viene scritto finché il calcolo non finisce.

### RPC
- `propagate_start(video_id, sources: [t], targets: [[t_from, t_to]], tags, detail)` → risposta asincrona a fine lavoro:
  `{run_id, frames: [{t, polygons_by_tag, suspicious, reason}], ms}` oppure `{cancelled: true}`. Il motore
  ricontrolla la regola di sovrascrittura e salta i frame non scrivibili.
- `propagate_progress()` → `{done, total}`: interrogato dall'app per la barra.
- `propagate_cancel()` → `{ok}`.
- `propagate_apply(video_id, run_id)` → scrive in un colpo i frame del risultato (file VoTT + sidecar) e restituisce
  lo stato prima di ogni frame, per l'Undo dell'app (un solo passo nella cronologia esistente).
- `set_review_state(video_id, t, state)` → `accepted` / `rejected` / `todo`; `rejected` toglie le regioni del frame.
  "Corretto" lo segna da solo `set_frame_regions` quando cambia un frame propagato.

### Salvataggio e export
- I frame propagati vengono scritti nel progetto VoTT come regioni normali appena la propagazione è applicata:
  il formato VoTT non cambia e il progetto si riapre in VoTT.
- I frame rifiutati restano senza regioni nel file VoTT.
- Export: opzione "save all" (predefinita, include i propagati non rivisti) oppure "save reviewed only"
  (solo frame dell'utente, accettati e corretti). Scelta nella finestra di export, ricordata per progetto.

## Sidecar e log
- `frames[id].propagation`: `{run_id, from_t, state: todo|accepted|corrected|rejected, suspicious, reason, model, device}`.
- `regions[id].tool`: anche `propagated`; `regions[id].edited` come in M1.
- Log aggregato per frame: secondi di revisione, esito (accettato/corretto/rifiutato).
- Per ogni run: frame propagati, sospetti, tempo di calcolo, N o intervallo, tag scelti.

## Anche in M3 (rimasti da M2)
- Errore di caricamento SAM: bottone "Retry" invece di dover riavviare l'app.
- Cambio di taglia del modello: svuotare la cache MPS.

## Errori
- SAM non disponibile → bottoni di propagazione disattivati con la stessa spiegazione di M2.
- Errore durante il calcolo → messaggio, nessun frame cambiato.
- Memoria: i tratti si calcolano uno alla volta; un tratto molto lungo tiene i frame in memoria normale e non sulla GPU.

## Test
- **Prova di fattibilità (primo task)**: predittore video SAM 2.1 su MPS con frame da PyAV (non da cartella di JPEG);
  stesso modello usato anche per lo strumento seme senza caricarlo due volte; tempo per frame su un video reale;
  scelta delle soglie dei sospetti guardando i risultati con l'utente.
- **Automatici, dati sintetici**: calcolo dei tratti (avanti, indietro, intervallo, fermata sui frame dell'utente,
  frame non scrivibili saltati); scelta del lato più vicino; sospetti da area; stati di revisione e regola di
  sovrascrittura nel sidecar; export "save reviewed only"; propagazione di un disco che si sposta (SAM, saltato senza pesi);
  RPC con SAM finto (avanzamento, annullamento); app (vitest): popup, striscia, filtri, Undo con conferma.
- **Formato**: frame propagati salvati ed esportati come quelli di M1; golden test VoTT invariati.
- **Accettazione utente**: propagare dal frame corrente e su un intervallo in un video reale, rivedere, esportare,
  riaprire in VoTT (ProLabeller chiuso).

## Fuori da M3
Propagazione in sottofondo, più video in un colpo, rifiuto ricordato per singola struttura, rifinire poligoni
esistenti con SAM, installer (M4).
