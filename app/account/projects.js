const get = id => document.getElementById(id);
const search = document.querySelector('.search input');
const body = document.querySelector('#library tbody');
const menu = get('profile-menu');
const more = get('more');
const dialog = get('tag-dialog');
const selected = new Set();
let rows = [], visible = [], filter, tag, key, request;
let metadata = new Map();

function toggleMenu(open) {
  menu.hidden = !open;
  more.setAttribute('aria-expanded', String(open));
}
more.onclick = () => toggleMenu(menu.hidden);
document.addEventListener('click', event => {
  if (!more.contains(event.target)) toggleMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !menu.hidden) {
    toggleMenu(false);
    more.focus();
  }
});
document.addEventListener('focusin', event => {
  if (!event.target.closest('.profile')) toggleMenu(false);
});

function showSettings(open) {
  get('library').hidden = open;
  get('me').hidden = !open;
  document.title = (open ? 'Settings' : 'Projects') + ' · Lineæ';
  document.querySelector(open ? '#me h1' : '#heading').focus();
}
get('settings').onclick = event => {
  event.preventDefault();
  if (location.pathname !== '/me') history.pushState(null, '', '/me');
  showSettings(true);
};
get('back').onclick = event => {
  event.preventDefault();
  history.back();
};
window.addEventListener('popstate', () => {
  if (get('projects').hidden) history.replaceState(null, '', '/login');
  else showSettings(location.pathname === '/me');
});

function save() {
  try {
    localStorage.setItem(key, JSON.stringify([...metadata]));
  } catch {
    get('notice').textContent = 'Changes will only last until you leave this page.';
  }
  render();
}
function filterBy(name, value = '') {
  filter = name;
  tag = value;
  search.value = '';
  selected.clear();
  render();
}
const filters = document.querySelectorAll('[data-filter]');
for (const button of filters) button.onclick = () => filterBy(button.dataset.filter);
search.oninput = () => { selected.clear(); render(); };

function updateSelection() {
  get('bulk').hidden = !selected.size;
  get('count').textContent = selected.size + ' selected';
  get('move').textContent = filter === 'trash' ? 'Restore' : 'Move to trash';
  get('assign').hidden = filter === 'trash';
  const all = get('select-all');
  all.disabled = !visible.length;
  all.checked = visible.length > 0 && selected.size === visible.length;
  all.indeterminate = selected.size > 0 && !all.checked;
}
get('select-all').onchange = event => {
  selected.clear();
  if (event.target.checked) for (const row of visible) selected.add(row.id);
  render();
};
get('move').onclick = () => {
  for (const id of selected) metadata.get(id).trash = filter !== 'trash';
  selected.clear();
  save();
};
get('assign').onclick = () => {
  dialog.returnValue = '';
  dialog.querySelector('input').value = '';
  dialog.showModal();
};
dialog.onclose = () => {
  const value = dialog.querySelector('input').value.trim();
  if (dialog.returnValue !== 'save' || !value) return;
  for (const id of selected) {
    const tags = metadata.get(id).tags;
    if (!tags.includes(value)) tags.push(value);
  }
  selected.clear();
  save();
};

function projectRow(project) {
  const {id, main, role} = project;
  const info = metadata.get(id);
  const tr = body.insertRow();
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.setAttribute('aria-label', 'Select ' + main);
  box.checked = selected.has(id);
  box.onchange = () => {
    if (box.checked) selected.add(id);
    else selected.delete(id);
    updateSelection();
  };
  tr.insertCell().append(box);
  const name = tr.insertCell();
  name.textContent = main;
  for (const value of info.tags) {
    const chip = document.createElement('button');
    chip.className = 'chip';
    chip.title = 'Remove tag ' + value;
    chip.textContent = value + ' ×';
    chip.onclick = () => {
      info.tags = info.tags.filter(t => t !== value);
      save();
    };
    name.append(chip);
  }
  tr.insertCell().textContent = role === 'owner' ? 'You' : id === 'demo' ? 'Lineæ' : project.ownerName || '—';
  const access = tr.insertCell();
  access.className = 'role';
  access.textContent = {owner:'Owner',viewer:'Viewer',editor:'Editor'}[role];
  const star = document.createElement('button');
  star.className = 'star';
  star.setAttribute('aria-label', 'Star ' + main);
  star.setAttribute('aria-pressed', String(!!info.starred));
  star.innerHTML = '<svg aria-hidden="true"><use href="#star"/></svg>';
  star.onclick = () => {
    info.starred = !info.starred;
    save();
    body.rows[visible.indexOf(project)]?.querySelector('.star').focus({preventScroll:true});
  };
  tr.insertCell().append(star);
}

function render() {
  for (const button of filters) {
    if (button.dataset.filter === filter) {
      button.setAttribute('aria-current', 'page');
      get('heading').textContent = tag || button.textContent;
    } else button.removeAttribute('aria-current');
  }
  const tags = new Set();
  for (const row of rows) {
    const info = metadata.get(row.id);
    if (!info.trash) for (const value of info.tags) tags.add(value);
  }
  get('tag-list').replaceChildren();
  for (const value of tags) {
    const button = document.createElement('button');
    button.textContent = value;
    if (tag === value) button.setAttribute('aria-current', 'page');
    button.onclick = () => filterBy('tags', value);
    get('tag-list').append(button);
  }
  const query = search.value.trim().toLowerCase();
  visible = rows.filter(row => {
    const info = metadata.get(row.id);
    if (!!info.trash !== (filter === 'trash') || !row.main.toLowerCase().includes(query)) return false;
    if (filter === 'own') return row.role === 'owner';
    if (filter === 'shared') return row.role !== 'owner' || row.members?.length > 0;
    if (filter === 'starred') return info.starred;
    if (filter === 'tags') return tag ? info.tags.includes(tag) : info.tags.length;
    return true;
  });
  body.replaceChildren();
  for (const row of visible) projectRow(row);
  const ids = new Set(visible.map(row => row.id));
  for (const id of selected) if (!ids.has(id)) selected.delete(id);
  updateSelection();
  if (!get('retry').hidden) return;
  get('status').textContent = visible.length ? '' : query ? 'No matching projects.' :
    filter === 'tags' ? 'Select a project in All projects to add a tag.' :
    filter === 'trash' ? 'Trash is empty.' : 'No projects here yet.';
}

export function openProjects(session, expired) {
  get('account-name').textContent = session.user.username;
  get('avatar').textContent = Array.from(session.user.username)[0].toUpperCase();
  key = 'lineae-projects:' + session.user.id;
  try { metadata = new Map(JSON.parse(localStorage.getItem(key) || '[]')); }
  catch { metadata = new Map(); }
  get('retry').hidden = true;
  filterBy('all');
  showSettings(false);
  async function load() {
    request = new AbortController();
    const {signal} = request;
    get('status').textContent = 'Loading projects…';
    get('retry').hidden = true;
    try {
      const response = await fetch('/projects', {
        method:'POST', credentials:'omit', redirect:'error',
        headers:{'Content-Type':'application/json', Authorization:'Bearer ' + session.token},
        body:JSON.stringify({op:'list'}), signal:AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      });
      if (signal.aborted) return;
      if (response.status === 401) return expired();
      if (!response.ok) throw Error();
      const data = await response.json();
      if (signal.aborted) return;
      rows = data.projects;
      for (const {id} of rows) {
        if (!Array.isArray(metadata.get(id)?.tags)) metadata.set(id, {tags:[]});
      }
      render();
    } catch {
      if (signal.aborted) return;
      get('status').textContent = 'Unable to load projects.';
      get('retry').hidden = false;
    }
  }
  get('retry').onclick = load;
  load();
}

export function clearProjects() {
  request?.abort();
  get('retry').onclick = null;
  if (dialog.open) dialog.close('cancel');
  dialog.querySelector('input').value = '';
  toggleMenu(false);
  rows = [];
  metadata.clear();
  filterBy('all');
  for (const id of ['notice','account-name','avatar']) get(id).textContent = '';
}
