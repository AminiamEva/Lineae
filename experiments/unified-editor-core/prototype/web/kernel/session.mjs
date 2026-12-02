// Kernel session: WebSocket client for the prototype host. Correlates
// replies by cmd name (rtex echoes the cmd in `reply`); dispatches rtex
// events to subscribers.
export class Session {
  constructor(url = `ws://${location.host}/ws`) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map(); // cmd name -> {resolve, reject, timer, id}
    this.byId = new Map(); // message id -> cmd name (host replies correlate by id)
    this.chains = new Map(); // cmd name -> Promise tail (serializes same-cmd sends)
    this.listeners = new Map();
    this.ws.addEventListener('message', ev => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'host-reply' && msg.id != null) {
        const key = this.byId.get(msg.id);
        const entry = key != null ? this.pending.get(key) : null;
        if (entry && entry.id === msg.id) {
          this.pending.delete(key);
          this.byId.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.ok === false) entry.reject(new Error(msg.error ?? `host error: ${key}`));
          else entry.resolve({ reply: key, result: msg });
        }
        return;
      }
      if (msg.type === 'rtex' && msg.payload?.reply) {
        const entry = this.pending.get(msg.payload.reply);
        if (entry) {
          this.pending.delete(msg.payload.reply);
          this.byId.delete(entry.id);
          clearTimeout(entry.timer);
          entry.resolve(msg.payload);
          return;
        }
        // rtex error replies carry reply:'error' with no cmd correlation;
        // reject the oldest in-flight request (same-cmd sends are
        // serialized, so at most one edit is ever in flight per cmd).
        if (msg.payload.reply === 'error') {
          const oldest = this.pending.entries().next().value;
          if (oldest) {
            const [key, err] = oldest;
            this.pending.delete(key);
            this.byId.delete(err.id);
            clearTimeout(err.timer);
            err.reject(new Error(msg.payload.message ?? `rtex error: ${key}`));
          }
          return;
        }
      }
      if (msg.type === 'rtex') {
        this.emit(msg.payload.event ?? 'raw', msg.payload);
      }
    });
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  emit(event, payload) {
    for (const fn of this.listeners.get(event) ?? []) fn(payload);
  }

  // Same-cmd sends are serialized on a FIFO chain: rtex replies in command
  // order, and dropping an edit on the floor would desynchronize the source
  // mirror from the engine.
  send(obj, timeoutMs = 30000) {
    const key = obj.cmd;
    const attempt = () => {
      if (this.ws.readyState !== 1) return Promise.reject(new Error('ws not open'));
      return new Promise((resolve, reject) => {
        const id = this.nextId++;
        const timer = setTimeout(() => {
          this.pending.delete(key);
          this.byId.delete(id);
          reject(new Error(`rtex reply timeout: ${key}`));
        }, timeoutMs);
        this.pending.set(key, { resolve, reject, timer, id });
        this.byId.set(id, key);
        this.ws.send(JSON.stringify({ id, ...obj }));
      });
    };
    const prev = this.chains.get(key) ?? Promise.resolve();
    const next = prev.then(attempt, attempt);
    this.chains.set(key, next.catch(() => {}));
    return next;
  }
}
