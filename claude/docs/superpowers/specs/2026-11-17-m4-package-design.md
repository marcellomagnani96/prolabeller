# M4 parte 2 — Pacchetto per Mac — Design

Data: 2026-11-17. Decisioni prese con l'utente in chat (domande Q1–Q16, stesso giorno).

## Obiettivo
Un file `ProLabeller-1.0.0.dmg` che un collega con un Mac a chip M apre, trascina in Applicazioni e usa subito,
senza installare Python, `uv`, modelli o altro, anche senza internet. Oggi l'app parte solo dalla cartella del codice.

## Decisioni
| Tema | Decisione |
|---|---|
| Computer | Solo Mac con chip M (arm64). Niente Mac Intel. Windows in un passo successivo. |
| Formato | `.dmg` con la freccia "trascina in Applications". Nome `ProLabeller-<versione>.dmg`. |
| Prima versione | 1.0.0 (`app/package.json` ed `engine/pyproject.toml` allineati). |
| Contenuto | Electron + Python + PyTorch + SAM 2.1 + **entrambi** i pesi (Large 856 MB, Base+ 309 MB). Funziona offline. |
| Firma Apple | Nessuna. Il primo avvio richiede "Apri comunque" in Impostazioni di Sistema → Privacy e sicurezza. |
| Aggiornamenti | A mano: nuovo `.dmg` installato sopra il vecchio; progetti e impostazioni restano. |
| Distribuzione | Ai colleghi: link a un file condiviso (Drive/OneDrive). Archivio: ogni versione anche nelle Releases del repo GitHub privato, pubblicata solo con l'OK dell'utente ogni volta. |
| Dove finisce il file | Solo l'ultima versione consegnata in `human/results/package/<YYYY-MM-DD>_<versione>/`; alla successiva la precedente si cancella (resta su GitHub). Le build di prova in `~/.cache/prolabeller/builds`, fuori da iCloud. |
| Licenze di terzi | Voce "Third-Party Licences…" sotto About nel menu ProLabeller, che apre l'elenco completo. |
| Problemi dei colleghi | Help → "Show log files" apre la cartella del log; il collega manda il file. |
| Istruzioni | In inglese nel README della pagina GitHub e nelle note della release: installare, "Apri comunque", dove è il log. Requisiti: Mac con chip M, macOS 14 (Sonoma) o successivo (corretto il 2026-11-17: PyTorch 2.15 richiede macOS 14), ~2,5 GB liberi. |
| Prova prima di consegnare | Verifica di Claude sul Mac dell'utente come fosse nuovo (app dal `.dmg`, senza cartelle del codice, `uv` né cache), poi **un** collega pilota, poi gli altri. |
| App di sviluppo | Si chiama "ProLabeller Dev" e ha impostazioni sue (fatto il 2026-11-17, commit d9af45f): l'app installata usa `~/Library/Application Support/ProLabeller`. |
| Dopo | Prova SAM sul Neural Engine (Core ML), poi Windows. |

## Come è fatto

**Costruzione** (`claude/app`, un comando: `npm run dist`).
1. `electron-vite build` (come oggi).
2. Motore Python: uno script prepara `~/.cache/prolabeller/builds/stage/engine/` copiandovi il Python autonomo
   (python-build-standalone, installato da `uv python install`, versione fissata) e installando i pacchetti
   direttamente al suo interno: le dipendenze bloccate da `uv.lock` (PyTorch per Mac arm64, SAM 2 al commit fissato,
   PyAV, OpenCV…) e il pacchetto `prolabeller` **come pacchetto normale** (non in modalità sviluppo). Niente ambiente
   virtuale, perché un venv contiene percorsi assoluti e si rompe quando l'app viene spostata; niente pytest né altri
   strumenti di sviluppo. Il bytecode è precompilato (a hash, mai controllato), così l'app firmata non scrive mai dentro
   di sé.
3. Pesi: letti da `~/.cache/prolabeller/models` e copiati da electron-builder in `Contents/Resources/models/`; se
   mancano o sono troncati la costruzione si ferma con un messaggio chiaro (non li scarica).
4. Licenze: uno script raccoglie i testi di licenza dei pacchetti Python (cartelle `*.dist-info`), dei pacchetti npm
   che finiscono nell'app (React, caratteri OFL, icone), di Electron/Chromium, di SAM 2 (Apache-2.0 con NOTICE) e di
   FFmpeg dentro PyAV (LGPL) in `~/.cache/prolabeller/builds/stage/THIRD-PARTY-NOTICES.txt`.
5. `electron-builder` impacchetta tutto: `engine/`, `models/` e le licenze vanno in `Contents/Resources/` (fuori
   dall'archivio asar, perché sono eseguibili e file grandi). Firma ad hoc (quella automatica, obbligatoria sui chip M),
   nessuna notarizzazione. Uscita in `~/.cache/prolabeller/builds/<versione>/`.

**Avvio del motore nell'app installata.** `engineProcess.ts` ha due modi:
- sviluppo (come oggi): `uv run … python -m prolabeller.rpc` dalla cartella `engine`;
- app installata (`app.isPackaged`): `Resources/engine/bin/python3 -m prolabeller.rpc`, con
  `PROLABELLER_MODELS_DIR=Resources/models`. Niente `uv`, niente rete.
Il motore non cambia: legge già i pesi da `PROLABELLER_MODELS_DIR`.

**Log.** Il processo principale scrive in `~/Library/Logs/ProLabeller/prolabeller.log` (il posto standard del Mac) le
righe che il motore manda su stderr e gli errori dell'app, con data e ora. Un solo file; quando supera 5 MB il
vecchio diventa `prolabeller.old.log` (se ne tengono due). Help → "Show log files" apre quella cartella nel Finder.
Nel log non finiscono immagini né dati dei pazienti: solo i messaggi che oggi vanno nel terminale (che possono
contenere percorsi di file, come oggi).

**Licenze di terzi.** Il pannello About del Mac è una finestra di sistema e non può avere bottoni: la voce "Third-Party Licences…" sta nel menu ProLabeller subito sotto "About ProLabeller" e apre `THIRD-PARTY-NOTICES.txt` in una finestra dell'app.

**Consegna.** Uno script copia il `.dmg` controllato in `human/results/package/<data>_<versione>/` (cancellando la
versione precedente lì) e prepara le note della release; la pubblicazione su GitHub (`gh release create` sul repo
privato) si fa solo dopo l'OK dell'utente.

## Verifica
- Test automatici: quelli di oggi + test del calcolo dei percorsi (sviluppo / installata) e della rotazione del log.
- Prova "Mac nuovo" sul Mac dell'utente: `.dmg` montato, app trascinata in una cartella di prova, avviata con il PATH
  ripulito (senza `uv`), con cartella impostazioni vuota e con `~/.cache/prolabeller` nascosta per la durata della
  prova. Deve: aprire Home, creare un progetto da una copia di video, usare SAM (Large su GPU), propagare, esportare.
  Si misura il tempo di avvio del motore e i secondi per frame (atteso ~0,48 s come oggi).
- Collega pilota con le istruzioni del README, prima degli altri.

## Cosa non cambia
Formato dei file, compatibilità VoTT, comandi e aspetto: il pacchetto non tocca il comportamento dell'app.

## Fuori da questa parte
Windows (CUDA/CPU); firma e notarizzazione Apple; aggiornamenti automatici; prova Core ML / Neural Engine;
repo pubblico.
