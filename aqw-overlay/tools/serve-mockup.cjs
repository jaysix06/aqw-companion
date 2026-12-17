// Tiny static server for the mockup folder only, bound to 127.0.0.1.
const http=require('http'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..','mockup'),port=+process.env.PORT||5178;
const types={'.html':'text/html; charset=utf-8','.ttf':'font/ttf','.txt':'text/plain; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png'};
http.createServer((req,res)=>{
  const rel=decodeURIComponent(new URL(req.url,'http://x').pathname).replace(/^\/+/,'')||'index.html';
  const file=path.resolve(root,rel);
  if(!file.startsWith(root+path.sep)&&file!==root){res.writeHead(403);return res.end();}
  fs.readFile(file,(err,buf)=>{if(err){res.writeHead(404);return res.end('not found');}
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(buf);});
}).listen(port,'127.0.0.1',()=>console.log('mockup on http://127.0.0.1:'+port));
