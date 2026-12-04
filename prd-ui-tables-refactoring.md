# PRD – Refactoring UI delle tabelle (Erogazione / Fruizione) – bozza per Confluence

> Bozza dei contenuti da copiare nel modello "PRD Test" (pagina 3345875062), con lo stile dei PRD "Dashboard Erogatori" e "Gestione AOO/UO".
> Fonte: export Figma `~/Downloads/ui-tables-refactoring` (9 PDF, un frame per tabella con stato AS IS e stato DONE/TO BE).
> Le parti marcate **[TBD]** o **[DA VERIFICARE]** non sono ricavabili dal Figma o dal codice e vanno confermate.

---

## Intestazione

| Campo | Valore |
| --- | --- |
| **Sponsor** | Team PDND **[TBD]** |
| **Status** | Draft |
| **Deadline** | **[TBD]** release `x.y.z` |
| **Data inizio e Data fine progetto** | **[TBD]** |
| **Fonte di Budget** | **[TBD]** (nei PRD precedenti: Convenzione Dipartimento per la trasformazione Digitale – DtD) |
| **Priority** | **Impact: Medio** (uniformità e usabilità di tutte le liste di lavoro quotidiano di erogatori e fruitori) – **Effort: Medio/Alto** (9 tabelle FE; backend da estendere dove mancano ordinamento e filtri, vedi sezione Soluzioni tecniche) **[TBD, da confermare]** |
| **Last Update** | 2026-10-21 |
| **Jira** | **[TBD]** |

---

## ❓ WHY

### Definizione dell'esigenza

Le tabelle principali della piattaforma (e-service, richieste di fruizione, finalità, template di e-service e di finalità) sono state costruite in momenti diversi e non seguono lo stesso schema di interazione. Dal confronto AS IS / TO BE del Figma emergono, in sintesi, questi problemi:

* **Filtri sempre visibili in testa alla pagina** come campi select in linea: occupano spazio, non mostrano quanti filtri sono attivi e non hanno un modo uniforme per essere rimossi.
* **Azioni per riga** realizzate con un pulsante testuale ("Gestisci", "Visualizza", "Finalità") più un menu a tre puntini, diverse da tabella a tabella: l'azione principale non è prevedibile e la riga non è cliccabile.
* **Ricerca ed ordinamento non uniformi**: non c'è un criterio di ordinamento esplicito e visibile (data, nome, ID interno) e la ricerca non ha un comportamento comune (campi di ricerca diversi per tabella, assenza di un pulsante di conferma, assenza di conteggio dei risultati).
* **Assenza di stati vuoti** definiti e di feedback sul numero di risultati.
* **Informazioni importanti poco evidenti**: stato (testo/badge non omogenei), data di riferimento per l'ordinamento, deleghe, richieste di adeguamento su finalità, versione dei template e numero di istanze.
* **Cataloghi di template** (e-service e finalità) presentati o gestiti in modo diverso dalle liste "I miei ...", senza ricerca per creatore né filtri coerenti con il resto della piattaforma.

Il refactoring definisce un **pattern unico di tabella** (titolo + descrizione, ricerca, filtri in drawer, conteggio risultati, ordinamento, righe cliccabili, paginazione) e lo applica a 9 viste.

### Target audience

* **Erogatori**: ruoli che oggi accedono alla sezione Erogazione (I miei e-service, Richieste ricevute, Finalità ricevute, I miei template e-service).
* **Fruitori**: ruoli che oggi accedono alla sezione Fruizione (Richieste inoltrate, Finalità inoltrate, cataloghi template, I miei template finalità).
* Non si introducono nuovi profili né nuovi permessi: cambia solo la presentazione e il modo di interrogare le liste esistenti.

### Obiettivi e Goals

**Business goals**

* Rendere coerente l'esperienza delle liste di lavoro in tutta la piattaforma, riducendo il costo di manutenzione FE (componente tabella condiviso).
* Ridurre le richieste di supporto legate a "non trovo la mia richiesta/finalità/e-service".
* Preparare un contratto uniforme (ricerca, filtri, ordinamento, paginazione) lato BFF riutilizzabile per le liste future.

**User goals**

* Trovare rapidamente un elemento con ricerca testuale e filtri chiari.
* Sapere sempre quanti risultati ci sono e quali filtri sono applicati; rimuoverli con un'unica azione.
* Scegliere l'ordinamento (più recente, nome A-Z/Z-A, ID interno) senza ricorrere al sorting implicito.
* Aprire il dettaglio con un click sulla riga, senza dover cercare il pulsante corretto.
* Riconoscere a colpo d'occhio lo stato di ogni elemento.

### Dipendenze strategiche

* **Team Design**: definizione del pattern di tabella e delle varianti (stato vuoto, drawer filtri, schede dei cataloghi). Il Figma ha frame in stato `DONE` per tutte le viste.
* Revisione più ampia della UI/IA delle sezioni **Erogazione** e **Fruizione** (nel Figma compaiono anche modifiche al menu: voce "Template e-service", "I miei template e-service", "Profilo ente" **[DA VERIFICARE se fa parte di questo perimetro]**).
* Coordinamento con la **Dashboard Erogatori** (PRD in corso): le card di Panoramica linkano a liste filtrate (Richieste ricevute, Finalità ricevute); i filtri introdotti qui devono essere compatibili con quei link.

---

## RISKS

| **Descrizione** | **Impatto** | **Probabilità** | **Mitigazione** |
| --- | --- | --- | --- |
| **Parametri di ordinamento e di filtro non supportati dal backend**: dagli endpoint BFF attuali (`bffApi.yml`) non risultano parametri di ordinamento, di inclusione degli archiviati, di ricerca per ID interno, né il filtro "dati personali" su alcune liste. | Alto | Alta | Censire per ogni tabella il gap FE/BE (vedi tabella in Soluzioni tecniche) prima di stimare; definire un contratto comune per ordinamento (`orderBy`/`order`) nei process service. |
| **Ordinamento e filtri applicati lato FE su pagine parziali**: con paginazione server-side un ordinamento in FE è scorretto. | Alto | Media | Ordinamento e filtri sempre lato server; nessun fallback FE. |
| **Degrado prestazioni delle query di lista** con nuovi ordinamenti/filtri (es. ordinamento per data ultima modifica, "con o senza fruitori", "solo versioni obsolete") sul read model. | Medio | Media | Verifica con `EXPLAIN` sulle query nuove; indici dedicati solo se servono (vedi anche il report sulle performance del read model). |
| **Regressione dei link esistenti** (Panoramica dashboard, notifiche in-app, email) che puntano alle liste con filtri precompilati. | Medio | Media | Mantenere compatibili i parametri di query esistenti; test E2E sui deep link. |
| **Incoerenze del Figma non risolte** (etichette copiate da altre tabelle, testi dei pulsanti) che vengono implementate così come sono. | Medio | Media | Chiudere i punti aperti elencati in fondo a questo documento prima del refinement. |
| **Perdita di funzionalità nel passaggio azioni di riga → riga cliccabile** (azioni secondarie del menu a tre puntini). | Medio | Media | Mappare per ogni tabella le azioni oggi nel menu e il loro nuovo punto di accesso (dettaglio). |
| **Accessibilità** (drawer filtri, righe cliccabili, tooltip su stati, ordinamento da tastiera). | Medio | Media | Criteri di accettazione WCAG esplicite e test con screen reader. |

---

## 🧩 WHAT

### Pattern comune di tabella (TO BE)

Elementi presenti in tutte le viste "lista" del Figma (stato `DONE`):

| Elemento | Comportamento |
| --- | --- |
| **Titolo e descrizione** | Titolo della vista e una riga di descrizione che spiega a cosa serve la lista. |
| **Azione primaria di pagina** | In alto a destra, quando serve (es. "Crea nuovo", "Importa"). |
| **Ricerca** | Uno o due campi di ricerca testuale + pulsante **Cerca** (ricerca eseguita alla conferma, non a ogni tasto). Se la ricerca non ha risultati: stato vuoto "Non ci sono risultati per questa ricerca". |
| **Filtri** | Link "Filtri" che apre un **drawer laterale** ("Usa i filtri per una ricerca più specifica") con i filtri della vista, pulsanti **Rimuovi filtri** e **Applica filtri**. Con filtri attivi compare "Rimuovi filtri" accanto al link. I filtri a scelta multipla hanno "Seleziona tutti". |
| **Conteggio risultati** | "N risultati" accanto a Filtri. |
| **Ordinamento** | Menu in alto a destra con il criterio corrente (default "Dal più recente") e freccia di direzione sulla colonna di riferimento. |
| **Righe** | Riga **cliccabile** con chevron a destra; sostituisce il pulsante testuale per riga e il menu a tre puntini dell'AS IS. |
| **Stato** | Badge colorato per stato; dove serve, tooltip informativo sullo stato. |
| **Paginazione** | Footer con "Risultati per pagina" (default 10), numeri di pagina e salto all'ultima. |
| **Stato vuoto** | Messaggio dedicato quando non ci sono risultati. |
| **Design note** | Il contenitore della tabella mantiene un'altezza minima anche con pochi elementi. |

### Viste in perimetro

#### Erogazione

| # | Vista | Ricerca | Filtri (drawer) | Ordinamento | Colonne principali | Azioni |
| --- | --- | --- | --- | --- | --- | --- |
| E1 | **I miei e-service** | Nome e-service o ID interno | Stato e-service (Attivo, Sospeso, In attesa di approvazione, In bozza, In archiviazione); Includi e-service archiviati; Con o senza fruitori; Dati personali; Deleghe (ricevuti / affidati in delega); Mostra solo e-service con Signal Hub attivo | Più/meno recente; Nome A-Z/Z-A; ID interno crescente/decrescente | Nome e-service (con ID interno e tag delega), Stato e-service, Data ultima modifica | Importa, Crea nuovo; click riga → dettaglio |
| E2 | **Richieste di fruizione ricevute** | Nome e-service o ID interno; fruitore | Stato richiesta (Attivo, Sospeso dall'erogatore, Sospeso dal fruitore, In attesa di approvazione); Includi richieste archiviate; Dati personali; Deleghe; Includi richieste a e-service archiviati | Più/meno recente; Nome e-service A-Z/Z-A; ID interno; Nome fruitore A-Z/Z-A | Nome e-service, Fruitore, Stato richiesta, Data ricezione richiesta | click riga → dettaglio richiesta |
| E3 | **Finalità ricevute** | Nome e-service o finalità; fruitore | Stato finalità (Attivo, Sospeso, In attesa di approvazione, Rifiutato); Includi finalità archiviate; Dati personali | Più/meno recente; Nome e-service; Nome finalità; Nome fruitore (A-Z/Z-A) | Nome e-service e finalità, Fruitore, Stato finalità (con tooltip "Il fruitore ha richiesto un adeguamento che richiede la tua approvazione"), Data ricezione finalità | Crea nuova; click riga → dettaglio |
| E4 | **I miei template e-service** | Nome template | (pulsante Filtri presente, contenuto non definito nel Figma) **[DA VERIFICARE]** | Più recente | Nome template (con versione), Istanze utilizzate, Stato template, Data ultima modifica | Crea nuovo |

#### Fruizione

| # | Vista | Ricerca | Filtri (drawer) | Ordinamento | Colonne principali | Azioni |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | **Richieste di fruizione inoltrate** | Nome e-service o finalità **[sembra copiato da F2: DA VERIFICARE]**; erogatore | Stato richiesta (Attivo, In attesa di approvazione, Attributi certificati mancanti, Sospeso dall'erogatore, Sospeso dal fruitore, In bozza, Rifiutato); Includi richieste archiviate; Mostra solo richieste a versioni obsolete | Più/meno recente; Nome e-service A-Z/Z-A; Nome erogatore A-Z/Z-A | Nome e-service, Erogatore, Stato, Data inoltro | click riga → dettaglio |
| F2 | **Finalità inoltrate** | Nome e-service o finalità; erogatore | Stato finalità (Attivo, In bozza, Sospeso, In attesa di approvazione, Rifiutato); Includi finalità archiviate; Dati personali | Più/meno recente; Nome e-service; Nome finalità; Nome erogatore (A-Z/Z-A) | Nome e-service e finalità, Erogatore, Stato finalità, Data inoltro finalità | Crea nuova; click riga → dettaglio |
| F3 | **I miei template finalità** | Nome template; nome e-service | Stato template (Attivo, In bozza, Sospeso); Includi template archiviati; Dati personali; Ente destinatario (PA / GSP, società a controllo pubblico, privati) | Più/meno recente; Nome template A-Z/Z-A | Nome template, Ente destinatario, Stato, indicazione dati personali, Data ultima modifica | Crea nuovo |

#### Cataloghi (vista a schede)

| # | Vista | Ricerca | Filtri | Ordinamento | Contenuto scheda | Azioni |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | **Catalogo template e-service** (tutti i template) | Nome template; creatore del template | nessuno nel Figma | Più/meno recente; Nome A-Z/Z-A | Creatore, nome, descrizione | "Vai all'e-service" **[testo da verificare: probabilmente "Vai al template"]**; 12 schede per pagina |
| C2 | **Catalogo template finalità** ("Compilazione agevolata delle finalità") | Nome finalità o e-service; creatore della finalità | Ente destinatario | Più/meno recente; Nome A-Z/Z-A | Ente destinatario ("Per <...>"), titolo, descrizione, "Realizzato da" | "Visualizza"; paginazione a numeri |

#### Valori delle opzioni dei filtri (dal Figma)

| Filtro | Vista | Opzioni |
| --- | --- | --- |
| Stato e-service | E1 | Seleziona tutti, Attivo, Sospeso, In attesa di approvazione, In bozza, In archiviazione (multi-selezione; il campo mostra le prime voci e il numero totale selezionato, es. "Attivo, sospeso, in bozza, in archiv... 4") |
| Includi e-service archiviati | E1 | Toggle |
| Con o senza fruitori | E1 | Seleziona tutti, E-service con fruitori, E-service senza fruitori |
| Dati personali | E1, E2, E3, F2, F3 | Seleziona tutti, Tratta dati personali, Non tratta dati personali |
| Deleghe | E1 | Seleziona tutti, E-service ricevuti in delega, E-service affidati in delega |
| Mostra solo e-service con Signal Hub attivo | E1 | Toggle |
| Stato richiesta | E2 | Seleziona tutti, Attivo, Sospeso dall'erogatore, Sospeso dal fruitore, In attesa di approvazione |
| Includi richieste archiviate / Includi richieste a e-service archiviati | E2 | Toggle (due filtri distinti) |
| Deleghe | E2 | Filtro presente, opzioni non visibili nel Figma **[DA VERIFICARE]** |
| Stato finalità | E3 | Seleziona tutti, Attivo, Sospeso, In attesa di approvazione, Rifiutato |
| Includi finalità archiviate | E3, F2 | Toggle |
| Stato richiesta | F1 | Seleziona tutti, Attivo, In attesa di approvazione, Attributi certificati mancanti, Sospeso dall'erogatore, Sospeso dal fruitore, In bozza, Rifiutato |
| Includi richieste archiviate; Mostra solo richieste a versioni obsolete | F1 | Toggle |
| Stato finalità | F2 | Seleziona tutti, Attivo, In bozza, Sospeso, In attesa di approvazione, Rifiutato |
| Stato template | F3 | Seleziona tutti, Attivo, In bozza, Sospeso |
| Includi template finalità archiviati | F3 | Toggle |
| Ente destinatario | F3, C2 | Seleziona tutti, Pubbliche Amministrazioni (Art. 2, comma 2, lettera "a" del CAD), Gestori di pubblici servizi, Società a controllo pubblico (Art. 2, comma 2, lettere "b" e "c") oppure Privati |

Opzioni di ordinamento: "Dal più recente", "Dal meno recente"; per nome "(A-Z)/(Z-A)" sul campo della vista; per E1/E2 anche "ID interno (crescente/decrescente)". La data di riferimento cambia per vista: ultima modifica (E1, E4, F3), ricezione (E2, E3), inoltro (F1, F2).

#### Pagina di dettaglio e-service (target dei click da E1)

Il frame "I miei e-service" include anche la schermata dettaglio, mostrata come destinazione della riga cliccabile (frame "E-service in bozza"): intestazione con nome e-service, versione e stato; azioni "Visualizza e-service", "Sospendi versione", "Gestisci bozza"; tab Informazioni generali, Specifiche tecniche, Requisiti di accesso; sezioni Informazioni e-service (nome, descrizione, tipologia scambio dati, tipologia e-service, eroga dati personali, modalità di fruizione, gestione pratiche ad altra PA, accesso dati a enti delegati), Informazioni versione, Richieste di fruizione (approvazione automatica), Ciclo di vita (date ultima versione, archiviazione, sospensione, deprecazione, pubblicazione), Documentazione e Link utili. **[DA CONFERMARE se il refactoring del dettaglio rientra nel perimetro o è solo contesto]**

### Use case

* **UC-01**: Come erogatore, voglio cercare un e-service per nome o ID interno e filtrarli per stato, presenza di fruitori, dati personali, deleghe e Signal Hub, per trovare subito quello su cui devo intervenire. *(E1)*
* **UC-02**: Come erogatore, voglio filtrare le richieste di fruizione ricevute per stato, fruitore e deleghe, e vedere prima le più recenti, per smaltire quelle in attesa. *(E2)*
* **UC-03**: Come erogatore, voglio vedere le finalità ricevute e riconoscere subito quelle per cui il fruitore ha richiesto un adeguamento, per approvarle. *(E3)*
* **UC-04**: Come erogatore, voglio sapere quante istanze usano un mio template di e-service e in che versione, prima di modificarlo o sospenderlo. *(E4)*
* **UC-05**: Come fruitore, voglio vedere lo stato delle mie richieste di fruizione (incluse "Attributi certificati mancanti" e richieste verso versioni obsolete) e filtrare per stato. *(F1)*
* **UC-06**: Come fruitore, voglio gestire le finalità inoltrate per e-service ed erogatore e crearne di nuove. *(F2)*
* **UC-07**: Come fruitore che mette a disposizione template, voglio gestire i miei template di finalità per ente destinatario e stato. *(F3)*
* **UC-08**: Come utente di un ente, voglio trovare un template di e-service o di finalità cercando per nome o per creatore e ordinandoli per data o nome. *(C1, C2)*
* **UC-09**: Come utente, voglio applicare, vedere e rimuovere i filtri allo stesso modo in tutte le liste. *(tutte)*
* **Edge case**: nessun risultato per la ricerca o per i filtri; lista vuota (nessun elemento creato); liste con migliaia di elementi (es. 1200 template); e-service con nome molto lungo (troncamento nel Figma con "..."); combinazione filtro + ricerca + ordinamento + cambio pagina.

### Eventuale arricchimento con MoSCoW (facoltativo) **[proposta]**

* **Must**: pattern comune (ricerca con pulsante, drawer filtri, conteggio, ordinamento, riga cliccabile, paginazione, stato vuoto) su E1, E2, E3, F1, F2; ordinamento e filtri lato server.
* **Should**: E4, F3, C1, C2; tooltip di stato su Finalità ricevute; tag "delega" su E1/E2.
* **Could**: persistenza di ordinamento e filtri tra le navigazioni; deep link con filtri preimpostati su tutte le liste.
* **Won't (in questo rilascio)**: esportazioni, nuove metriche, ricerca full-text avanzata.

### Perimetro

**In scope**

* Refactoring UI delle 9 viste indicate (E1–E4, F1–F3, C1–C2) con il pattern comune.
* Adeguamento del BFF e dei process service per supportare ricerca, filtri e ordinamento richiesti dalle viste dove oggi mancano.
* Test FE/BE sui nuovi parametri e sui deep link.
* Aggiornamento della documentazione utente (manuale operativo) sugli screenshot delle liste.

**Out of scope**

* Nuove funzionalità sui singoli elementi (creazione, approvazione, sospensione): invariate.
* Modifiche ai modelli di dominio, agli eventi o ai topic.
* Altre tabelle non presenti nel Figma (es. Utenti, Gruppi, Client, Portachiavi, Notifiche, Catalogo e-service) **[DA CONFERMARE]**.
* Nuovi ruoli o permessi.
* Esportazione CSV delle liste.

### Come misuriamo il successo? (Proposta, TBD)

* **Riduzione delle richieste di supporto** relative a "ricerca/filtri" nelle liste (se tracciabili).
* **Uso dei filtri e dell'ordinamento**: % di sessioni con almeno un filtro/ordinamento applicato per vista.
* **Tempo medio per raggiungere il dettaglio** di un elemento (da apertura lista a click riga), misurato prima/dopo.
* **Tasso di ricerche senza risultati** per vista, come indicatore di qualità dei criteri di ricerca.
* **Tempi di risposta delle API di lista** (p95) non peggiori rispetto all'AS IS.
* **Copertura**: 9/9 viste migrate al componente tabella comune.

---

## 🛠 SOLUTION (HOW)

### Experience

* **UI/Content**: pattern comune descritto sopra; per ogni vista, ricerca/filtri/ordinamento/colonne come in tabella. Stati vuoti: "Non ci sono risultati per questa ricerca" e variante per lista senza elementi **[testo da definire con Design]**.
* **Documentazione**: aggiornare il manuale operativo con i nuovi screenshot e il comportamento di ricerca/filtri.

[Link al Figma] **[TBD: inserire link al file Figma di `ui-tables-refactoring`]**

### Soluzioni tecniche **[bozza da validare con il team tech]**

* **Componente tabella condiviso** nel frontend (`pdnd-interop-frontend`): toolbar di ricerca, drawer filtri, selettore di ordinamento, riga cliccabile, paginazione, stato vuoto. Le viste lo usano via configurazione.
* **Backend (BFF + process service)**: contratto comune per le liste con `q`, filtri, `orderBy`/`order`, `offset`/`limit`. Dagli endpoint BFF attuali (`packages/api-clients/open-api/bffApi.yml`) risulta quanto segue **[DA VERIFICARE endpoint per endpoint]**:

| Vista | Endpoint BFF | Query param oggi presenti | Gap rispetto al Figma |
| --- | --- | --- | --- |
| E1 | `GET /producers/eservices` | `q`, `consumersIds`, `delegated`, `states`, `offset`, `limit` | ordinamento; ricerca per ID interno; includi archiviati; dati personali; Signal Hub; con/senza fruitori (oggi solo `consumersIds`) |
| E2 | `GET /producers/agreements` | `eservicesIds`, `consumersIds`, `states`, `showOnlyUpgradeable`, `offset`, `limit` | ricerca testuale; ordinamento; dati personali; deleghe; includi archiviati/e-service archiviati |
| E3 | `GET /producers/purposes` | `q`, `eservicesIds`, `consumersIds`, `states`, `offset`, `limit` | ordinamento; includi archiviate; dati personali |
| E4 | `GET /creators/eservices/templates` | `q`, `offset`, `limit` | filtri (da definire); ordinamento |
| F1 | `GET /consumers/agreements` | `eservicesIds`, `producersIds`, `states`, `showOnlyUpgradeable`, `offset`, `limit` | ricerca testuale; ordinamento; includi archiviate |
| F2 | `GET /consumers/purposes` | `q`, `eservicesIds`, `producersIds`, `states`, `offset`, `limit` | ordinamento; includi archiviate; dati personali |
| F3 | `GET /creators/purposeTemplates` | `q`, `eserviceIds`, `states`, `offset`, `limit` | ordinamento; ente destinatario; dati personali; includi archiviati |
| C1 | `GET /catalog/eservices/templates` | `q`, `creatorsIds`, `offset`, `limit` | ordinamento (ricerca per creatore già presente) |
| C2 | `GET /catalog/purposeTemplates` | `q`, `creatorIds`, `eserviceIds`, `targetTenantKind`, `excludeExpiredRiskAnalysis`, `handlesPersonalData`, `offset`, `limit` | ordinamento |

  La tabella è un punto di partenza dai soli parametri di query dichiarati nell'OpenAPI: va verificato anche cosa filtrano/ordinano già i process service sul read model.
* **Ordinamento lato server** con whitelist dei campi (data, nome, ID interno, nome controparte) e default "più recente" per tutte le liste.
* **Compatibilità con i deep link** esistenti (Panoramica Dashboard Erogatori, notifiche, email).
* **Nessuna modifica ai modelli di dominio né nuovi topic**: solo lettura/aggregazione sul read model.
* **Test**: unit test sui nuovi parametri nei process service e nel BFF; test E2E FE sui flussi ricerca → filtri → ordinamento → paginazione → apertura dettaglio.

Link a RFC 1 **[TBD]**

Link a DR **[TBD]**

### Dipendenze tech

* **Team Design**: componenti (drawer filtri, badge di stato, tooltip, schede dei cataloghi, stati vuoti) e chiusura dei punti aperti del Figma.
* **Team QA**: test su filtri, ordinamenti, paginazione e deep link.
* **Team Frontend** (`pdnd-interop-frontend`): componente tabella comune e migrazione delle viste.
* **Team Dashboard Erogatori**: compatibilità dei link filtrati da Panoramica verso Richieste/Finalità ricevute.
* **Team Documentazione**: aggiornamento manuale operativo.

---

## 📊 PROJECT MANAGEMENT & MONITORING (facoltativo)

Link a Project Chart **[TBD]**

Release Plan (link a Schedule outline) **[TBD]**

Link a Status Report **[TBD]**

Link a CR Log **[TBD]**

---

## Punti aperti / incoerenze rilevate nel Figma (da chiarire con Design)

1. **F1 Richieste inoltrate**: il campo di ricerca è "Cerca per nome e-service o **finalità**", le colonne si chiamano "Nome e-service e finalità" e "Stato finalità" e "Data inoltro finalità", e le righe contengono "Nuova finalità ...". Sembra una copia di Finalità inoltrate: servono etichette e colonne corrette per le richieste di fruizione.
2. **E2 Richieste ricevute**: la colonna "Data ricezione richiesta" e il filtro "Includi richieste a e-service archiviati" vs "Includi richieste archiviate" sono due filtri distinti: confermare la semantica.
3. **E4 I miei template e-service**: è presente "Filtri" ma nessun contenuto del drawer. Quali filtri?
4. **C1 Catalogo template e-service**: pulsante "Vai all'e-service" su una scheda di template: confermare il testo ("Vai al template"?) e la destinazione.
5. **F3 I miei template finalità**: la colonna "Stato finalità" probabilmente è "Stato template"; l'indicazione "Tratta/Non tratta dati personali" è mostrata in colonna ma il filtro è nel drawer: confermare.
6. **Breadcrumb**: in alcune viste compare "Fruizione > Richieste inviate" anche nelle pagine di Erogazione (es. Finalità ricevute): confermare i breadcrumb corretti.
7. **Menu laterale**: nel Figma variano le voci ("Il mio ente" vs "Profilo ente", "Template e-service", "I miei template e-service", "Richieste inoltrate" vs "Richieste inviate"): confermare se la revisione del menu è in questo perimetro.
8. **Etichette di stato**: "attivo/sospeso/in bozza/in archiviazione/AFFIDATO in delega/ricevuto in delega" – confermare la tassonomia dei badge, coerente con gli stati di dominio (E-service: `Draft`, `Published`, `Suspended`, `Archived`, `Deprecated`, `Archiving`, ...).
9. **Persistenza** di filtri e ordinamento nella navigazione (ritorno dal dettaglio alla lista): non specificata.
10. **Dimensione pagina** (default 10, 12 per i cataloghi) e valori selezionabili.
