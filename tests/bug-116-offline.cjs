// Transport adapter for the unchanged existing browser regression suites.
// Only static local app assets are supplied; all editor/save/history code runs.
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const web=path.resolve(__dirname,'../apps/web');
const types={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.css':'text/css','.wasm':'application/wasm','.woff2':'font/woff2','.yaml':'text/plain'};
async function install(target){
  await target.route(/^http:\/\/127\.0\.0\.1:\d+\//,async route=>{
    let file=path.resolve(web,'.'+new URL(route.request().url()).pathname.replace(/\/$/,'/index.html'));
    if(!file.startsWith(web+path.sep))return route.fulfill({status:403,body:''});
    if(file===path.join(web,'editor.mjs')&&process.env.LINEAE_TEST_BUNDLE)file=process.env.LINEAE_TEST_BUNDLE;
    try{await route.fulfill({status:200,contentType:types[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});}
    catch{await route.fulfill({status:404,body:''});}
  });
}
const launch=chromium.launch.bind(chromium);
chromium.launch=async options=>{
  const browser=await launch(options);
  const newContext=browser.newContext.bind(browser),newPage=browser.newPage.bind(browser);
  browser.newContext=async options=>{const context=await newContext(options);await install(context);return context;};
  browser.newPage=async options=>{const page=await newPage(options);await install(page);return page;};
  return browser;
};
