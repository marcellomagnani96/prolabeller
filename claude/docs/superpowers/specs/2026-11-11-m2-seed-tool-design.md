# M2 — Strumento seme (SAM 2.1 + region growing) — Design

Stato: approvato in chat il 2026-11-11 (brainstorming). Specifica generale: `../human/PLAN.md`.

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
- Scegliere SAM o Grow toglie la selezione di una regione esistente; Backspace/Canc cancella una regione solo con lo
  strumento Select (in SAM/Grow toglie l'ultimo input e, senza input, non fa nulla).
- Senza label attiva, Invio non conferma e mostra "Pick a label first" (l'anteprima resta, basta scegliere
  la label e premere di nuovo Invio).
- Slider **Detail** = numero di vertici per pezzo (predefinito 30, da 10 a 80), aggiorna l'anteprima dal vivo.
- La conferma è un solo passo di Undo.

### Region growing — tasto `G`, pulsante "Grow"
- **Clic** = seme; l'area cresce ai pixel connessi di colore simile (spazio colore Lab, dopo leggera sfocatura).
- Slider **Tolerance** dal vivo; slider **Detail** condiviso con SAM. Un nuovo clic sostituisce il seme.
- Invio / Esc / Undo come SAM.

### Convenzioni applicate automaticamente (da `../human/PLAN.md`)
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
- `seed_status()` → `{available, sizes, size, device, state, error}`: `available` = pesi installati, `sizes` = taglie
  installate, `size` = "auto" finché il modello non è caricato (poi la taglia in uso), `device` = `mps`/`cuda`/`cpu`
  (`null` finché non caricato), `state` = `idle`/`loading`/`ready`/`error`, `error` = testo dell'ultimo caricamento fallito.
- `seed_configure(size)` → stesso formato di `seed_status`. Sceglie la taglia (`auto` o una installata) per il prossimo
  uso; non aspetta il thread di lavoro, che cambia modello da solo.
- `seed_prepare(video_id, t)` → `{stale: true}` oppure `{stale: false, ms, size, device}`: avvia la lettura del frame.
  Lavora in un thread separato del motore (risposta asincrona: le risposte si abbinano per `id`): la navigazione non
  si blocca. Una richiesta per un frame nuovo rende obsolete quelle precedenti (scorrendo veloce si legge solo il
  frame su cui ci si ferma): quelle scartate rispondono `{stale: true}`.
- `seed_sam(video_id, t, points, labels, box, detail)` → `{polygons, ms, size, device}` (risposta asincrona; legge il
  frame se non è già letto). Senza punti né rettangolo: `polygons` vuoto.
- `seed_grow(video_id, t, seed, tolerance, detail)` → `{polygons}` (sincrono; la tolleranza è limitata dal motore a
  `[TOLERANCE_MIN, TOLERANCE_MAX]`, la UI non è considerata affidabile).

Il motore restituisce poligoni, non maschere. La conferma passa dalla `set_frame_regions` esistente: il formato
VoTT è invariato, un poligono SAM è un normale `POLYGON` con `points` e `boundingBox`.

**Convenzione del contorno.** Il poligono passa per i **centri dei pixel di bordo** della maschera (+0,5 px rispetto
all'angolo del pixel): ogni vertice è `(x + 0,5) · scala`, con la scala che porta il pixel del frame decodificato al
pixel del video; arrotondato a 2 decimali e limitato ai bordi dell'immagine. Le coordinate sono quelle del video
(il sistema di VoTT), non quelle del frame decodificato. È una scelta voluta e uguale per SAM e Grow: il contorno
resta dentro l'immagine e non viene mai spostato di mezzo pixel verso l'esterno.

**Decodifica video.** Il video si decodifica **solo con PyAV**; non si usa mai `cv2.VideoCapture`. OpenCV e PyAV
includono ciascuno una copia di ffmpeg: usare entrambi per leggere video, su macOS, duplica `libavdevice` nello stesso
processo (avviso objc `Class AVFFrameReceiver is implemented in both … cv2 … av …`). OpenCV serve solo per
l'elaborazione delle immagini (maschere, contorni, sfocatura).

**Protocollo.** Su stdout passano solo messaggi del protocollo: all'avvio `main()` sposta fd 1 e `sys.stdout` su stderr
e tiene per sé una copia dello stdout originale, così nessun `print` di una libreria può rovinare le righe JSON.

### Errori
- Pesi mancanti → `seed_status` ha `available: false`; pulsante SAM e tasto `A` disattivati con spiegazione
  ("SAM model not found"). Pesi presenti ma non leggibili → il caricamento fallisce e `seed_status` ha
  `state: "error"` con il testo dell'errore: stessa disattivazione, con l'errore come spiegazione (l'editor aggiorna lo
  stato dopo ogni lettura fallita; un caricamento riuscito, o un'altra taglia scelta dalla tendina, lo riabilita).
  Grow resta disponibile.
- Taglia ricordata non più installata → si torna ad `auto` (e si ricorda `auto`).
- Errore durante la previsione → messaggio nell'editor, nessuna modifica al frame.
- Nessuna rete: il motore non scarica nulla e non apre porte.

## Log (sidecar, aggregato)
- `regions[id].tool`: anche `sam` e `grow`.
- `regions[id].seed`: per SAM `{positive, negative, box, wait_ms, model, device}`; per Grow `{tolerance, adjustments}`.
  `wait_ms` = attesa totale dopo ogni cambio di prompt (clic, ⌥clic, rettangolo, Backspace); le risposte dovute solo
  al movimento dello slider Detail non contano. `adjustments` = numero di *gesti* sullo slider Tolerance dopo il
  clic-seme (un trascinamento è un gesto, un passo da tastiera è un gesto), non il numero di valori attraversati.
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
