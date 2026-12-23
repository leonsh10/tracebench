import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'

const files = {'/':'index.html','/index.html':'index.html','/app.js':'app.js',
  '/benchmarks/qwen3-1.7b/suite.json':'benchmarks/qwen3-1.7b/suite.json',
  '/benchmarks/consistency/suite.json':'benchmarks/consistency/suite.json',
  '/benchmarks/holdout/suite.json':'benchmarks/holdout/suite.json',
  '/styles.css':'styles.css','/engine.js':'engine.js','/demo.js':'demo.js','/mark.svg':'mark.svg'}
createServer(async (req,res) => {
  const file = files[req.url.split('?')[0]]
  if (!file || typeof file !== 'string') return res.writeHead(404).end()
  const type = {html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml',
    json:'application/json'}[file.split('.').at(-1)]
  try {
    const body = await readFile(new URL('./docs/'+file,import.meta.url))
    res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(body)
  } catch {res.writeHead(404).end()}
}).listen(4173,'127.0.0.1',()=>console.log('http://127.0.0.1:4173/'))
