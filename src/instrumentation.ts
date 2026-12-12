/** Sunucu açılınca arka plan işleyiciyi başlatır (WORKER_IN_APP=false ile kapatılabilir). */
export async function register() {
  // Bu koşul derleme sırasında sabitlenir; Edge derlemesine Node modülleri girmez.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}
