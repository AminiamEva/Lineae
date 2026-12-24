import {icon} from '../editor/icons.js';
import {t} from './i18n.mjs';

export function createAccount(signal,room){
  // Never enable sign-in from a URL parameter, a saved preference or a document.
  if(location.hostname==='lineae.aminiam.com')return null;
  const desktop=window.lineaeDesktop;
  const hosted=!desktop && window.isSecureContext &&
    document.head.querySelector('meta[name="lineae-room"]')?.content==='account';
  if(!desktop?.openAccountLogin&&!hosted)return null;
  const origin=hosted ? location.origin : 'http://127.0.0.1:18743';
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
      <button type="button" data-ui-control="button" hidden></button>
    </div>
    <label hidden><span></span><input data-ui-control="field" required disabled autocomplete="one-time-code" maxlength="16" pattern="[0-9a-fA-F]{16}" spellcheck="false"></label>
    <p></p><p role="alert"></p>
    <footer data-ui-part="actions"><button data-ui-control="button" type="button"></button><button data-ui-control="button" data-ui-primary type="submit"></button></footer>
  </form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form');
  const [portrait,title,fields,transfer,detail,error,actions]=form.children;
  const [cancel,submit]=actions.children;
  const join=document.createElement('button');
  const invite=document.createElement('button');
  if(hosted){
    invite.type='button';
    invite.className='account-avatar invite-member';
    invite.append(icon('invite'));
    invite.setAttribute('aria-haspopup','dialog');
    invite.onclick=()=>session?room.open(session.token):button.click();
    join.type='button';
    join.dataset.uiControl='button';
    actions.prepend(join);
    join.onclick=()=>{
      if(!session || pending)return;
      dialog.close();
      room.open(session.token);
    };
  }
  const [username,password]=fields.querySelectorAll('input');
  const github=fields.querySelector('button'),receipt=transfer.querySelector('input');
  // A bearer token belongs to this window only. Never persist it in
  // preferences, project files, browser storage or the desktop bridge.
  let session,expiry,pending,flow,popup,deadline,channel;

  function relocalize(){
    const user=session?.user;
    const initial=user ? Array.from(user.username)[0].toUpperCase() : '';
    portrait.hidden=!user;
    portrait.textContent=initial;
    button.toggleAttribute('data-signed-in',Boolean(user));
    button.title=button.ariaLabel=user ? t('账户','Account')+' · '+user.username : t('登录','Sign in');
    button.replaceChildren(user ? initial : icon('account'));
    title.textContent=user?.username??t('登录 Lineae','Sign in to Lineae');
    fields.hidden=Boolean(user||flow);
    username.disabled=password.disabled=fields.hidden;
    transfer.hidden=receipt.disabled=!flow;
    transfer.firstElementChild.textContent=t('浏览器中显示的 Lineae 验证码','Lineae code shown in your browser');
    github.textContent=t('使用 GitHub 登录','Sign in with GitHub');
    username.previousElementSibling.textContent=t('用户名','Username');
    password.previousElementSibling.textContent=t('密码','Password');
    detail.textContent=user ? (user.admin?t('管理员','Administrator'):t('用户','Member')) : '';
    if(hosted){
      join.hidden=!user;
      invite.ariaLabel=invite.title=join.textContent=t('邀请协作','Invite collaborators');
    }
    cancel.textContent=t('关闭','Close');
    submit.textContent=user ? t('退出登录','Sign out') : flow ? t('继续','Continue') : t('登录','Sign in');
  }

  function resetFlow(){
    clearTimeout(deadline);
    channel?.close();
    channel=null;
    flow=null;
    popup?.close();
    popup=null;
    receipt.value='';
  }
  function clear(){
    clearTimeout(expiry);
    if(hosted && session)room.close();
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
    submit.disabled=github.disabled=true;
    error.textContent='';
    try{
      if(hosted&&action==='logout'){
        try{await room.flush();}
        catch(e){error.textContent=e.message;return;}
      }
      const headers={'Content-Type':'application/json'};
      if(desktop)headers['X-Lineae-Test']='desktop';
      if(session)headers.Authorization='Bearer '+session.token;
      const body=JSON.stringify(action==='login'?{username:username.value,password:password.value}
        : action==='github/finish'?{...flow,receipt:receipt.value.toLowerCase()}:{});
      password.value='';
      const response=await fetch(origin+'/api/v1/account/'+action,{
        method:'POST',headers,body,signal:controller.signal,credentials:'omit',
        cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
      });
      const data=await response.json();
      if(pending!==controller || !dialog.open)return;
      if(action==='me')github.hidden=hosted || data.github!==true;
      if(action==='github/finish'){
        resetFlow();
        relocalize();
        if(response.status===401||response.status===403){
          error.textContent=t('GitHub 登录未完成，请重试或使用密码。','GitHub sign-in failed. Retry or use your password.');
          return;
        }
      }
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
      if(action==='github/start'){
        if(![data.state,data.ticket].every(x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)))throw Error();
        flow={state:data.state,ticket:data.ticket};
        if(desktop)await desktop.openAccountLogin(flow.state);
        else{
          channel=new BroadcastChannel('lineae-login-'+flow.state);
          channel.onmessage=event=>{
            if(event.target!==channel||!dialog.open||!flow||pending||
              typeof event.data!=='string'||!/^[0-9a-f]{16}$/.test(event.data))return;
            receipt.value=event.data;
            request('github/finish');
          };
          popup.location.replace(origin+'/api/v1/account/github/authorize/'+flow.state);
        }
        if(pending!==controller||!dialog.open)return;
        relocalize();
        receipt.focus();
        deadline=setTimeout(()=>{
          if(pending)return;
          resetFlow();
          relocalize();
          error.textContent=t('授权已过期，请重新登录。','Authorization expired. Sign in again.');
        },300000);
        return;
      }
      if(action==='logout')clear();
      else if(action==='login'||action==='github/finish'){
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
      if(hosted && action==='login')room.open(session.token);
    }catch{
      if(pending!==controller || !dialog.open)return;
      if(action.startsWith('github/')){
        resetFlow();
        relocalize();
      }
      error.textContent=t('无法连接账户服务。','Account service unavailable.');
      if(action==='me'&&!session){
        fields.hidden=true;
        form.reset();
      }
    }finally{
      clearTimeout(timer);
      if(pending===controller){
        pending=null;
        submit.disabled=github.disabled=false;
        submit.hidden=fields.hidden&&!session&&!flow;
        if(action==='github/start'&&!flow)resetFlow();
      }
    }
  }
  button.onclick=()=>{
    relocalize();
    github.hidden=true;
    submit.hidden=false;
    dialog.showModal();
    request('me');
  };
  form.onsubmit=event=>{
    event.preventDefault();
    if(!pending)request(session?'logout':flow?'github/finish':'login');
  };
  github.onclick=()=>{
    if(pending||session||flow)return;
    if(!desktop){
      popup=window.open('about:blank','_blank','popup,width=600,height=720');
      if(!popup){
        error.textContent=t('请允许弹窗后重试。','Allow pop-ups and try again.');
        return;
      }
      popup.opener=null;
    }
    request('github/start');
  };
  cancel.onclick=()=>dialog.close();
  dialog.onclose=()=>{
    pending?.abort();
    pending=null;
    resetFlow();
    form.reset();
  };
  signal.addEventListener('abort',()=>{
    pending?.abort();
    resetFlow();
    clearTimeout(expiry);
    dialog.remove();
  },{once:true});
  relocalize();
  return {button,invite,relocalize,hosted,expire};
}
