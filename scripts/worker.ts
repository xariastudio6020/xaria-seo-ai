/** Ayrı süreç olarak işleyici (WORKER_IN_APP=false kullanıldığında). */
import { startWorker } from '../src/lib/analyzer/worker';

const stop = startWorker();
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => { await stop(); process.exit(0); });
}
