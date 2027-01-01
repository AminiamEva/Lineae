const messages = {
  en: [
    'Trust this project and run LuaLaTeX?',
    'LuaLaTeX can run Lua and read or change files with your permissions, even with shell escape disabled. The temporary copy is not a sandbox. Continue only if you trust the source and every included file.',
    'Cancel', 'Trust and compile',
  ],
  'zh-CN': [
    '信任此项目并运行 LuaLaTeX？',
    '即使禁用外部命令，LuaLaTeX 仍能运行 Lua 代码，并以你的权限读取或修改文件。临时副本不提供沙箱隔离。请仅在信任源码及所有引用文件时继续。',
    '取消', '信任并编译',
  ],
  'zh-Hant': [
    '信任此專案並執行 LuaLaTeX？',
    '即使停用外部命令，LuaLaTeX 仍能執行 Lua 程式碼，並以你的權限讀取或修改檔案。暫存副本不提供沙箱隔離。請僅在信任原始碼及所有引用檔案時繼續。',
    '取消', '信任並編譯',
  ],
};
const locale = window.trustLocale || 'en';
document.documentElement.lang = locale;
if(window.trustXe){
  const [title,warning]={
    en:['Trust this project and run XeLaTeX?', 'XeLaTeX and BibTeX can read and change files with your permissions, even with shell escape disabled. The temporary copy is not a sandbox. Continue only if you trust the source and every included file.'],
    'zh-CN':['信任此项目并运行 XeLaTeX？','即使禁用外部命令，XeLaTeX 和 BibTeX 仍能以你的权限读取或修改文件。临时副本不提供沙箱隔离。请仅在信任源码及所有引用文件时继续。'],
    'zh-Hant':['信任此專案並執行 XeLaTeX？','即使停用外部命令，XeLaTeX 和 BibTeX 仍能以你的權限讀取或修改檔案。暫存副本不提供沙箱隔離。請僅在信任原始碼及所有引用檔案時繼續。'],
  }[locale];
  messages[locale][0]=title;
  messages[locale][1]=warning;
}
const cancel = document.querySelector('#cancel');
const approve = document.querySelector('#approve');
[document.querySelector('h1 span').textContent, document.querySelector('p').textContent,
  cancel.textContent, approve.textContent] = messages[locale];
if (/Win/.test(navigator.platform)) cancel.before(approve);
document.querySelector('h1').focus({preventScroll:true});
cancel.onclick = () => { document.title = 'Lineae:cancel'; };
approve.onclick = event => {
  if (event.isTrusted) document.title = 'Lineae:approve';
};
window.addEventListener('keydown', event => {
  if (event.key === 'Escape') cancel.click();
});
