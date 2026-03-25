/**
 * Benchmark Script
 * Launches a batch of 1000 documents and measures:
 *  - Total elapsed time
 *  - CPU & memory snapshots
 *  - Documents per second throughput
 *  - Per-poll latency histogram
 *
 * Usage:
 *   npx ts-node --transpile-only benchmark/benchmark.ts
 *   (API must be running: npm run dev)
 */
import http from 'http';
import os from 'os';

const API_BASE = process.env.API_BASE ?? 'http://localhost:3000';
const BATCH_SIZE = parseInt(process.env.BATCH_SIZE ?? '1000', 10);
const POLL_INTERVAL_MS = 2_000;
const MAX_WAIT_MS = 10 * 60 * 1000; // 10 minutes

// ── Helpers ───────────────────────────────────────────────────────────────────

function request<T>(
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; data: T }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : undefined;
    const options: http.RequestOptions = {
      method,
      hostname: new URL(API_BASE).hostname,
      port: parseInt(new URL(API_BASE).port || '3000', 10),
      path,
      headers: {
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    };

    const req = http.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => (raw += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode ?? 0, data: JSON.parse(raw) });
        } catch {
          resolve({ status: res.statusCode ?? 0, data: raw as T });
        }
      });
    });

    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cpuPercent(): number {
  const cpus = os.cpus();
  let user = 0, nice = 0, sys = 0, idle = 0, irq = 0;
  for (const cpu of cpus) {
    user += cpu.times.user;
    nice += cpu.times.nice;
    sys  += cpu.times.sys;
    idle += cpu.times.idle;
    irq  += cpu.times.irq;
  }
  const total = user + nice + sys + idle + irq;
  return Math.round(((total - idle) / total) * 100);
}

function memMb(): number {
  const used = process.memoryUsage();
  return Math.round(used.heapUsed / 1024 / 1024);
}

// ── Main ──────────────────────────────────────────────────────────────────────

interface BatchStatusData {
  batchId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  totalDocuments: number;
  processedDocuments: number;
  failedDocuments: number;
}

interface Snapshot {
  elapsed: number;
  processed: number;
  failed: number;
  cpuPct: number;
  memMb: number;
  docsPerSec: number;
}

async function run(): Promise<void> {
  console.log('═'.repeat(60));
  console.log('  DOCUMENT GENERATION SERVICE – BENCHMARK');
  console.log('═'.repeat(60));
  console.log(`  Batch size  : ${BATCH_SIZE}`);
  console.log(`  Target API  : ${API_BASE}`);
  console.log(`  Poll every  : ${POLL_INTERVAL_MS}ms`);
  console.log('─'.repeat(60));

  // ① Generate userIds
  const userIds = Array.from({ length: BATCH_SIZE }, (_, i) =>
    `bench-user-${String(i + 1).padStart(4, '0')}`
  );

  // ② POST /api/documents/batch
  console.log('\n[1/3] Sending batch request…');
  const t0 = Date.now();

  const createRes = await request<{ success: boolean; data: { batchId: string } }>(
    'POST',
    '/api/documents/batch',
    { userIds }
  );

  if (!createRes.data.success) {
    console.error('❌  Batch creation failed:', createRes.data);
    process.exit(1);
  }

  const { batchId } = createRes.data.data;
  console.log(`    batchId: ${batchId}`);
  console.log(`    Time to accept: ${Date.now() - t0}ms`);

  // ③ Poll until completed
  console.log('\n[2/3] Polling batch status…\n');
  console.log(
    `${'Elapsed(s)'.padEnd(12)} ${'Processed'.padEnd(12)} ${'Failed'.padEnd(10)} ${'docs/s'.padEnd(10)} ${'CPU%'.padEnd(8)} ${'Mem(MB)'}`
  );
  console.log('─'.repeat(60));

  const snapshots: Snapshot[] = [];
  const deadline = Date.now() + MAX_WAIT_MS;
  let finalStatus: BatchStatusData | null = null;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));

    const statusRes = await request<{ success: boolean; data: BatchStatusData }>(
      'GET',
      `/api/documents/batch/${batchId}`
    );

    const d = statusRes.data.data;
    const elapsed = (Date.now() - t0) / 1000;
    const docsPerSec = elapsed > 0 ? Math.round(d.processedDocuments / elapsed) : 0;

    const snap: Snapshot = {
      elapsed:    Math.round(elapsed),
      processed:  d.processedDocuments,
      failed:     d.failedDocuments,
      cpuPct:     cpuPercent(),
      memMb:      memMb(),
      docsPerSec,
    };
    snapshots.push(snap);

    console.log(
      `${String(snap.elapsed + 's').padEnd(12)} ${String(snap.processed).padEnd(12)} ${String(snap.failed).padEnd(10)} ${String(snap.docsPerSec).padEnd(10)} ${String(snap.cpuPct + '%').padEnd(8)} ${snap.memMb}MB`
    );

    if (d.status === 'completed' || d.status === 'failed') {
      finalStatus = d;
      break;
    }
  }

  // ④ Final report
  const totalMs = Date.now() - t0;

  console.log('\n' + '═'.repeat(60));
  console.log('[3/3] BENCHMARK REPORT');
  console.log('═'.repeat(60));

  if (!finalStatus) {
    console.log('⚠️  Timed out waiting for batch completion');
  } else {
    const avgCpu = Math.round(snapshots.reduce((s, n) => s + n.cpuPct, 0) / snapshots.length);
    const peakMem = Math.max(...snapshots.map((s) => s.memMb));
    const avgDocsPerSec = Math.round(snapshots.slice(-3).reduce((s, n) => s + n.docsPerSec, 0) / 3);

    console.log(`  Status              : ${finalStatus.status.toUpperCase()}`);
    console.log(`  Total time          : ${(totalMs / 1000).toFixed(2)}s`);
    console.log(`  Documents processed : ${finalStatus.processedDocuments} / ${finalStatus.totalDocuments}`);
    console.log(`  Documents failed    : ${finalStatus.failedDocuments}`);
    console.log(`  Avg throughput      : ~${avgDocsPerSec} docs/s`);
    console.log(`  Peak throughput     : ${Math.max(...snapshots.map((s) => s.docsPerSec))} docs/s`);
    console.log(`  Avg CPU             : ${avgCpu}%`);
    console.log(`  Peak memory         : ${peakMem}MB`);
    console.log('');

    // ── ASCII throughput sparkline ──
    console.log('  Throughput over time (docs/s):');
    const maxDps = Math.max(...snapshots.map((s) => s.docsPerSec)) || 1;
    const bars = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
    const sparkline = snapshots
      .map((s) => bars[Math.min(7, Math.floor((s.docsPerSec / maxDps) * 8))])
      .join('');
    console.log(`  ${sparkline}`);
    console.log(`  0${''.padEnd(Math.floor(sparkline.length / 2) - 2)}peak=${maxDps} docs/s`);

    // ── Memory sparkline ──
    const maxMem = Math.max(...snapshots.map((s) => s.memMb)) || 1;
    const memSparkline = snapshots
      .map((s) => bars[Math.min(7, Math.floor((s.memMb / maxMem) * 8))])
      .join('');
    console.log('\n  Memory over time (MB):');
    console.log(`  ${memSparkline}`);
    console.log(`  0${''.padEnd(Math.floor(memSparkline.length / 2) - 2)}peak=${maxMem}MB`);

    // ── Detailed CSV dump ──
    console.log('\n  CSV (for external charting):');
    console.log('  elapsed_s,processed,failed,docs_per_sec,cpu_pct,mem_mb');
    snapshots.forEach((s) =>
      console.log(`  ${s.elapsed},${s.processed},${s.failed},${s.docsPerSec},${s.cpuPct},${s.memMb}`)
    );
  }

  console.log('\n' + '═'.repeat(60));
}

run().catch((err) => {
  console.error('Benchmark error:', err);
  process.exit(1);
});
