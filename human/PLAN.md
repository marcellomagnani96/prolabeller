# ProLabeller — Specifica (v1)

Stato: approvata il 2026-11-09 (sessione di grilling). Progetto collegato: AI-01 · AENEAS.

## Obiettivo
1. Strumento interno per labellare il dataset AENEAS più velocemente di VoTT.
2. Strumento con valore scientifico: registra tempi e interazioni fin dall'inizio, per un paper
   sull'efficienza del labeling assistito (VoTT vs ProLabeller).

Non è (per ora) un prodotto distribuito ai centri esterni.

## Vincolo non negoziabile: compatibilità VoTT 2.2.0
- ProLabeller **legge e scrive** il formato progetto VoTT (`<nome>.vott` + `<assetId>-asset.json`):
  un fellow può riaprire in VoTT un progetto toccato da ProLabeller e viceversa.
- L'export (`vott-json-export/<nome>-export.json` + `<video>.mp4#t=<ts>.jpg`) è **identico** a quello di VoTT.
- Regioni: `POLYGON` con `points` e `boundingBox` (il modello YOLO usa i bounding box).
- Test di accettazione: riaprire i video AENEAS già labellati, ri-esportarli, ottenere un export
  identico (JSON) e immagini corrispondenti agli stessi frame; il progetto si riapre in VoTT.
- Dettagli del formato: vedi `../claude/docs/vott-format.md`.

## Architettura
- App desktop **Electron** (UI TypeScript/React, più sottile possibile) + **motore Python**
  (video via PyAV/ffmpeg, PyTorch, SAM 2.1, formato VoTT, export).
- Comunicazione UI↔motore via **stdio** (JSON-RPC su righe), nessun server/porta localhost visibile.
- Tutto in **locale** sul PC del fellow. Accelerazione MPS (Apple Silicon) e CUDA (NVIDIA), fallback CPU.
- Motore AI dietro un'interfaccia separata (in v2: calcolo remoto su workstation).
- UI in **inglese**. Prima macOS (Apple Silicon), poi Windows.

## Funzionalità
### Labels
- Sezione "Labels": un file master unico con tutte le etichette, suddivise per approccio
  (pterionale, endoscopico, retrosigmoideo…), caricato una volta.
- Creando un progetto si sceglie l'approccio → compaiono le sue etichette (preset).
- Ricerca rapida, hover con nome esteso, colori fissi, preset modificabili.
- Il master è gestito da una persona; il progetto registra la versione del master.
- Aggiornamento del master: se apri un progetto impostato con una versione più vecchia del master importato,
  ProLabeller mostra cosa cambierebbe (label nuove, colori) e chiede se aggiornare. Non rinomina e non rimuove
  mai tag; le label uscite dal master restano, segnalate ⚠. Se non cambia nulla (es. solo categorie o tasti)
  registra la nuova versione senza chiedere.
- Tag aggiunti fuori master: consentiti per progetto ma **segnalati esplicitamente**.
- Nell'export restano le sigle (`name`) come oggi.

### Labeling manuale agevolato
1. Copia poligoni dal frame precedente (copy-forward).
2. Tag da tastiera (1–9 + ricerca per sigla).
3. Navigazione: frame per frame a 15 fps, salto al frame labellato successivo, timeline con marker per struttura.
4. Editing vertici (aggiungi/togli/trascina).
5. Lazo/pennello a mano libera → poligono.
- Multi-clip: più video in un progetto.

### Strumento seme
- SAM (clic positivi/negativi) **oppure** region growing classico con slider di tolleranza.
- Output: poligono modificabile, semplificato (default ~20–40 vertici, slider).
- Convenzione: si contorna solo il **visibile**; struttura spezzata → più poligoni con lo stesso tag;
  buchi piccoli chiusi automaticamente (VoTT non supporta buchi).

### Propagazione temporale (opzionale, attivabile)
- Tra keyframe, avanti e indietro (SAM 2.1 video).
- Banner chiaro: **KEY FRAME** vs **PROPAGATED** (e "propagated + corrected").
- Coda di revisione: accept / correct / reject, frame sospetti segnalati e prioritari.
- Pulsante esplicito "Promote to keyframe & re-propagate".
- Salvataggio: "save all" (default per ora) oppure "save reviewed only".

### Metadati e log
- Un solo sidecar per progetto `<nome>.prolabeller.json` (VoTT lo ignora): provenienza frame,
  ID annotatore (pseudonimo), versione master label, tag fuori master, log aggregato.
- Log **aggregato per poligono/frame** (tempo attivo, clic, vertici, strumento, correzioni): leggero.
  Modalità verbose (eventi grezzi) solo in v2, per sessioni di studio.
- Export identico a VoTT per default; sidecar incluso solo con opzione "include metadata".

## Milestone
- **M0** Fondamenta e compatibilità: app Electron + motore Python, apertura multi-clip,
  griglia 15 fps, navigazione/timeline, visualizzazione label esistenti, import/export VoTT.
- **M1** Manuale agevolato + Labels + autosave + log aggregato.
- **M2** Strumento seme (SAM + region growing). ✅ Completato il 2026-11-11 (design: `../claude/docs/superpowers/specs/2026-11-11-m2-seed-tool-design.md`).
- **M3** Propagazione + revisione. ✅ Completato il 2026-11-16 (design: `../claude/docs/superpowers/specs/2026-11-15-m3-propagation-design.md`).
- **M4** In corso dal 2026-11-16 (design: `../claude/docs/superpowers/specs/2026-11-16-m4-restyle-design.md`).
  1. Nuovo aspetto, scelto pezzo per pezzo dall'utente con un pannello di prova (caratteri, colori, icone, forme,
     disposizione) e comportamenti da app Mac nativa (barra del titolo, menu, finestre, trackpad), più tasti dei
     comandi modificabili in Settings → Keyboard. ✅ Completata il 2026-11-17.
  2. Pacchetto (design: `../claude/docs/superpowers/specs/2026-11-17-m4-package-design.md`): prima un `.dmg` per Mac
     con chip M (tutto dentro, anche Python e i modelli SAM), poi prova di SAM sul Neural Engine, poi Windows.
- **v2** Confronto inter-annotatore (Dice/IoU), pre-label con YOLO AENEAS, calcolo remoto, log verbose,
  SAM 2.1 riallenato sulle etichette AENEAS (idea del 2026-11-15). SAM 3.x da riconsiderare in M4.

## Metodo
- git dal giorno 1, repo privato GitHub. Test automatici sulle parti critiche.
- Fine di ogni milestone: walkthrough del codice Python + piccole modifiche fatte dall'utente.
- **Dati paziente mai nel repo**: video, frame, progetti reali e ID dei casi restano fuori da git.
  I test su dati reali leggono un percorso da variabile d'ambiente.

## Domande aperte (da chiedere al team che allena il modello)
1. Lo split train/test è per video/paziente o per frame?
2. Lo script VoTT→YOLO legge solo `boundingBox` o anche `points`?
