# ConstraintIQ: data flow (WP-001)

Audited at commit `a61d868`. Diagrams use Mermaid (GitHub renders them).

## 1. System context

```mermaid
flowchart LR
  subgraph Public_APIs[Public APIs]
    EX[Elexon Insights]
    NE[NESO data portal]
    OM[Open-Meteo]
    CI[Carbon Intensity]
    OC[Octopus]
    PC[postcodes.io]
    EUo[Elia, ODRE, REE, SMARD]
  end
  subgraph Keyed_or_no_CORS[No CORS or user keys]
    ENT[ENTSO-E]
    EDS[Energinet, Nord Pool]
    KEY[Fingrid, TenneT, Netztransparenz]
    ANT[Claude API]
  end
  subgraph Hosts
    WEB[Browser: app/index.html]
    DESK[Desktop: Electron window + main.js]
    WK[Cloudflare Worker: proxy.js, pages.mjs, visits.mjs]
  end
  subgraph GitHub
    REPO[(repo: data/ and app/)]
    SNAP[(branch snapshots)]
    FC[(branch forecasts)]
    GHA[Actions: snapshot.yml, forecast.yml, pages.yml]
  end

  WEB -->|fetch, CORS| EX & NE & OM & CI & OC & PC & EUo
  WEB -->|direct with user key| ANT
  WEB -->|/proxy/*| WK
  WK --> ENT & EDS & KEY
  DESK -->|IPC bmw:*| ENT & EDS & KEY & ANT
  DESK -->|same page code| EX & NE
  GHA -->|jsdom runs the page| EX & NE
  GHA --> SNAP & FC
  WK -->|reads| SNAP
  WEB -->|track record| FC
  WEB -->|/data/index.json| WK
  REPO -->|push to main: Workers Builds + Pages| WK
```

## 2. Reference data pipeline (build time)

```mermaid
flowchart LR
  REPD[DESNZ REPD] --> BB[build-batteries.mjs] & BP[build-pipeline.mjs] & BA[build-areas.mjs]
  TEC[NESO TEC register] --> BB & BT[build-tec.mjs]
  ELX[Elexon bmunits] --> BB
  SHP[NESO DNO areas + ONS LADs] --> BS[build-shapes.mjs] --> SJ[data/shapes.json] --> BA
  OFG[Ofgem cap workbook] --> BPC[build-pricecap.mjs]
  HAND[Research by hand / Admin page] --> OW[data/owners.csv] & LOC[data/locations.csv] & CFG[data/config.json] & EUO[data/eu-owners.csv]
  BB --> BC[data/batteries.csv]
  BP --> PC2[data/battery-pipeline.csv]
  BA --> AC[data/area-projects.csv]
  BT --> TQ[data/tec-queue.csv]
  BPC --> PCC[data/pricecap.csv]
  OW & LOC & CFG & EUO & BC & PC2 & AC & TQ & PCC & SJ --> SYNC[sync-*.mjs]
  SYNC -->|writes between MARKER:BEGIN / END| HTML[app/index.html generated blocks]
  ADM[Admin page: Write to repo, desktop from source] --> AW[scripts/admin-write.mjs] --> OW & LOC & CFG
```

Tests check every generated block matches its `data/` file. The page also lets Admin overrides (`ADMIN`) lay over
the built-in data at run time (`applyAdmin`), kept only in the visitor's browser or settings folder.

## 3. Loading one settlement day (the core path)

```mermaid
sequenceDiagram
  participant U as User (date, Load day)
  participant P as Page
  participant C as CACHE / LMEM
  participant E as Elexon
  participant N as NESO
  U->>P: date D
  P->>C: day in memory? (complete, or < 1 h old if recent)
  alt hit
    C-->>P: M
  else miss
    P->>E: /reference/bmunits/all (cached 7 days in bmw_ref)
    par 12 context datasets
      P->>E: cashflows offer + bid, DISBSAD (D and D-1 22:00+), MID, system prices, FUELHH, solar, wind forecast, demand, LoLP, SYSWARN
      P->>P: Carbon Intensity API
    and boundaries
      P->>N: SQL on BOUND_RES for D
    and stack
      P->>E: 50 SPs × offer/bid stack (8 at a time)
    end
    P->>P: compute(D, raw, ref) → units, stations, leads, owners, fuels, regions, rows by SP, split, trades
    P->>P: buildMix, bndDay
    P->>E: PN + MELS for top 12 offer earners → holdback
    P->>C: cache only if cashflows, trades, stack and PN all complete
  end
  P->>P: renderAll → hero, Command Centre, every section, products, brief (dayBrief)
  P->>P: status line names any failed parts (M.failed, stackFail, pnFail)
  P-->>U: page; then loadVs (7 earlier days), loadCosts, loadDemand, loadTariffs in background
```

## 4. Periods (Compare days, League tables, Battery revenue)

```mermaid
flowchart LR
  F[From, to] --> LL[loadLight per day]
  LL -->|day ≥ 3 days old| IDB[(IndexedDB bmw/l2)]
  LL -->|recent| LMEM[(LMEM 1 h)]
  LL --> EXC[Elexon cashflows + DISBSAD]
  IDB --> AGG[Add up: renderOwn, cmp, brBuild]
  AGG --> YOY[Year earlier: yearBefore]
  BRA[NESO auction results SQL] --> AGG
  BRW[PN stream + MID → wholesale estimate] --> AGG
  AGG --> OUT[Tables, charts, period map, HTML reports, data products]
```

## 5. Daily jobs and server-rendered pages

```mermaid
flowchart LR
  CRON1[07:40 and 12:40 UTC] --> SD[snapshot-daily.mjs: page in jsdom]
  SD -->|loadDay per date via the form| EXN[Elexon + NESO]
  SD -->|daySnap M| DAYS[days/date.json]
  DAYS --> AGG2[aggregate: index, league, stations]
  AGG2 --> CARD[cardHtml → headless Chrome → og/day/date.png]
  DAYS & AGG2 & CARD -->|force-replace one commit| SNAPB[(snapshots branch)]
  SNAPB -->|raw.githubusercontent, edge cache 10 min| PG[worker/pages.mjs: /day, /station, /league, RSS, sitemap, /data/index.json]
  CRON2[13:15 UTC] --> FD[forecast-daily.mjs: page in jsdom, demPredict]
  FD --> FCB[(forecasts branch: forecasts.csv)]
  FCB --> TR[Page: loadTrack]
```

## 6. Europe

```mermaid
flowchart LR
  EP[Europe page] -->|window.bmw.europe.query| B{Desktop?}
  B -->|yes: IPC| MAIN[main.js → europe.js: allow-list, token from entsoe.json, rate limit, unzip]
  B -->|no: webBridge| PX[/proxy/entsoe with token from bmw_entsoe/]
  PX --> EJS[europe.js same allow-lists]
  MAIN & EJS --> ENTSO[ENTSO-E]
  EP -->|directJson| CORS[Elia, ODRE, REE, SMARD]
  EP -->|fetchJson| OPEN[Energinet, Nord Pool via main or proxy]
  EP -->|fetchKeyed| KEYD[Fingrid, TenneT, Netztransparenz via main or proxy]
```

## 7. Where user data lives

Nothing about a visitor is stored on a server except an anonymous daily visit hash in Cloudflare Analytics Engine.
Dashboards, watchlist, admin overrides, keys (browser copy) and choices are in the visitor's localStorage; cached
days in IndexedDB; desktop keys encrypted in the settings folder. A full postcode is sent to postcodes.io when typed;
a council name is never sent anywhere.
