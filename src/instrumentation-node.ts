import { startWorker } from './lib/analyzer/worker';

if (process.env.WORKER_IN_APP !== 'false' && process.env.NEXT_PHASE !== 'phase-production-build') {
  startWorker();
}
