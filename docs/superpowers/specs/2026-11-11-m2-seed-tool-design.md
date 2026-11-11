# M2 — Strumento seme (SAM 2.1 + region growing) — Design

Stato: approvato in chat il 2026-11-11 (brainstorming). Specifica generale: `docs/spec.md`.

## Obiettivo
Contornare una struttura con pochi clic invece di disegnarla vertice per vertice, ottenendo un
poligono VoTT normale e modificabile. Due strumenti: **SAM 2.1** (AI) e **region growing** (classico).

## Decisioni
| Tema | Decisione |
|---|---|
| Hardware fellow | Soprattutto Mac Apple Silicon; una minoranza di portatili solo CPU. |
| Modello | SAM 2.1 **large** con MPS o CUDA; **base+** sulla sola CPU (se le misure dicono che è troppo lento → small, segnalandolo). Tendina nella barra dello strumento SAM per cambiare taglia a mano (mostra solo le taglie installate; scelta ricordata sul computer). |
| Libreria | Libreria ufficiale Meta `sam2` su PyTorch (la stessa servirà alla propagazione video in M3). Scartati: `transformers` (nessun vantaggio), ONNX/CoreML (propagazione video difficile da convertire). |
| Pesi | **Inclusi nel pacchetto** (installer M4): funziona offline, non dipende da server esterni, tutti usano lo stesso modello (confrontabilità per il paper). Dimensioni circa: large 860 MB, base+ 310 MB (installer ≈ +1,2 GB). In sviluppo: scaricati una volta in `~/.cache/prolabeller/models/` (fuori dal repo e fuori da iCloud; `PROLABELLER_MODELS_DIR` per cambiarla, l'installer M4 la userà). Nessun download dall'app. |
| Prompt SAM | Clic positivi, clic negativi, **rettangolo**. "Rifinisci un poligono esistente con SAM" rimandato a M3. |
| Region growing | Strumento completo accanto a SAM (non solo ripiego). |

## Uso nell'editor
### SAM — tasto `A`, pulsante "SAM"
- Attivando lo strumento il frame viene "letto" (encoding dell'immagine, ~1 s, scritta *Reading frame…*).
  Finché lo strumento è attivo, ogni frame su cui ci si ferma viene letto automaticamente.
- **Clic** = punto positivo (verde) · **⌥+clic** = punto negativo (rosso) · **trascinare** = rettangolo
  (uno solo; un nuovo trascinamento lo sostituisce).
- Dopo ogni input compare l'**anteprima** tratteggiata, nel colore della label attiva.
- **Invio** conferma: diventa poligono/i con la label attiva, editabili come in M1. **Esc** annulla,
  **Backspace** toglie l'ultimo input. Cambiare frame o strumento annulla l'anteprima non confermata.
- Senza label attiva, Invio non conferma e mostra "Pick a label first" (l'anteprima resta, basta scegliere
  la label e premere di nuovo Invio).
- Slider **Detail** = numero di vertici per pezzo (predefinito 30, da 10 a 80), aggiorna l'anteprima dal vivo.
- La conferma è un solo passo di Undo.

### Region growing — tasto `G`, pulsante "Grow"
- **Clic** = seme; l'area cresce ai pixel connessi di colore simile (spazio colore Lab, dopo leggera sfocatura).
- Slider **Tolerance** dal vivo; slider **Detail** condiviso con SAM. Un nuovo clic sostituisce il seme.
- Invio / Esc / Undo come SAM.

### Convenzioni applicate automaticamente (da `docs/spec.md`)
- Struttura spezzata → più poligoni con la stessa label.
- Buchi piccoli chiusi (VoTT non supporta buchi); i buchi grandi vengono chiusi anch'essi, perché un poligono
  VoTT non può averne: il contorno è sempre quello esterno.
- Pezzi minuscoli scartati (area < 0,05% del frame).
- Ogni poligono ha almeno 3 vertici e i punti restano dentro l'immagine.

## Motore
Nuovo pacchetto `engine/src/prolabeller/seed/`:
1. **`masks.py`** — `mask_to_polygons(mask, detail) -> list[list[Point]]`: contorni esterni, scarto dei pezzi
   minuscoli, semplificazione fino a `detail` vertici per pezzo, coordinate in pixel del frame. Puro, usato da entrambi.
2. **`grow.py`** — `grow(image, seed, tolerance) -> mask`. Puro (numpy + OpenCV).
3. **`sam.py`** — `SamSeeder`: sceglie device (MPS → CUDA → CPU) e taglia; carica il modello solo al primo uso;
   `prepare(frame_key, image)` calcola e tiene in memoria l'encoding del frame corrente;
   `predict(points, labels, box) -> mask`.

Dipendenze nuove: `torch`, `sam2` (Meta), `opencv-python-headless`. PyTorch viene importato **solo al primo
uso di SAM**, così l'avvio dell'app resta veloce.

### RPC
- `seed_status()` → `{device, model, ready}`.
- `seed_prepare(video_id, t)` → avvia la lettura del frame. Lavora in un thread separato del motore: la
  navigazione non si blocca. Una richiesta per un frame nuovo rende obsolete quelle precedenti
  (scorrendo veloce si legge solo il frame su cui ci si ferma).
- `seed_sam(video_id, t, points, labels, box, detail)` → `{polygons}` (attende la lettura del frame se ancora in corso).
- `seed_grow(video_id, t, seed, tolerance, detail)` → `{polygons}`.

Il motore restituisce poligoni, non maschere. La conferma passa dalla `set_frame_regions` esistente: il formato
VoTT è invariato, un poligono SAM è un normale `POLYGON` con `points` e `boundingBox`.

### Errori
- Pesi mancanti o non leggibili → `seed_status` lo dice; pulsante SAM disattivato con spiegazione
  ("SAM model not found"). Grow resta disponibile.
- Errore durante la previsione → messaggio nell'editor, nessuna modifica al frame.
- Nessuna rete: il motore non scarica nulla e non apre porte.

## Log (sidecar, aggregato)
- `regions[id].tool`: anche `sam` e `grow`.
- `regions[id].seed`: per SAM `{positive, negative, box, wait_ms, model, device}`; per Grow `{tolerance, adjustments}`.
- `regions[id].edited`: già presente (M1) — dice se il poligono è stato corretto a mano dopo il seme.
- `model` e `device` stanno nel `seed` di ogni poligono SAM: servono a confrontare i tempi tra macchine.

## Test
- **Automatici, immagini sintetiche (nessun dato paziente)**:
  - `masks`: cerchio → 1 poligono; due macchie → 2; anello → 1 senza buco; puntino scartato; vertici ≤ `detail`;
    punti dentro l'immagine; ≥ 3 vertici.
  - `grow`: disco colorato su sfondo rumoroso trovato (IoU > 0,9); area non decrescente al crescere della tolleranza.
  - `sam`: disco bianco su nero, clic al centro → IoU > 0,9 col disco. Saltato se i pesi mancano.
  - RPC: flusso seed con SAM finto (stub); prepare obsoleto scartato.
  - App (vitest): stato di clic/rettangolo/anteprima, conferma con label attiva, Undo, statistiche del log.
  - Formato: poligoni seed salvati ed esportati come quelli di M1.
- **Prova di fattibilità (primo task)**: installare `sam2`, verificare MPS sul Mac dell'utente, misurare
  large e base+ (anche forzando la CPU). Se i tempi divergono molto dalle stime (~1 s/frame large su M4 Pro),
  si ridiscute prima di proseguire.
- **Dati reali** (percorso da variabile d'ambiente): script che misura i tempi su un video AENEAS; stampa solo
  numeri, non salva nulla nel repo.
- **Accettazione utente**: labellare strutture con SAM e Grow su un video reale, esportare, riaprire in VoTT
  (ProLabeller chiuso).

## Fuori da M2
Rifinire poligoni esistenti con SAM, propagazione temporale (M3), installer con pesi inclusi (M4).
