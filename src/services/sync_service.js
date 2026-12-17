/**
 * sync_service.js — offline mutation outbox sync.
 * executeOrQueue() tries sendFn immediately; network (status 0) and 5xx
 * failures queue into the offline store's mutation_outbox, while 4xx
 * failures are permanent and thrown. flushOutbox() replays FIFO, dropping
 * items on 2xx/4xx and retrying with exponential backoff on network/5xx.
 * A window 'online' listener flushes the outbox when connectivity returns.
 */
const BASE_DELAY_MS = 1000, MAX_DELAY_MS = 30000;
function statusOf(v) {
  if (typeof v === 'number') return v;
  if (typeof v?.status === 'number') return v.status;
  if (typeof v?.statusCode === 'number') return v.statusCode;
  if (typeof v?.response?.status === 'number') return v.response.status;
  return v?.ok === true ? 200 : v?.ok === false ? 500 : undefined; // undefined = success
}
const errorStatus = (e) => e?.status ?? e?.statusCode ?? e?.response?.status ?? e?.cause?.status ?? 0;
const isClientError = (s) => s >= 400 && s < 500;
const isRetryable = (s) => s === 0 || s >= 500;
function httpError(status, result) {
  const err = new Error(`Request failed with status ${status}`);
  err.name = 'HttpError'; err.status = status; err.response = result; return err;
}
/** store: offline store (enqueue/list/removeMutation). sendFn: ({method,url,body,clientMutationId}) => Promise<result|{status}> (positional form also accepted); may reject with err.status. onStatusChange?: ('queued'|'syncing'|'retrying'|'idle') => void */
export function createSyncService({ store, sendFn, onStatusChange } = {}) {
  if (typeof sendFn !== 'function') throw new TypeError('createSyncService requires a sendFn function');
  if (!store || typeof store.enqueueMutation !== 'function' || typeof store.listMutations !== 'function' || typeof store.removeMutation !== 'function') {
    throw new TypeError('createSyncService requires a store with enqueueMutation/listMutations/removeMutation');
  }
  let retryTimer = null, retryAttempt = 0, flushing = null;
  const notify = (s) => { try { onStatusChange?.(s); } catch { /* listener errors must not break sync */ } };
  const normalize = (i = {}) => ({ method: i.method || 'POST', url: i.url, body: i.body,
    clientMutationId: i.clientMutationId ?? i.client_mutation_id });
  function send(item) {
    const { method, url, body, clientMutationId } = normalize(item);
    return sendFn.length >= 2 ? sendFn(method, url, body, clientMutationId)
      : sendFn({ method, url, body, clientMutationId });
  }
  async function enqueue(item) {
    await store.enqueueMutation(normalize(item)); notify('queued'); return { queued: true };
  }
  async function executeOrQueue(input) {
    const item = normalize(input);
    let result;
    try { result = await send(item); }
    catch (err) { if (isClientError(errorStatus(err))) throw err; return enqueue(item); }
    const status = statusOf(result);
    if (isClientError(status)) throw httpError(status, result);
    if (isRetryable(status)) return enqueue(item);
    return result;
  }
  function scheduleRetry() {
    if (retryTimer) clearTimeout(retryTimer);
    const delay = Math.min(BASE_DELAY_MS * 2 ** retryAttempt, MAX_DELAY_MS);
    retryAttempt += 1;
    retryTimer = setTimeout(() => { retryTimer = null; void flushOutbox(); }, delay);
    retryTimer?.unref?.(); notify('retrying');
  }
  const remove = async (item) => { try { if ('id' in item) await store.removeMutation(item.id); } catch { /* resend is idempotent */ } };
  async function flushOnce() {
    let items;
    try { items = await store.listMutations(); } catch { scheduleRetry(); return { flushed: 0, remaining: 0 }; }
    if (!Array.isArray(items) || items.length === 0) { retryAttempt = 0; notify('idle'); return { flushed: 0, remaining: 0 }; }
    notify('syncing');
    let flushed = 0;
    for (const item of items) { // FIFO: store returns key (insertion) order
      let result;
      try { result = await send(item); }
      catch (err) {
        const st = errorStatus(err);
        if (st === 401 || st === 403 || !isClientError(st)) { scheduleRetry(); return { flushed, remaining: items.length - flushed }; }
        await remove(item); flushed += 1; continue; // 4xx: permanent, drop it
      }
      const st = statusOf(result);
      if (isRetryable(st) || st === 401 || st === 403) { scheduleRetry(); return { flushed, remaining: items.length - flushed }; }
      await remove(item); flushed += 1; // 2xx (or resolved 4xx / status-less success)
    }
    retryAttempt = 0;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    notify('idle'); return { flushed, remaining: 0 };
  }
  async function flushOutbox() {
    if (flushing) return flushing; // coalesce concurrent flushes
    flushing = flushOnce().finally(() => { flushing = null; });
    return flushing;
  }
  const eventTarget = globalThis.window ?? globalThis;
  if (typeof eventTarget?.addEventListener === 'function') eventTarget.addEventListener('online', () => { void flushOutbox(); });
  return { executeOrQueue, flushOutbox };
}
export default createSyncService;
