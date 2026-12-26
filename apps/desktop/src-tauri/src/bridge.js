// Injected by the Tauri shell before the editor loads. It maps the small file
// system surface the web app already uses onto native dialogs and commands.
(function () {
  'use strict';

  function invoke(command, args) {
    const core = window.__TAURI__ && window.__TAURI__.core;
    if (core && typeof core.invoke === 'function') return core.invoke(command, args);
    const internals = window.__TAURI_INTERNALS__;
    if (internals && typeof internals.invoke === 'function') {
      return internals.invoke(command, args);
    }
    return Promise.reject(new Error('Tauri IPC is unavailable'));
  }

  function abortError() {
    return new DOMException('The user aborted a request.', 'AbortError');
  }

  function reportError(error) {
    console.error(error);
    const status = document.querySelector('#status');
    if (status) {
      status.hidden = false;
      status.textContent = String((error && error.message) || error);
    }
  }

  function writable(path, expected, expectMissing) {
    let buffer = '';
    return {
      async write(value) {
        buffer += typeof value === 'string' ? value : await new Response(value).text();
      },
      async close() {
        await invoke('write_tex', { path, contents: buffer, expected, expectMissing });
      },
      async abort() {},
    };
  }

  function fileName(path) {
    return path.split(/[\\/]/).pop() || 'lineae.tex';
  }

  function handle(path, opened) {
    async function readVersion() {
      return (await invoke('read_tex', { path }))?.contents ?? null;
    }
    return {
      name: fileName(path), nativePath:path,
      readVersion,
      async siblingImages(names,english){
        const entries=await invoke('attach_sibling_images',{path,names,english});
        return entries.map(([name,data])=>[name,new File([new Uint8Array(data)],name,
          {type:'image/'+name.split('.').pop().toLowerCase().replace(/^jpg$/,'jpeg')})]);
      },
      async getFile() {
        if (opened) {
          const file=openedFile(opened);
          opened=null;
          return file;
        }
        const contents=await readVersion();
        if (contents===null) throw new DOMException('The file is no longer present','NotFoundError');
        return openedFile({contents,name:fileName(path)});
      },
      async requestPermission() {
        return 'granted';
      },
      async createWritable({expectedContents,expectMissing} = {}) {
        return writable(path, expectedContents, expectMissing);
      },
    };
  }

  function openedFile(opened) {
    return new File([opened.contents],opened.name,{type:'text/plain'});
  }

  const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || navigator.userAgent);
  let measurement = 0;
  async function syncTitlebarHeight() {
    const request = ++measurement;
    const height = await invoke('macos_titlebar_height');
    if (request === measurement && Number.isFinite(height) && height > 0) {
      document.documentElement.style.setProperty('--desktop-titlebar-height', height + 'px');
    }
  }
  window.lineaeDesktop = {
    isMac,
    openAccountLogin: window.__LINEAE_ACCOUNT_TEST__ === true
      ? state => invoke('open_account_login', {state}) : undefined,
    openGuide: (english, section) => invoke('open_guide', {english, section}),
    readClipboard: isMac ? () => invoke('read_clipboard') : undefined,
    setTheme: preference => window.__TAURI__.window.getCurrentWindow().setTheme(preference === 'system' ? null : preference),
    get windowControls() { return window.__TAURI__.window.getCurrentWindow(); },
    async prepareTitlebar() {
      if (!isMac) return;
      const measureCaption = () => syncTitlebarHeight().catch(reportError);
      await measureCaption();
      window.addEventListener('resize', measureCaption);
    },
    setTitle: (filename, dirty, ownerPath = null) => invoke('set_document_title', { filename, dirty, ownerPath }),
    onMenuAction: callback => window.__TAURI__.event.listen('lineae-menu-action', event => callback(event.payload)),
    async onCloseRequested(callback) {
      const unlisten=await window.__TAURI__.event.listen('lineae-close-requested',()=>callback());
      await invoke('enable_close_confirmation');
      return unlisten;
    },
    windowAction: action => invoke('window_action', { action }),
    closeWindow: () => invoke('close_main_window'),
    quitApp: () => invoke('quit_app'),
    onFinderOpen: callback => window.__TAURI__.event.listen('lineae-finder-open', callback),
    async openRecentDocument(path, english) {
      const opened = await invoke('open_recent_tex', {path, english});
      if (!opened) throw abortError();
      return {file: openedFile(opened), handle: handle(opened.path)};
    },
    async takeFinderDocument() {
      const selected = await invoke('take_finder_document');
      if (!selected) return null;
      return {
        file: openedFile(selected),
        handle: handle(selected.path),
      };
    },
  };

  window.showOpenFilePicker = async function () {
    const opened = await invoke('open_tex');
    if (!opened) throw abortError();
    return [handle(opened.path,opened)];
  };

  window.showSaveFilePicker = async function (options) {
    const suggestedName = (options && options.suggestedName) || 'lineae.tex';
    const path = await invoke('pick_save_tex', { suggestedName });
    if (!path) throw abortError();
    return handle(path);
  };

  function directoryRemovalPayload(entries) {
    if (!entries) return undefined;
    return Array.from(new TextEncoder().encode(JSON.stringify(entries)));
  }

  // The directory backend uses Windows file handles and ACL semantics.
  if (window.__LINEAE_DESKTOP_NATIVE_PROJECTS__ !== false) window.lineaeProject = {async open() {
    const projectInvoke = (command,args) => invoke(command,args).catch(error => {throw error instanceof Error ? error : new Error(String(error));});
    const root = await projectInvoke('open_project');
    if (!root) throw abortError();
    const session=crypto.randomUUID();
    const operation = (operation, path, target, bytes, expected) => projectInvoke('project_operation', {root, operation, path, target, bytes, expected});
    return {root, session, name:fileName(root),
      claimOwner:()=>projectInvoke('project_owner',{root,session,open:true}),
      releaseOwner:()=>projectInvoke('project_owner',{root,session,open:false}),
      loadState:async()=>{const bytes=(await operation('load_state')).bytes;return bytes.length?JSON.parse(new TextDecoder().decode(new Uint8Array(bytes))):null;},
      checkpoint:state=>operation('checkpoint',null,session,Array.from(new TextEncoder().encode(JSON.stringify(state)))),
      acknowledge:version=>operation('ack_checkpoint',null,version.id,null,version.expected),
      skipRecovery:version=>operation('skip_checkpoint',null,version.id,null,version.expected),
      list:async () => (await operation('list')).entries,
      read:async path => new Uint8Array((await operation('read',path)).bytes),
      openExternal:path=>projectInvoke('open_project_file',{root,path}),
      write:(path,bytes,expected) => operation('write',path,null,Array.from(bytes),expected && Array.from(expected)),
      create:(path,bytes) => operation('create',path,null,Array.from(bytes)),
      mkdir:path => operation('mkdir',path),
      remove:(path,expected,expectedTree) => operation('remove',path,null,
        directoryRemovalPayload(expectedTree),expected && Array.from(expected)),
      move:(path,target,expected,expectedTree) => operation('move',path,target,
        expectedTree && Array.from(new TextEncoder().encode(JSON.stringify(expectedTree))),expected && Array.from(expected)),
    };
  }};

  async function saveBlob(url, suggestedName) {
    const response = await fetch(url);
    const bytes = Array.from(new Uint8Array(await response.arrayBuffer()));
    await invoke('save_bytes', { suggestedName, bytes });
  }

  // The web app exports ZIP and YAML through detached download anchors, whose
  // click events never reach the document. Override the method instead.
  const nativeClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    const href = this.href || '';
    if (this.hasAttribute('download') && href.startsWith('blob:')) {
      saveBlob(href, this.getAttribute('download') || 'lineae.bin').catch(reportError);
      return;
    }
    return nativeClick.call(this);
  };
})();
