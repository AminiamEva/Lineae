import {openProjects, clearProjects} from './projects.js';
const form = document.querySelector('form');
const login = document.querySelector('#login');
const projects = document.querySelector('#projects');
const submit = form.querySelector('button');
const logout = document.querySelector('#logout');
const username = document.querySelector('#username');
const message = document.querySelector('[role=alert]');

// The hosted editor uses explicit, window-only bearer sessions. Keep this
// document alive through navigation without putting credentials in history.
let token, expiry;

async function account(action, body = {}) {
  const headers = {'Content-Type': 'application/json'};
  if (token) headers.Authorization = 'Bearer ' + token;
  return fetch('/api/v1/account/' + action, {
    method: 'POST', headers, body: JSON.stringify(body),
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000),
  });
}

function showLogin(reason = '') {
  clearTimeout(expiry);
  token = null;
  username.textContent = '';
  history.replaceState(null, '', '/login');
  document.title = 'Login · Lineæ';
  clearProjects();
  document.body.classList.add('ruled');
  projects.hidden = true;
  login.hidden = false;
  message.textContent = reason;
  form.elements.username.focus();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = true;
  submit.textContent = 'Logging in…';
  message.textContent = '';
  try {
    const response = await account('login', {
      username: form.elements.username.value,
      password: form.elements.password.value,
    });
    if (response.status === 401) {
      message.textContent = 'Incorrect username or password.';
      form.elements.password.focus();
      return;
    }
    if (response.status === 429) {
      message.textContent = 'Too many attempts. Please try again in a minute.';
      return;
    }
    if (!response.ok) throw Error();
    const data = await response.json();
    if (!data.user?.username || !data.token || !(data.expiresIn > 0)) throw Error();
    token = data.token;
    expiry = setTimeout(() => showLogin('Session expired. Please log in again.'), data.expiresIn * 1000);
    history.replaceState(null, '', '/projects');
    document.title = 'Projects · Lineæ';
    username.textContent = data.user.username;
    document.body.classList.remove('ruled');
    login.hidden = true;
    projects.hidden = false;
    openProjects(data, () => showLogin('Session expired. Please log in again.'));
  } catch {
    message.textContent = 'Unable to log in. Please try again.';
  } finally {
    form.elements.password.value = '';
    submit.disabled = false;
    submit.textContent = 'Login';
  }
});

logout.addEventListener('click', async () => {
  logout.disabled = true;
  try {
    const response = await account('logout');
    if (!response.ok && response.status !== 401) throw Error();
    showLogin();
  } catch {
    document.querySelector('#notice').textContent = 'Unable to log out. Please try again.';
  } finally {
    logout.disabled = false;
  }
});

submit.disabled = !window.isSecureContext;
if (submit.disabled) message.textContent = 'Please open this page over HTTPS.';
