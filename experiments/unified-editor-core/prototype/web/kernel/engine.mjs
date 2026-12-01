// Engine client: owns the rtex session protocol on the kernel side.
// Invariant: every applied frame must match the exact source revision it
// was compiled from; older frames are rejected, never applied.

export class Engine {
  constructor(session) {
    this.session = session;
    this.sourceRevision = 0;
    this.layoutVersion = 0;
    this.contextRevision = 0;
    this.spans = [];
    this.pages = new Map(); // page number -> {page, exact, hash, dl}
    this.placements = new Map(); // par_id -> placement {par_id, fragments, lines, kind}
    this.subscribers = new Set();
    session.on('LayoutUpdate', e => this.applyLayoutUpdate(e));
    session.on('ParagraphUpdate', e => this.applyParagraphUpdate(e));
    session.on('SessionFailure', e => this.notify({ kind: 'failure', ...e }));
    session.on('Diagnostics', e => this.notify({ kind: 'diagnostics', ...e }));
  }

  subscribe(fn) {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  notify(change) {
    for (const fn of this.subscribers) fn(change);
  }

  async setDocument(text) {
    const reply = await this.session.send({ cmd: 'set_document', text });
    this.sourceRevision = reply.result?.source_revision ?? this.sourceRevision;
    return reply;
  }

  async requestLayout() {
    return this.session.send({ cmd: 'request_layout' });
  }

  async refreshSpans() {
    const reply = await this.session.send({ cmd: 'spans', path: 'main.tex' });
    this.spans = reply.spans ?? [];
    return this.spans;
  }

  async edit(start, end, text) {
    const reply = await this.session.send({ cmd: 'edit', start, end, text });
    this.sourceRevision = reply.result?.source_revision ?? this.sourceRevision;
    return reply;
  }

  applyLayoutUpdate(e) {
    if (e.versions.source_revision < this.sourceRevision) {
      this.notify({ kind: 'stale-layout-rejected', versions: e.versions });
      return;
    }
    this.sourceRevision = e.versions.source_revision;
    this.layoutVersion = e.versions.layout_version;
    this.contextRevision = e.versions.context_revision ?? this.contextRevision;
    for (const p of e.pages_changed ?? []) {
      if (p?.page != null && p?.dl) this.pages.set(p.page, p);
    }
    for (const pl of e.placements ?? []) this.placements.set(pl.par_id, pl);
    this.notify({ kind: 'layout', ...e });
  }

  applyParagraphUpdate(e) {
    if (e.versions.source_revision < this.sourceRevision) {
      this.notify({ kind: 'stale-paragraph-rejected', versions: e.versions });
      return;
    }
    this.sourceRevision = e.versions.source_revision;
    this.notify({ kind: 'paragraph', ...e });
  }
}
