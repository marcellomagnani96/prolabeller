# M4 parte 1 — Nuovo aspetto dell'app — Design

Stato: deciso in chat il 2026-11-16 (grilling in 4 giri). L'utente ha chiesto di passare subito al pannello di prova.
Specifica generale: `../../../../human/PLAN.md`. Ispirazione: lo stile di V7 Darwin (solo ispirazione: niente logo,
nomi o grafica loro).

## Obiettivo
Dare all'app un aspetto curato e da app Mac nativa, scelto dall'utente **pezzo per pezzo** provando dal vivo sul
video vero. Poi (parte 2 di M4) il pacchetto di installazione.

## Decisioni
| Tema | Decisione |
|---|---|
| Strumento di progetto | Niente Figma. Le prove si fanno nell'app vera, con un **pannello di prova** temporaneo (solo in sviluppo). Alla fine le scelte vengono fissate e il pannello rimosso. |
| Dove si prova | Su una **copia** di un progetto reale, mai sull'originale; la copia si cancella alla fine. |
| Tema | Solo scuro. |
| Caratteri | Due scelte separate: testo e numeri (frame, tempi, contatori). Catalogo di ~18 caratteri **OFL** messi dentro l'app (funziona senza internet), più "Carattere di sistema" (SF Pro sul Mac, Segoe UI su Windows). Inter come alternativa gratuita più simile a SF Pro. Numeri sempre a larghezza fissa (`tabular-nums`). |
| Dimensioni | Nel pannello: cursore per il testo e cursore per i numeri. Nell'app finita resta un'impostazione permanente Piccolo / Medio / Grande per testo e numeri, con bottoni e con `⌘+` / `⌘−`. |
| Colori | Tavolozze pronte + selettore libero per accento e sfondi + **avviso di leggibilità** (contrasto WCAG sotto 4,5:1 per il testo, 3:1 per il testo secondario). |
| Colori con significato | Colori dei tag VoTT: **mai toccati**. Colori della striscia di revisione: tonalità ritoccabile, significato identico (grigio da rivedere, rosso sospetto, verde accettato, giallo corretto). |
| Icone | **Icona + testo su tutti i bottoni.** Cinque famiglie da provare: Lucide, Phosphor, Tabler, Heroicons, Material Symbols, con spessore regolabile. Le icone sono incluse nell'app (niente internet). |
| Forme | Raggio degli angoli e densità (compatta / normale / ariosa) regolabili. |
| Disposizione | Il pannello offre disposizioni pronte (strumenti in alto o a sinistra, etichette a destra o a sinistra). Il resto si sposta su richiesta dell'utente. |
| Combinazioni | Fino a 3 combinazioni salvabili nel pannello, richiamabili con un clic per confrontarle. |
| Lingua | Interfaccia in inglese (come oggi). |
| Mac nativo | Barra del titolo integrata (i tre pallini dentro la barra strumenti); semitrasparenza come opzione da provare; menu nativo in alto con tutti i comandi e i loro tasti; finestre native per aprire/salvare; pizzico per lo zoom e due dita per spostarsi sul frame. Su Windows: barra del titolo normale. |

## Come è fatto
- **Un solo punto per lo stile**: tutte le scelte diventano variabili CSS (`--font-text`, `--accent`, `--radius`, …)
  calcolate da un oggetto `Theme` (`theme/theme.ts`). Il pannello cambia l'oggetto, l'app si aggiorna subito.
  Alla fine il tema scelto diventa il valore fisso nel codice.
- **Icone per significato**: i componenti chiedono `<Icon name="propagate-forward" />`; una tabella traduce ogni
  nome nell'icona della famiglia scelta. Le icone vengono da collezioni Iconify salvate in locale; alla fine si tiene
  solo la famiglia scelta e solo le icone usate.
- **Pannello di prova**: cassetto a destra, non bloccante (si continua a usare l'app mentre si prova). Aperto da un
  bottone "Style lab" visibile solo in sviluppo. Le combinazioni salvate stanno nel `localStorage` dell'app.
- Semitrasparenza: `BrowserWindow.setVibrancy` dal processo principale, comandata dal pannello.

## Cosa non cambia
Formato dei file, compatibilità VoTT, tasti e comportamento dei comandi (M1–M3). Il lavoro tocca solo l'aspetto,
la disposizione e i comportamenti da app Mac elencati sopra.

## Ordine di lavoro
1. Pannello di prova + tema a variabili + icone su tutti i bottoni + barra del titolo integrata. L'utente sceglie.
2. Fissare le scelte, togliere il pannello e i caratteri/icone non usati, impostazione permanente delle dimensioni.
3. Menu nativo, finestre native, gesti del trackpad.
4. Verifica su tutte le schermate (home, editor, popup, propagazione, revisione).

## Parte 2 di M4 (dopo): pacchetto
- App nativa per i chip M (Electron arm64 e motore Python arm64, senza Rosetta).
- Prova di SAM 2.1 sul Neural Engine (Core ML): adottato solo se più veloce dei 0,48 s/frame di oggi **e** con
  maschere uguali.
- Installer macOS e Windows (CUDA/CPU), pesi SAM inclusi; verificare il testo ufficiale della licenza SAM.

## Revisione del 2026-11-17 (dopo le prime prove nello Style lab)
L'utente ha trovato l'editor troppo pieno di bottoni e icone. Nuova disposizione decisa in chat:

| Zona | Decisione |
|---|---|
| Barra in alto | `Home` piccolo a sinistra · **strumenti al centro**, isolati · `Copy  Undo  Redo` in fondo a destra · `?` (aiuto). Nient'altro. |
| Colonna sinistra | Dall'alto: nome progetto, iniziali del labeller, approccio (set di etichette), VoTT token, **Export**; sotto, Clips. |
| Colonna destra | Etichette; `Hide labels` piccolo in cima. |
| Riga del frame | Stato in minuscolo normale ("Unlabelled", "Key frame") · Frame k / n · t con 2 decimali · regioni · **"Active label" con riquadro pieno del colore dell'etichetta** (tratteggiato "No active label · press 1–9" se manca). Due posizioni da confrontare nello Style lab: sotto gli strumenti oppure sotto la barra del video. |
| Propagazione | Una riga sola: `Propagate [« Back] [Forward »] N [10] │ Interval [⇤ Start] [End ⇥] [↔ Propagate]`. I tasti compaiono passando col mouse e nell'aiuto, non sui bottoni. |
| Revisione | Compare solo nei clip con almeno una propagazione; si chiude/riapre (da chiusa: riga sottile con i numeri). Conteggi come pallini colorati con numero (fanno anche da legenda); "Your frame" → "Key frame". |
| Video | Play/Pausa (**Spazio**) e velocità 0,5× / 1× / 2×; secondi segnati sotto la barra del video. **Spostare l'immagine: Shift + trascina** (prima Spazio + trascina). |
| Aiuto | La riga dei comandi in fondo sparisce: pannello "Shortcuts" (bottone `?`, `⌘/`, menu Help), diviso per strumento. Cambiando strumento, nuvoletta di 5 s con 1–2 comandi chiave. |
| Icona Lasso | Un'icona che sembri davvero un lazo (le famiglie la disegnano come un fumetto); se nessuna va bene, la disegniamo. |
| Settings | Finestra con `⌘,`, menu ProLabeller → Settings…, bottone a ingranaggio. Sezioni: Appearance (preset: le 6 tavolozze + 3 dell'utente; testo e numeri Small/Medium/Large anche con ⌘+/⌘−; posizione della riga del frame), Labelling (N, modello SAM, Detail/Tolerance iniziali, durata nuvoletta), Review (soglia "intervallo lungo", revisione aperta/chiusa all'avvio), Keyboard (tasti modificabili), Profile (iniziali, master etichette), Advanced ("Show Style lab", "Show tutorial again"). |
| Style lab | Resta nel codice; si riattiva da Settings → Advanced anche nell'app installata. |
| Tutorial | Visita guidata sull'app vera (~8 passi: riquadro illuminato + 2 righe + Next/Skip). Al primo avvio; si riapre da Help → Tutorial e da Settings. |
| Carattere predefinito | Carattere di sistema (SF Pro sul Mac). |

## Tasti modificabili (2026-11-17)
Settings → Keyboard elenca tutti i comandi dell'editor con il loro tasto: si clicca il tasto, si preme quello nuovo
(Esc annulla), oppure "No key" / "Default"; "Restore all default keys" rimette tutto com'era. Lo stesso elenco
(`claude/app/src/renderer/src/commandKeys.ts`) guida tastiera, menu nativo, suggerimenti dei bottoni, tutorial e
pannello Shortcuts, quindi un tasto cambiato si vede ovunque. Regole: un tasto può avere ⇧; le combinazioni con ⌘
restano al menu; 1–9 alle etichette; Esc e Tab fissi; Enter e Delete possono stare solo su Accept e Reject (servono
anche a confermare i contorni e a togliere punti e regioni). Se il tasto scelto era già di un altro comando, passa al
nuovo e l'altro resta senza tasto (lo dice un messaggio). I tasti sono salvati su questo computer.
