// Private deployment only. The browser sees one origin. The account
// service remains on loopback and is authoritative for every room request.
export function roomAccounts(origin) {
  const url=new URL(origin);
  if(url.hostname==='lineae.aminiam.com')throw Error('Use a private test server for collaboration');
  if(url.origin!==origin || !(url.protocol==='https:' ||
      (url.protocol==='http:' && url.hostname==='127.0.0.1')))
    throw Error('Use an exact HTTPS origin or a loopback test origin');

  async function account(action,authorization,body) {
    const headers={'Content-Type':'application/json',Origin:origin};
    if(authorization)headers.Authorization=authorization;
    const result=await fetch('http://127.0.0.1:18747/api/v1/account/'+action,{
      method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(5000),
    });
    return {status:result.status,data:await result.json()};
  }
  async function check(req,res) {
    const authorization=req.headers.authorization;
    if(!/^Bearer [a-z0-9]{32}$/.test(authorization??'')){
      res.writeHead(401).end();
      return false;
    }
    try {
      const {status,data}=await account('me',authorization,'{}');
      if(status===200 && data.user?.id)return data.user;
      res.writeHead(status===401 ? 401 : 503).end();
    }catch{res.writeHead(503).end();}
    return false;
  }
  async function handle(req,res,path) {
    const action=/^\/api\/v1\/account\/(login|me|logout)$/.exec(path)?.[1];
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json');
    if(!action)return res.writeHead(404).end('{}');
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers.host!==url.host||
       req.headers['content-type']?.split(';')[0]!=='application/json')return res.writeHead(403).end('{}');
    const chunks=[];
    let size=0;
    for await(const chunk of req){
      if((size+=chunk.length)>4096)return res.writeHead(413).end('{}');
      chunks.push(chunk);
    }
    try {
      const {data,status}=await account(action,req.headers.authorization,Buffer.concat(chunks));
      res.writeHead(status).end(JSON.stringify(data));
    }catch{res.writeHead(503).end('{}');}
  }
  async function resolve(req,username){
    const {status,data}=await account('resolve',req.headers.authorization,JSON.stringify({username}));
    if(status===200)return data;
    if(status!==404)throw Error('Account lookup failed');
  }
  return {host:url.host,origin,check,handle,resolve};
}
