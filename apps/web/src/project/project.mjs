import {directorySnapshot,removeProjectDirectory,rewriteProjectReferences} from './project-actions.mjs';
import {projectPath, fileKind, directoryTree, reservedProjectEntry, portablePathKey, validateProjectText} from './paths.mjs';
import {scanDependencies, resolveMetadata} from './dependencies.mjs';
import {resolveEngine} from '../typesetting/engine-resolution.mjs';
import {RecoveryStore,recoveryDrafts} from './recovery.mjs';
import {handleStorageId} from './handle-storage.mjs';
import {writeBrowserFile} from '../editor/file-write.mjs';

const editable = kind => kind === 'tex' || kind === 'bib';
const sameBytes = (left, right) => left.length === right.length && left.every((byte, index) => byte === right[index]);
const hasBom = bytes => bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
// Working strings never contain U+FEFF; the BOM is recorded per file and
// re-emitted on save so disk bytes stay identical.
const decode = bytes => new TextDecoder('utf-8', {fatal:true}).decode(bytes);
const encode = (text, bom) => new TextEncoder().encode(bom ? '\uFEFF' + text : text);

/** File handles remain in the adapter; source strings are never newline-normalized. */
export class Project {
  constructor(adapter, id = crypto.randomUUID(), storage = undefined) {
    if(storage===undefined){try{storage=globalThis.localStorage;}catch{storage=null;}}
    this.id = id;
    this.adapter = adapter;
    this.files = new Map();
    this.directories = [];
    this.mainFileId = null;
    this.activeFileId = null;
    this.treeVisible = false;
    this.config = {};
    this.engineChoice = 'auto';
    this.engineRevision=0;
    this.scans = new Map(); this.dependencies = []; this.pathChanges = [];
    this.recovery = adapter.root && storage && !adapter.checkpoint ? new RecoveryStore(storage,adapter.root+(adapter.session?':'+adapter.session:'')) : null;
    this.storage=storage;this.metadataKey=adapter.root?'lineae:project-state:v1:'+adapter.root:null;this.persistenceError='';
    this.pendingCheckpoint=Promise.resolve();this.diskRecovery=[];this.recoveryVersions=[];
    this.mainExclusions=new Set();
    this.pendingOperation=Promise.resolve();
  }
  async open() {
    const entries = await this.adapter.list();
    const files = new Map(), directories = [];
    for (const entry of entries) {
      const path = projectPath(entry.path);
      if (entry.kind === 'directory') { directories.push(path); continue; }
      if (files.has(path)) throw new Error(`Duplicate project path: ${path}`);
      const kind = fileKind(path);
      const bytes = await this.adapter.read(path);
      const text = kind === 'tex' || kind === 'bib' ? decode(bytes) : null;
      files.set(path, {id:crypto.randomUUID(), path, kind, bytes, saved:text, draft:text, dirty:false, hadBom: editable(kind) && hasBom(bytes)});
    }
    this.files = files;
    this.directories = directories;
    let metadata;
    if (this.adapter.loadState) {
      try {
        const state = await this.adapter.loadState();
        if (state) {
          if (!state.files || !Array.isArray(state.drafts)) throw new Error('Invalid disk checkpoint');
          if (state.main || state.engineChoice || Object.keys(state.files).length) metadata = state;
          this.diskRecovery = state.drafts;
          this.recoveryVersions = state.recoveryVersions ?? [];
        }
      } catch (error) {
        this.diskRecoveryError = 'Disk recovery failed; checkpoint retained: ' + error.message;
        this.persistenceError = this.diskRecoveryError;
      }
    }
    const preference = metadata ? null : this.readPreference();
    // An existing desktop project can have settings from before disk persistence.
    if (!metadata) {
      try { metadata = JSON.parse(this.metadataKey && this.storage?.getItem(this.metadataKey) || '{}'); }
      catch (error) { this.persistenceError = error.message; }
    }
    this.engineRevision=Number(metadata?.engineRevision)||0;
    if(preference && preference.revision>=this.engineRevision){
      metadata={...metadata,engineChoice:preference.choice};this.engineRevision=preference.revision;
    }
    this.savedIdentities=metadata?.files ?? {};
    const identities=new Set();
    for(const file of files.values()){const id=metadata?.files?.[file.path];if(typeof id==='string' && !identities.has(id))file.id=id;identities.add(file.id);}
    for(const file of files.values())this.scan(file);
    this.mainCandidates=[...files.values()].filter(file=>this.scans.get(file.id)?.document);
    const main = this.mainCandidates.find(file=>file.path==='main.tex') ?? this.mainCandidates[0] ?? files.get('main.tex') ?? [...files.values()].find(file => file.kind === 'tex');
    this.mainFileId = main?.id ?? null;
    const selected=files.get(metadata?.main);
    if(selected?.kind==='tex')this.mainFileId=selected.id;
    if (['auto','lualatex','xelatex'].includes(metadata?.engineChoice)) {
      this.engineChoice = metadata.engineChoice;
    } else if (metadata?.engineChoice === undefined && selected?.kind === 'tex' &&
      typeof metadata.files?.[selected.path] === 'string' && selected.id === metadata.files[selected.path] &&
      this.resolveTypesetting('xelatex').reason === 'default') {
      this.engineChoice = 'xelatex';
    }
    this.activeFileId = this.mainFileId;
    this.treeVisible = false;
    this.resolveDependencies();
    this.persistMetadata();
    return this;
  }
  file(id) {
    const file = [...this.files.values()].find(file => file.id === id);
    if (!file) throw new Error('Unknown project file');
    return file;
  }
  edit(id, source) { this.editDrafts(new Map([[id,source]])); }
  editDrafts(drafts) {
    // A visual transaction can touch more than one physical file. Validate
    // all owners before publishing any revision or recovery checkpoint.
    const edits=[];
    for(const [id,source] of drafts){
      const file=this.file(id);
      if(file.draft===null||typeof source!=='string')throw new TypeError('Not a text file');
      if(file.draft!==source)edits.push({file,source});
    }
    if(!edits.length)return;
    const linked=new Set();
    for(const {file,source} of edits){
      file.draft=source;
      file.revision=(file.revision??0)+1;
      file.dirty=source!==file.saved;
      this.scan(file);
      if(!file.dirty){delete file.writeGroup;delete file.saveWith;}
      else {
        // Page setup, bibliography and composed edits can write an owner
        // other than the document from which the command was invoked.
        if(file.id!==this.activeFileId)file.saveWith=this.activeFileId;
        if(file.writeGroup)linked.add(file.writeGroup);
      }
    }
    if(edits.length>1){
      // Keep this link through later typing, overlapping transactions and
      // recovery. A group never changes the identity or path of an owner.
      const group=linked.values().next().value??crypto.randomUUID();
      if(linked.size>1)for(const file of this.files.values())if(linked.has(file.writeGroup))file.writeGroup=group;
      for(const {file} of edits)if(file.dirty)file.writeGroup=group;
    }
    this.resolveDependencies();
    this.checkpoint();
  }
  checkpoint() {
    let recoveryError='';
    try {this.recovery?.checkpoint(this.files.values());}
    catch(error){recoveryError='Local draft checkpoint failed: '+error.message;}
    // A local storage quota failure must not block the native durable journal
    // or interrupt model bookkeeping after a successful disk operation.
    this.persistMetadata();
    if(recoveryError)this.persistenceError=[this.persistenceError,recoveryError].filter(Boolean).join(' · ');
  }
  readPreference() {
    try {
      const p=JSON.parse(this.storage?.getItem(this.metadataKey+':engine') ?? 'null');
      if(Number.isSafeInteger(p?.revision) && ['auto','lualatex','xelatex'].includes(p.choice))return p;
    }catch{}
    return null;
  }
  setEngineChoice(choice) {
    if (!['auto','lualatex','xelatex'].includes(choice)) throw new TypeError('Invalid typesetting choice');
    const latest=this.adapter.checkpoint ? null : this.readPreference();
    this.engineRevision=Math.max((latest?.revision ?? 0)+1,this.engineRevision+1,
      Math.floor((performance.timeOrigin+performance.now())*1000));
    this.engineChoice = choice;
    if(!this.adapter.checkpoint && this.metadataKey && this.storage){
      try{this.storage.setItem(this.metadataKey+':engine',JSON.stringify({choice,revision:this.engineRevision}));}
      catch(error){this.preferenceError=error.message;}
    }
    this.persistMetadata();
  }
  resolveTypesetting(globalDefault, liveFile, explicitChoice=this.engineChoice) {
    const root = this.file(this.mainFileId);
    const source = file => ({path:file.path, text:liveFile?.id === file.id ? liveFile.text : file.draft});
    return resolveEngine({source:source(root), projectSources:[...this.files.values()]
      .filter(file=>file.kind==='tex' && file!==root).map(source),
      explicitChoice, globalDefault});
  }
  persistMetadata() {
    if(!this.metadataKey){this.persistenceError=this.adapter.preferenceError ?? '';return;}
    const shared=this.adapter.checkpoint ? null : this.readPreference();
    if(shared && shared.revision>this.engineRevision){
      this.engineChoice=shared.choice;this.engineRevision=shared.revision;
    }
    const metadata={engineChoice:this.engineChoice,engineRevision:this.engineRevision,main:this.mainFileId?this.file(this.mainFileId).path:null,files:Object.fromEntries([...this.files.values()].map(file=>[file.path,file.id]))};
    try {
      if (!this.adapter.checkpoint) this.storage?.setItem(this.metadataKey, JSON.stringify(metadata));
      this.persistenceError=this.diskRecoveryError || this.preferenceError || this.adapter.preferenceError || '';
    }
    catch(error){this.persistenceError='Project settings could not be persisted: '+error.message;}
    if(this.adapter.checkpoint && !this.diskRecoveryError){
      const state={...metadata,drafts:recoveryDrafts(this.files.values())};
      // Preserve recovered versions until the user has chosen whether to restore.
      if(this.diskRecovery.length)state.drafts=this.diskRecovery;
      this.pendingCheckpoint=this.pendingCheckpoint.then(()=>this.adapter.checkpoint(state)).catch(error=>{this.persistenceError='Disk checkpoint failed: '+error.message;});
    }
  }
  restoreDrafts(drafts) {
    // Validate a complete version before replacing any live draft.
    const seen=new Set();
    for(const draft of drafts){
      const path=projectPath(draft.path);
      if(seen.has(path)||!editable(fileKind(path))||typeof draft.draft!=='string')throw new Error('Invalid recovery draft');
      validateProjectText(draft.saved);
      seen.add(path);
    }
    let restored=0;
    for(const draft of drafts){
      const path=projectPath(draft.path);
      let file=this.files.get(path);
      if(!file){
        const previousId=this.savedIdentities?.[path];
        const id=typeof previousId==='string' && ![...this.files.values()].some(item=>item.id===previousId)?previousId:crypto.randomUUID();
        file={id,path,kind:fileKind(path),missing:true};this.files.set(path,file);
      }
      const bytes=encode(draft.saved,!!draft.hadBom);
      const externalChanged=!file.missing&&(file.externalChanged||!sameBytes(bytes,file.bytes));
      Object.assign(file,{saved:draft.saved,draft:draft.draft,bytes,externalChanged,session:null,revision:(file.revision??0)+1,hadBom:!!draft.hadBom,dirty:draft.draft!==draft.saved});
      file.replacedAt=file.revision;
      if(file.dirty&&typeof draft.writeGroup==='string')file.writeGroup=draft.writeGroup;
      else delete file.writeGroup;
      delete file.saveWith;
      this.scan(file);restored++;
    }
    // A linked file may itself have just been reconstructed from a draft.
    for(const draft of drafts){
      if(!draft.saveWithPath)continue;
      const file=this.files.get(projectPath(draft.path)),owner=this.files.get(draft.saveWithPath);
      if(file?.dirty&&owner?.draft!=null&&file!==owner)file.saveWith=owner.id;
    }
    if(!this.mainFileId)this.mainFileId=[...this.files.values()].find(file=>file.kind==='tex')?.id ?? null;
    if(!this.activeFileId)this.activeFileId=this.mainFileId;
    this.resolveDependencies();return restored;
  }
  scan(file) { if(file.kind==='tex') { try { this.scans.set(file.id,scanDependencies(file.draft)); } catch { this.scans.set(file.id,{document:false,dependencies:[],status:'pending'}); } } else this.scans.delete(file.id); }
  resolveDependencies() { this.dependencies=resolveMetadata(this.files,this.scans); }
  // Serialize mutations of one project while allowing editing during disk I/O.
  // A rejected operation must not prevent subsequent operations from running.
  operation(action) {
    const result=this.pendingOperation.then(action);
    this.pendingOperation=result.catch(()=>{});
    return result;
  }
  move(source, target) { return this.operation(()=>this.moveNow(source,target)); }
  async moveNow(source, target) {
    source=projectPath(source); target=projectPath(target);
    if(source===target || target.startsWith(source+'/'))throw new Error('Cannot move into itself');
    if(this.files.has(target) || this.directories.includes(target))throw new Error('Target already exists');
    const directory=this.directories.includes(source);
    if(!directory && !this.files.has(source))throw new Error('Source does not exist');
    const parent=target.includes('/')?target.slice(0,target.lastIndexOf('/')):'';
    if(parent && !this.directories.includes(parent))throw new Error('Target directory does not exist');
    const affected=[...this.files.values()].filter(file=>file.path===source || directory && file.path.startsWith(source+'/'));
    // The native boundary receives the original membership and saved bytes,
    // never draft text or a fresh disk snapshot that would hide outside edits.
    const expectedTree=directory?[
      ...this.directories.filter(path=>path===source || path.startsWith(source+'/')).map(path=>({path,kind:'directory'})),
      ...affected.map(file=>({path:file.path,kind:'file',bytes:Array.from(file.bytes)})),
    ].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0):undefined;
    for(const file of affected){
      const kind=fileKind(target+file.path.slice(source.length));
      if(editable(kind)!==editable(file.kind))throw new Error('Cannot rename between editable and resource file types; preserve the extension');
      if(file.id===this.mainFileId && kind!=='tex')throw new Error('Main document must remain a TeX file');
    }
    if(directory){
      const known=[...affected.map(file=>file.path),...this.directories.filter(path=>path===source || path.startsWith(source+'/'))].sort();
      const disk=(await this.adapter.list()).map(entry=>entry.path).filter(path=>path===source || path.startsWith(source+'/')).sort();
      if(JSON.stringify(known)!==JSON.stringify(disk))throw new Error('Directory changed on disk; reopen the project before moving');
    }
    for(const file of affected){const disk=await this.adapter.read(file.path);if(disk.length!==file.bytes.length || disk.some((byte,index)=>byte!==file.bytes[index]))throw new Error('File changed on disk: '+file.path);}
    const move=()=>this.adapter.move(source,target,directory?undefined:affected[0].bytes,expectedTree);
    const outcome=!directory && fileKind(target)!=='tex' ? await this.excludingMain(affected,move) : await move();
    const changes=affected.map(file=>({fileId:file.id,from:file.path,to:target+file.path.slice(source.length)}));
    for(const change of changes){const file=this.files.get(change.from);this.files.delete(change.from);file.path=change.to;file.kind=fileKind(change.to);this.files.set(change.to,file);this.scan(file);}
    this.directories=this.directories.map(path=>path===source || path.startsWith(source+'/')?target+path.slice(source.length):path);
    const change={source,target,changes,references:{status:'pending',count:0,files:[]},reconciliationRequired:outcome?.reconciliationRequired===true,warning:outcome?.warning ?? ''};
    this.pathChanges.push(change); this.resolveDependencies();
    this.persistMetadata();
    if(directory){
      // Native success means the rename committed. Publish known path changes
      // first; rescan failures must not pretend it rolled back. Existing editor
      // baselines stay unchanged until an explicit refresh/reload can show them.
      try {
        const result=await this.refreshNow({preserveExisting:true});
        if(result.conflicts.length || result.missing.length || result.added.length || result.removed.length || result.errors.length){
          change.reconciliationRequired=true;
          change.warning=[change.warning,'移动后检测到目录变化，请检查文件树并重新加载冲突文件 / Directory changed during move; review files and reload conflicts',...result.errors.map(item=>`${item.path}: ${item.message}`)].filter(Boolean).join(' · ');
        }
      } catch(error){
        change.reconciliationRequired=true;
        change.warning=[change.warning,'路径已移动，但目录核对失败 / Move committed; reconciliation failed: '+error.message].filter(Boolean).join(' · ');
      }
    }
    try {this.checkpoint();}catch(error){this.persistenceError='Move completed; draft checkpoint failed: '+error.message;}
    return changes;
  }
  rewriteMovedReferences(change) { return rewriteProjectReferences(this,change); }
  activate(id) { this.file(id); this.activeFileId = id; }
  async excludingMain(files, commit) {
    if(files.some(file=>file.id===this.mainFileId))throw new Error('Cannot remove the main document');
    this.mainExclusions=new Set(files.map(file=>file.id));
    try{return await commit();}finally{this.mainExclusions.clear();}
  }
  setMain(id) {
    if(this.mainExclusions.has(id))throw new Error('Cannot make a file pending removal the main document');
    if (this.file(id).kind !== 'tex') throw new TypeError('Main document must be a TeX file');
    this.mainFileId = id;
    this.persistMetadata();
  }
  async save(id, snapshot) {
    const revision=this.file(id).revision??0;
    return this.operation(()=>this.saveNow(id,snapshot,revision));
  }
  saveDrafts(snapshots) {
    // Freeze both source versions and their transaction membership before
    // awaiting I/O. Later typing remains a separate unsaved revision.
    const groups=new Map();
    for(const [id,text] of snapshots){
      const file=this.file(id),key=file.writeGroup??file;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push({file,text,revision:file.revision??0});
    }
    return this.operation(async()=>{
      const saved=new Set(),failures=[];
      for(const group of groups.values()){
        let target;
        try{
          // Detect existing conflicts before writing either half of a
          // cross-file edit. Each adapter still guards the individual write.
          if(group.length>1)for(const {file,text,revision} of group){
            target=file;
            this.validateSave(file,text,revision);
            await this.checkSave(file);
          }
          for(const {file,text,revision} of group){
            target=file;
            await this.saveNow(file.id,text,revision);
            saved.add(file.id);
          }
        }catch(error){failures.push({file:target,error});}
      }
      return {saved,failures};
    });
  }
  async checkSave(file) {
    if(file.missing)throw new Error('File missing on disk; refresh the project before saving: '+file.path);
    if(!sameBytes(await this.adapter.read(file.path),file.bytes))throw new Error('File changed on disk: '+file.path);
    file.externalChanged=false;
  }
  validateSave(file,text,revision) {
    if(!editable(file.kind))throw new TypeError('Not a text file');
    // Typing advances revision too, but only a replacement of the disk
    // baseline invalidates a pending snapshot.
    if((file.replacedAt??0)>revision)throw new Error('File reloaded before saving: '+file.path);
    validateProjectText(text);
  }
  async saveNow(id,snapshot,revision) {
    const file = this.file(id);
    this.validateSave(file,snapshot??file.draft,revision);
    if(!file.missing&&!file.externalChanged&&!file.dirty&&(snapshot===undefined||snapshot===file.saved))return;
    await this.checkSave(file);
    const draft = snapshot ?? file.draft;
    if(snapshot===undefined)this.validateSave(file,draft,revision);
    const bytes = encode(draft, !!file.hadBom);
    await this.adapter.write(file.path, bytes, file.bytes);
    file.bytes = bytes;
    file.saved = draft;
    file.dirty = file.draft !== draft;
    if(!file.dirty){delete file.writeGroup;delete file.saveWith;}
    this.checkpoint();
  }
  get tree() { return directoryTree(this.files.values(), this.directories); }
  create(value, text) { return this.operation(()=>this.createNow(value,text)); }
  async createNow(value, text) {
    validateProjectText(text);
    return this.createFile(value,new TextEncoder().encode(text));
  }
  importAsset(value,bytes){
    return this.operation(()=>{
      if(fileKind(value)!=='image'||!(bytes instanceof Uint8Array))throw new TypeError('Invalid project image');
      return this.createFile(value,bytes);
    });
  }
  async createFile(value,bytes){
    const path = projectPath(value);
    if (this.files.has(path) || this.directories.includes(path)) throw new Error('Path already exists');
    const kind=fileKind(path);
    const text=editable(kind)?decode(bytes):null;
    await this.adapter.create(path, bytes);
    const file = {id:crypto.randomUUID(), path, kind, bytes, saved:text, draft:text, dirty:false, hadBom:editable(kind)&&hasBom(bytes)};
    this.files.set(path, file); this.scan(file); this.resolveDependencies();this.persistMetadata(); return file;
  }
  async reload(id) {
    const revision=this.file(id).revision??0;
    return this.operation(()=>this.reloadNow(id,revision));
  }
  async reloadNow(id,revision) {
    const file = this.file(id);
    const bytes = await this.adapter.read(file.path);
    const text = editable(file.kind)?decode(bytes):null;
    if((file.revision ?? 0)!==revision)throw new Error('Draft changed while reloading; kept your edits');
    delete file.writeGroup;
    delete file.saveWith;
    Object.assign(file,{bytes, revision:revision+1, replacedAt:revision+1, saved:text, draft:text, dirty:false, session:null, missing:false, externalChanged:false, hadBom:hasBom(bytes)});
    this.scan(file); this.resolveDependencies();
    this.checkpoint();
  }
  mkdir(value) { return this.operation(()=>this.mkdirNow(value)); }
  async mkdirNow(value) {
    const path = projectPath(value);
    if (this.files.has(path) || this.directories.includes(path)) throw new Error('Path already exists');
    await this.adapter.mkdir(path); this.directories.push(path);
  }
  async remove(id) {
    const revision=this.file(id).revision??0;
    return this.operation(()=>{
      if((this.file(id).revision??0)!==revision)throw new Error('Draft changed while deleting; kept the file');
      return this.removeNow(id);
    });
  }
  async removeNow(id) {
    const file = this.file(id), revision=file.revision ?? 0;
    if (id === this.mainFileId) throw new Error('Cannot delete main document');
    const disk = await this.adapter.read(file.path);
    if (disk.length !== file.bytes.length || disk.some((byte,index) => byte !== file.bytes[index])) throw new Error('File changed on disk');
    if((file.revision ?? 0)!==revision)throw new Error('Draft changed while deleting; kept the file');
    await this.excludingMain([file],()=>this.adapter.remove(file.path,file.bytes));
    if((file.revision ?? 0)!==revision){
      file.missing=true;this.checkpoint();
      return {retained:true};
    }
    this.files.delete(file.path);
    this.scans.delete(file.id); this.resolveDependencies();
    if (this.activeFileId === id) this.activeFileId = this.mainFileId;
    this.checkpoint();
    return {retained:false};
  }
  async removeDirectory(value) {
    const path=projectPath(value), snapshot=directorySnapshot(this,path);
    return this.operation(()=>removeProjectDirectory(this,path,snapshot));
  }
  refresh() { return this.operation(()=>this.refreshNow()); }
  async refreshNow({preserveExisting=false}={}) {
    // Paths establish identity. An external rename cannot safely be inferred
    // from matching contents: preserve missing drafts and report the new path.
    const entries=await this.adapter.list(), seen=new Set(), directories=[], pending=[];
    const result={changed:[],added:[],removed:[],missing:[],errors:[],conflicts:[]};
    for(const entry of entries){
      let path;
      try {path=projectPath(entry.path);}catch(error){result.errors.push({path:entry.path,message:error.message});continue;}
      if(entry.kind==='directory'){directories.push(path);continue;}
      seen.add(path);
      const file=this.files.get(path), revision=file?.revision ?? 0;
      try {
        const bytes=await this.adapter.read(path), kind=fileKind(path);
        const text=editable(kind)?decode(bytes):null;
        pending.push({path,file,revision,bytes,kind,text});
      } catch(error){result.errors.push({path,message:error.message});}
    }
    // Publish once, with no further I/O awaits. Until refresh resolves the UI
    // still displays the old source; advancing a baseline during another read
    // would let new typing overwrite external edits without a conflict.
    for(const {path,file,revision,bytes,kind,text} of pending){
      if(!file){
        const added={id:crypto.randomUUID(),path,kind,bytes,saved:text,draft:text,dirty:false,hadBom:editable(kind)&&hasBom(bytes)};
        this.files.set(path,added);this.scan(added);result.added.push(added.id);
      } else {
        file.missing=false;
        file.externalChanged=!sameBytes(bytes,file.bytes);
        if(!preserveExisting && !file.dirty && (file.revision ?? 0)===revision && file.externalChanged){
          Object.assign(file,{bytes,revision:revision+1,replacedAt:revision+1,saved:text,draft:text,session:null,externalChanged:false,hadBom:hasBom(bytes)});
          this.scan(file);result.changed.push(file.id);
        }
        if(file.externalChanged)result.conflicts.push(file.id);
      }
    }
    for(const [path,file] of this.files){
      if(seen.has(path))continue;
      if(file.dirty || file.id===this.activeFileId || file.id===this.mainFileId || file.session){file.missing=true;result.missing.push(file.id);}
      else {this.files.delete(path);this.scans.delete(file.id);result.removed.push(file.id);}
    }
    this.directories=directories;
    this.mainCandidates=[...this.files.values()].filter(file=>this.scans.get(file.id)?.document);
    const ids=new Set([...this.files.values()].map(file=>file.id));
    if(!ids.has(this.mainFileId))this.mainFileId=(this.mainCandidates[0] ?? [...this.files.values()].find(file=>file.kind==='tex'))?.id ?? null;
    if(!ids.has(this.activeFileId))this.activeFileId=this.mainFileId;
    this.resolveDependencies();this.checkpoint();
    return result;
  }
}

/** Browser File System Access adapter. Unsupported browsers must report capability absence. */
export class DirectoryHandleAdapter {
  constructor(handle) { this.handle = handle; }
  static async open(handle) {
    const adapter=new DirectoryHandleAdapter(handle);
    try {
      adapter.root=await handleStorageId(handle);
      if(!adapter.root || !globalThis.localStorage)throw new Error('Browser storage unavailable');
      adapter.session=crypto.randomUUID();
      const prefix=new RecoveryStore(localStorage,adapter.root).key;
      adapter.loadState=async()=>{
        const legacy=localStorage.getItem(prefix);
        const versions=Object.keys(localStorage).filter(k=>k.startsWith(prefix+':') && k!==prefix+':'+adapter.session)
          .map(key=>({key,id:key.slice(prefix.length+1),expected:localStorage.getItem(key)}));
        if(legacy)versions.push({key:prefix,id:'legacy',expected:legacy});
        return {files:{},drafts:[],recoveryVersions:versions.map(v=>({...v,drafts:JSON.parse(v.expected)}))};
      };
      adapter.acknowledge=async v=>{if(localStorage.getItem(v.key)===v.expected)localStorage.removeItem(v.key);};
    }catch{adapter.preferenceError='Project preferences unavailable / 工程偏好无法保存';}
    return adapter;
  }
  async list() {
    const entries = [];
    async function visit(handle, prefix) {
      for await (const [name, child] of handle.entries()) {
        if(reservedProjectEntry(name))continue;
        const path = projectPath(prefix + name);
        entries.push({path, kind:child.kind});
        if (child.kind === 'directory') await visit(child, path + '/');
      }
    }
    await visit(this.handle, '');
    return entries;
  }
  async resolve(path) {
    const segments = projectPath(path).split('/');
    let directory = this.handle;
    for (const segment of segments.slice(0, -1)) directory = await directory.getDirectoryHandle(segment);
    return directory.getFileHandle(segments.at(-1));
  }
  async parent(path) {
    const segments = projectPath(path).split('/');
    let directory = this.handle;
    for (const segment of segments.slice(0,-1)) directory = await directory.getDirectoryHandle(segment);
    return {directory, name:segments.at(-1)};
  }
  async unused(directory, name) {
    // Windows directory handles can open an existing file through a case alias.
    // Conservatively reject aliases on every browser, before create:true.
    const key=portablePathKey(name);
    for await (const [entry] of directory.entries()) if (portablePathKey(entry) === key) throw new Error('Path already exists on disk');
  }
  async create(path, bytes) {
    const {directory,name} = await this.parent(path);
    await this.unused(directory,name);
    const handle = await directory.getFileHandle(name,{create:true});
    await writeBrowserFile(handle,bytes,{expected:new Uint8Array()});
  }
  async mkdir(path) {
    const {directory,name} = await this.parent(path);
    await this.unused(directory,name); await directory.getDirectoryHandle(name,{create:true});
  }
  async remove(path,expected,expectedTree) {
    const {directory,name}=await this.parent(path);
    // Recheck inside the browser adapter after resolving the parent. Never
    // silently recurse through entries hidden by the normal project listing.
    if(Array.isArray(expectedTree)){
      const remaining=new Map(expectedTree.map(entry=>[entry.path,entry]));
      const check=async (folder,current)=>{
        const entry=remaining.get(current);
        if(entry?.kind!=='directory')throw new Error('Directory changed on disk');
        remaining.delete(current);
        for await(const [key,child] of folder.entries()){
          const nested=current+'/'+key;
          if(child.kind==='directory')await check(child,nested);
          else{
            const saved=remaining.get(nested);
            if(saved?.kind!=='file'||!sameBytes(await this.read(nested),saved.bytes))throw new Error('File changed on disk');
            remaining.delete(nested);
          }
        }
      };
      await check(await directory.getDirectoryHandle(name),path);
      if(remaining.size)throw new Error('Directory changed on disk');
    }else if(expected&&!sameBytes(await this.read(path),expected))throw new Error('File changed on disk');
    await directory.removeEntry(name,{recursive:Array.isArray(expectedTree)});
  }
  async read(path) { return new Uint8Array(await (await (await this.resolve(path)).getFile()).arrayBuffer()); }
  async write(path, bytes, expected) {
    await writeBrowserFile(await this.resolve(path),bytes,{expected});
  }
}
