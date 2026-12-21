import {icon} from '../editor/icons.js';
import {t} from './i18n.mjs';

// A self-hosted web editor uses its own HTTPS origin. Desktop and local
// development use a loopback forward, never a server from a document or URL.
function accountOrigin(){
  if(window.lineaeDesktop || ['localhost','127.0.0.1'].includes(location.hostname))
    return 'http://127.0.0.1:18743';
  return location.protocol==='https:' ? location.origin : null;
}

export function createAccount(signal){
  const button=document.createElement('button');
  button.type='button';
  button.className='account-avatar';
  button.setAttribute('aria-haspopup','dialog');
  const dialog=document.createElement('dialog');
  dialog.id='account-dialog';
  dialog.dataset.uiControl='dialog';
  dialog.setAttribute('aria-labelledby','account-title');
  dialog.innerHTML=`<form method="dialog">
    <span class="account-portrait" aria-hidden="true" hidden></span>
    <h2 id="account-title"></h2>
    <div>
      <label><span></span><input data-ui-control="field" autocomplete="username" required maxlength="150" autocapitalize="none" spellcheck="false"></label>
      <label><span></span><input data-ui-control="field" type="password" autocomplete="current-password" required maxlength="1024"></label>
    </div>
    <p></p><p role="alert"></p>
    <footer data-ui-part="actions"><button data-ui-control="button" type="button"></button><button data-ui-control="button" data-ui-primary type="submit"></button></footer>
  </form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form');
  const [portrait,title,fields,detail,error,actions]=form.children;
  const [cancel,submit]=actions.children;
  const [username,password]=fields.querySelectorAll('input');
  const origin=accountOrigin();
  // A bearer token belongs to this window only. Never persist it in
  // preferences, project files, browser storage or the desktop bridge.
  let session,expiry,pending;

  function relocalize(){
    const user=session?.user;
    const initial=user ? Array.from(user.username)[0].toUpperCase() : '';
    portrait.hidden=!user;
    portrait.textContent=initial;
    button.toggleAttribute('data-signed-in',Boolean(user));
    button.title=button.ariaLabel=user ? t('账户','Account')+' · '+user.username : t('登录','Sign in');
    button.replaceChildren(user ? initial : icon('account'));
    title.textContent=user?.username??t('登录 Lineae','Sign in to Lineae');
    fields.hidden=Boolean(user);
    username.disabled=password.disabled=Boolean(user);
    username.previousElementSibling.textContent=t('用户名','Username');
    password.previousElementSibling.textContent=t('密码','Password');
    detail.textContent=user ? (user.admin?t('管理员','Administrator'):t('用户','Member')) : '';
    cancel.textContent=t('关闭','Close');
    submit.textContent=user ? t('退出登录','Sign out') : t('登录','Sign in');
  }

  function clear(){
    clearTimeout(expiry);
    session=null;
    form.reset();
    relocalize();
  }
  function expire(){
    pending?.abort();
    clear();
    if(dialog.open)error.textContent=t('登录已过期，请重新登录。','Session expired. Sign in again.');
  }
  async function request(action){
    const controller=new AbortController();
    pending=controller;
    const timer=setTimeout(()=>controller.abort(),12000);
    submit.disabled=true;
    error.textContent='';
    try{
      if(!origin)throw Error();
      const headers={'Content-Type':'application/json'};
      if(session)headers.Authorization='Bearer '+session.token;
      const body=action==='login'?JSON.stringify({username:username.value,password:password.value}):'{}';
      password.value='';
      const response=await fetch(origin+'/api/v1/account/'+action,{
        method:'POST',headers,body,signal:controller.signal,credentials:'omit',
        cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
      });
      const data=await response.json();
      if(pending!==controller || !dialog.open)return;
      if(response.status===401){
        if(action==='login')error.textContent=t('用户名或密码错误。','Incorrect username or password.');
        else if(session)expire();
        return;
      }
      if(response.status===429){
        error.textContent=t('尝试次数过多，请稍后再试。','Too many attempts. Try again later.');
        return;
      }
      if(!response.ok)throw Error();
      if(action==='logout')clear();
      else if(action==='login'){
        if(!data.user?.username || !data.token || !(data.expiresIn>0))throw Error();
        session=data;
        expiry=setTimeout(expire,data.expiresIn*1000);
        relocalize();
      }else{
        if(!session || data.user?.id!==session.user.id)throw Error();
        session.user=data.user;
        relocalize();
        return;
      }
      dialog.close();
    }catch{
      if(pending!==controller || !dialog.open)return;
      error.textContent=t('无法连接账户服务。','Account service unavailable.');
      if(action==='me'&&!session){
        fields.hidden=true;
        form.reset();
      }
    }finally{
      clearTimeout(timer);
      if(pending===controller){
        pending=null;
        submit.disabled=false;
        submit.hidden=fields.hidden&&!session;
      }
    }
  }
  button.onclick=()=>{
    relocalize();
    submit.hidden=false;
    dialog.showModal();
    request('me');
  };
  form.onsubmit=event=>{
    event.preventDefault();
    if(!pending)request(session?'logout':'login');
  };
  cancel.onclick=()=>dialog.close();
  dialog.onclose=()=>{
    pending?.abort();
    pending=null;
    form.reset();
  };
  signal.addEventListener('abort',()=>{
    pending?.abort();
    clearTimeout(expiry);
    dialog.remove();
  },{once:true});
  relocalize();
  return {button,relocalize};
}
