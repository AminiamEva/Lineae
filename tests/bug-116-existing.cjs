require('./bug-116-offline.cjs');
const {chromium}=require('playwright');
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext({locale:'en-US',viewport:{width:1536,height:1000}});
    await require('./source-display-math.cjs')(context,'http://127.0.0.1:9876/');
    await context.close();
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
