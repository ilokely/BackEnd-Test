# 📄 Document Generation Service

> Ultra-optimised Node.js/TypeScript API for CERFA & convention batch generation  
> 1 000 documents en parallèle · Bull + Redis · Worker threads · GridFS · Prometheus

---

## Table des matières

1. [Architecture](#architecture)
2. [Choix techniques](#choix-techniques)
3. [Endpoints](#endpoints)
4. [Lancer le projet](#lancer-le-projet)
5. [Benchmark](#benchmark)
6. [Variables d'environnement](#variables-denvironnement)
7. [Sécurité](#sécurité)

---

## Architecture

### Sequence diagram – batch processing

```
Client                  API (Express)          Bull Queue (Redis)       Worker Pool
  │                         │                        │                       │
  │  POST /api/documents/batch                        │                       │
  │  { userIds: [...1000] } │                        │                       │
  │────────────────────────>│                        │                       │
  │                         │  INSERT batch + docs   │                       │
  │                         │  (MongoDB bulk write)  │                       │
  │                         │                        │                       │
  │                         │  queue.addBulk(jobs)──>│                       │
  │                         │                        │                       │
  │  202 { batchId }        │                        │                       │
  │<────────────────────────│                        │                       │
  │                         │                        │  dequeue (concurrency=20)
  │                         │                        │──────────────────────>│
  │                         │                        │                       │ spawn Worker Thread
  │                         │                        │                       │ generatePdf()
  │                         │                        │                       │ (timeout 5s)
  │                         │                        │                       │
  │                         │                        │  UPDATE doc=completed │
  │                         │                        │  uploadGridFS()       │
  │                         │                        │  notifyDocuSign() ←──>│ Circuit Breaker
  │                         │                        │<──────────────────────│
  │                         │                        │                       │
  │  GET /api/documents/batch/:batchId               │                       │
  │────────────────────────>│                        │                       │
  │  { status, processed }  │                        │                       │
  │<────────────────────────│                        │                       │
  │                         │                        │                       │
  │  GET /api/documents/:id │                        │                       │
  │────────────────────────>│                        │                       │
  │                         │  GridFS stream ────────│──────────────────────>│
  │  ← PDF stream           │                        │                       │
  │<────────────────────────│                        │                       │
```

### Composants

```
src/
├── config/          # Variables d'environnement typées
├── models/          # Mongoose : Batch, Document
├── services/
│   ├── pdfService.ts       # Pool de worker threads (semaphore + timeout)
│   ├── gridfs.ts           # Upload/stream PDF via GridFSBucket
│   ├── circuitBreaker.ts   # opossum : DocuSign avec fallback
│   ├── batchService.ts     # Logique métier batch
│   ├── documentService.ts  # Récupération document
│   └── logger.ts           # pino JSON structuré
├── queues/
│   ├── documentQueue.ts    # Bull + Redis, fallback in-memory
│   └── worker.ts           # Processor Bull (concurrence configurable)
├── workers/
│   └── pdfWorker.ts        # Worker thread PDF (pdfkit)
├── api/
│   ├── middlewares/        # errorHandler, rateLimiter, validation
│   └── routes/             # batch, document, health, metrics
├── metrics/
│   └── prometheus.ts       # Counters, Histograms, Gauges
└── swagger/
    └── swaggerConfig.ts    # OpenAPI 3.0 spec
```

---

## Choix techniques

### Pourquoi Bull (avec Redis) ?
Bull est la bibliothèque de queues Node.js la plus mature. Elle offre nativement :
- **Concurrence configurable** : `queue.process(N, processor)` – 20 workers en parallèle
- **Retry avec backoff exponentiel** : `attempts: 3, backoff: { type: 'exponential', delay: 1000 }`
- **Persistence** : les jobs survivent aux redémarrages (Redis AOF)
- **Dashboard** (Bull Board) prêt à brancher
- **addBulk** : enfile 1000 jobs en une seule opération Redis Pipeline

Alternative envisagée : BullMQ (même auteur, plus récent). Choix de Bull pour la maturité de l'écosystème et la compatibilité ioredis v4.

### Pourquoi GridFS ?
Les PDF générés dépassent souvent 1 MB. Stocker des binaires dans un champ BSON MongoDB dépasse la limite de 16 MB par document.  
GridFS divise les fichiers en chunks de 255 KB, les indexe, et permet un **streaming direct** sans charger le fichier en mémoire. Avantages :
- Pas besoin d'un service de fichiers externe (S3) pour ce contexte
- Streaming natif `openUploadStream` / `openDownloadStream`
- Metadata (batchId, userId, type) indexable

Alternative envisagée : S3 / MinIO pour un vrai environnement de production.

### Pourquoi Worker Threads pour les PDF ?
`pdfkit` est une opération **CPU-bound**. L'exécuter dans la boucle d'événements principal bloquerait les requêtes HTTP.  
Les Worker Threads Node.js permettent un vrai parallélisme CPU. Comparé à `child_process` : partage de mémoire possible, pas de sérialisation JSON du buffer (transfert par `ArrayBuffer`).

### Pourquoi opossum pour le Circuit Breaker ?
opossum est la référence Node.js pour le pattern Circuit Breaker (Martin Fowler). Il gère automatiquement les états CLOSED → OPEN → HALF_OPEN avec sliding window configurable.

---

## Endpoints

| Méthode | Route | Description |
|---------|-------|-------------|
| `POST` | `/api/documents/batch` | Crée un batch, retourne `batchId` |
| `GET` | `/api/documents/batch/:batchId` | Statut + liste des documents |
| `GET` | `/api/documents/:documentId` | Stream PDF généré |
| `GET` | `/health` | Health check (MongoDB, Redis, Queue) |
| `GET` | `/metrics` | Métriques Prometheus |
| `GET` | `/api/docs` | Swagger UI |

### Exemple cURL

```bash
# 1. Créer un batch de 5 documents
curl -X POST http://localhost:3000/api/documents/batch \
  -H "Content-Type: application/json" \
  -d '{"userIds": ["u-001","u-002","u-003","u-004","u-005"]}'

# Réponse : { "success": true, "data": { "batchId": "uuid-...", "status": "processing" } }

# 2. Vérifier le statut
curl http://localhost:3000/api/documents/batch/<batchId>

# 3. Télécharger un PDF
curl http://localhost:3000/api/documents/<documentId> --output doc.pdf

# 4. Health check
curl http://localhost:3000/health

# 5. Métriques Prometheus
curl http://localhost:3000/metrics
```

---

## Lancer le projet

### Prérequis
- Docker & Docker Compose v2
- Node.js 20+ (pour le développement local)

### Production (recommandé)

```bash
# 1. Cloner le dépôt
git clone https://github.com/votre-user/docgen-service.git
cd docgen-service

# 2. Lancer l'ensemble de la stack
docker-compose up --build

# Services disponibles :
#  API      → http://localhost:3000
#  Swagger  → http://localhost:3000/api/docs
#  Health   → http://localhost:3000/health
#  Metrics  → http://localhost:3000/metrics
#  Grafana  → http://localhost:3001  (admin / admin)
#  Prometheus → http://localhost:9090
```

### Développement local

```bash
# 1. Démarrer Redis et MongoDB uniquement
docker-compose up mongo redis -d

# 2. Installer les dépendances
npm install

# 3. Créer le fichier d'environnement
cp .env.example .env

# 4. Démarrer l'API (avec hot-reload)
npm run dev

# 5. (Optionnel) Worker séparé
npm run dev:worker
```

### Tests

```bash
# Tous les tests avec couverture
npm test

# Mode watch
npm run test:watch

# Lint
npm run lint
```

---

## Benchmark

```bash
# L'API doit être démarrée
npm run dev

# Dans un autre terminal
npm run benchmark

# Options
BATCH_SIZE=500 API_BASE=http://localhost:3000 npm run benchmark
```

Exemple de sortie :
```
════════════════════════════════════════════════════════════
  DOCUMENT GENERATION SERVICE – BENCHMARK
════════════════════════════════════════════════════════════
  Batch size  : 1000
  Target API  : http://localhost:3000
────────────────────────────────────────────────────────────

[1/3] Sending batch request…
    batchId: 3f8b2c1a-...
    Time to accept: 42ms

[2/3] Polling batch status…

Elapsed(s)   Processed    Failed     docs/s     CPU%     Mem(MB)
────────────────────────────────────────────────────────────
2s           48           0          24         62%      124MB
4s           112          0          28         71%      138MB
...
60s          1000         0          17         48%      142MB

════════════════════════════════════════════════════════════
[3/3] BENCHMARK REPORT
════════════════════════════════════════════════════════════
  Status              : COMPLETED
  Total time          : 63.40s
  Documents processed : 1000 / 1000
  Documents failed    : 0
  Avg throughput      : ~17 docs/s
  Peak throughput     : 28 docs/s
  Avg CPU             : 61%
  Peak memory         : 142MB

  Throughput over time (docs/s):
  ▂▃▅▆▇█▇▆▅▄▄▃▃▃▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂
```

---

## Variables d'environnement

| Variable | Défaut | Description |
|----------|--------|-------------|
| `PORT` | `3000` | Port HTTP |
| `MONGODB_URI` | `mongodb://localhost:27017/docgen` | URI MongoDB |
| `REDIS_HOST` | `localhost` | Hôte Redis |
| `REDIS_PORT` | `6379` | Port Redis |
| `BULL_CONCURRENCY` | `20` | Workers Bull parallèles |
| `BULL_ATTEMPTS` | `3` | Tentatives de retry |
| `BULL_BACKOFF_DELAY` | `1000` | Délai initial backoff (ms) |
| `PDF_TIMEOUT_MS` | `5000` | Timeout génération PDF |
| `PDF_WORKER_THREADS` | `4` | Threads parallèles PDF |
| `RATE_LIMIT_MAX` | `100` | Max requêtes / fenêtre |
| `LOG_LEVEL` | `info` | Niveau de log pino |

---

## Sécurité

- **Validation** : `express-validator` sur tous les inputs (types, longueurs, formats UUID)
- **Rate limiting** : global (`100/15min`) + batch strict (`10/min`)
- **Secrets** : via variables d'environnement, jamais en dur dans le code
- **Non-root Docker** : utilisateur `nodeuser` (UID 1001) dans le container
- **Graceful shutdown** : SIGTERM intercepté, jobs en cours terminés proprement
- **TypeScript strict** : `strict: true` + `noImplicitReturns` + `noUnusedLocals`
