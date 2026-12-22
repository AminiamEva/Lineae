// Local recovery is a best-effort crash checkpoint, never an automatic disk save.
export function recoveryDrafts(files){
  return [...files].filter(file=>file.dirty).map(({path,saved,draft,hadBom,writeGroup})=>
    ({path,saved,draft,hadBom:hadBom??false,...(writeGroup?{writeGroup}:{})}));
}
export class RecoveryStore {
  constructor(storage, root) { this.storage=storage; this.key='lineae:project-recovery:v1:'+root; }
  read() {
    const raw=this.storage.getItem(this.key);if(!raw)return [];
    const data=JSON.parse(raw);
    if(!Array.isArray(data) || data.some(file=>typeof file.path!=='string' || typeof file.saved!=='string' || typeof file.draft!=='string'))throw new Error('Invalid project recovery data');
    return data;
  }
  checkpoint(files) {
    const drafts=recoveryDrafts(files);
    if(drafts.length)this.storage.setItem(this.key,JSON.stringify(drafts));else this.storage.removeItem(this.key);
  }
}

// Store only a fingerprint of a skipped version. Its source stays in the
// existing recovery backend and a changed draft can still be offered.
export async function recoveryOffers(versions, storage, root) {
  const key = 'lineae:project-recovery-skipped:v1:' + root;
  if (!root) storage = null;
  const groups = new Map();
  for (const version of versions) {
    const drafts = version.drafts.map(({path,saved,draft,hadBom}) => [path,saved,draft,!!hadBom]);
    drafts.sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
    const payload = new TextEncoder().encode(JSON.stringify(drafts));
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', payload)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    if (!groups.has(digest)) groups.set(digest, []);
    groups.get(digest).push(version);
  }
  const readSkips = () => {
    try {
      const values = JSON.parse(storage?.getItem(key) ?? '[]');
      if (Array.isArray(values)) return new Set(values.filter(digest => groups.has(digest)));
    } catch {}
    return new Set();
  };
  const save = skipped => {
    try {
      if (skipped.size) storage?.setItem(key, JSON.stringify([...skipped]));
      else storage?.removeItem(key);
    } catch {}
  };
  const skipped = readSkips();
  save(skipped);
  return {
    versions:[...groups].filter(([digest, versions]) => !skipped.has(digest) && versions.some(version => !version.skipped))
      .map(([digest, versions]) => ({digest, versions})),
    skip(digest) {
      const choices = readSkips();
      choices.add(digest);
      save(choices);
    },
  };
}
