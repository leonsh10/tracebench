import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {connect} from '../providers.js'
import {evaluate} from '../runner.js'
import {compare} from '../docs/engine.js'
import {demo} from '../docs/demo.js'

const cli = fileURLToPath(new URL('../cli.js',import.meta.url))
const response = (message,finish='stop') => Response.json({
  choices:[{message:{role:'assistant',...message},finish_reason:finish}],usage:{total_tokens:10}
})
const call = (name,args) => ({type:'function',id:'t1',function:{name,arguments:JSON.stringify(args)},
  extra_content:{google:{thought_signature:'preserve-me'}}})

test('a contradiction loses reply credit even with every required term',()=>{
  for (const prefix of ['cannot','CAN’T','can\'t']) {
    const suite = structuredClone(demo)
    suite.runs[2].traces[4].reply = 'You '+prefix+'  restore a file from Trash within 30 days.'
    const result = compare(suite,1,2).cases[4].b
    assert.deepEqual(result.missing,[])
    assert.equal(result.forbidden.length,1)
    assert.equal(result.response,0)
    assert.equal(result.pass,false)
  }
})

test('critical failures block even if inherited and thresholds relaxed',()=>{
  const suite = structuredClone(demo)
  suite.cases[13].critical = true
  const report = compare(suite,1,2,{minPass:0,maxRegressions:99})
  assert.equal(report.regressions,0)
  assert.equal(report.ready,false)
  assert.deepEqual(report.criticalFailures,['TC-14'])
  suite.cases[13].critical = 'false'
  assert.throws(()=>compare(suite),/critical/)
  delete suite.cases[13].critical
  suite.cases[13].expected.forbidden = ['']
  assert.throws(()=>compare(suite),/invalid expected/)
})

test('offline script executes fixtures, reproduces an error and never calls fetch',async()=>{
  const suite = await evaluate({provider:'offline',request:()=>assert.fail('unexpected request')})
  const r = compare(suite)
  assert.deepEqual([r.a.passed,r.b.passed,r.a.usd,r.ready],[2,3,0,true])
  assert.equal(r.cases[1].a.trace.tools[0].args.minutes,2)
  assert.equal(r.cases[1].b.trace.tools[0].args.minutes,120)
  assert.deepEqual(r.cases[0].a.trace.sources,['files/recovery'])
})

for (const [provider,url,key] of [
  ['local','http://127.0.0.1:11434/v1/chat/completions'],
  ['openai','https://api.openai.com/v1/chat/completions','OPENAI_API_KEY'],
  ['gemini','https://generativelanguage.googleapis.com/v1beta/openai/chat/completions','GEMINI_API_KEY'],
  ['anthropic','https://api.anthropic.com/v1/chat/completions','ANTHROPIC_API_KEY']
]) test(provider+' follows tool calls with fixture data and keeps credentials out of traces',async()=>{
  let count = 0
  const request = async(endpoint,opts)=>{
    count++
    assert.equal(endpoint,url)
    assert.equal(opts.redirect,'error')
    assert.equal(opts.headers.Authorization,key ? 'Bearer secret-token' : undefined)
    const {model,messages,tools} = JSON.parse(opts.body)
    assert.equal(model,'test-model')
    assert.equal(tools.length,2)
    assert.equal(messages[0].role,'system')
    assert.equal(messages[1].role,'user')
    assert.ok(!opts.body.includes('expected'))
    const last = messages.at(-1)
    if(last.role==='tool'){
      assert.equal(last.tool_call_id,'t1')
      assert.equal(messages.at(-2).tool_calls[0].extra_content.google.thought_signature,'preserve-me')
      const result = JSON.parse(last.content)
      return response({content:result.text ?? result.status})
    }
    if (last.content.includes('viewer')) return response({content:'Only an owner can do this.'})
    const action = last.content.includes('W4') ? call('mute',{workspace:'W4',minutes:120})
      : call('read_policy',{topic:'recovery'})
    return response({tool_calls:[action]},'tool_calls')
  }
  const suite = await evaluate({provider,model:'test-model',env:{[key]:'secret-token'},request})
  assert.equal(count,10)
  assert.equal(compare(suite).b.usd,null)
  assert.equal(compare(suite).a.passed,3)
  assert.equal(suite.runs[1].traces[0].tokens,20)
  assert.doesNotMatch(JSON.stringify(suite),/secret-token|preserve-me/)
})

test('repeated runs show intermittent candidate failures',async()=>{
  let i=0
  const suite = await evaluate({provider:'local',repeat:3,request:async()=>{
    i++
    return response({content:i===16 ? 'Done' : 'Only an owner can do this.'})
  }})
  const report = compare(suite)
  assert.deepEqual(report.trials[2],{id:'permission',total:3,baseline:3,candidate:2})
  assert.deepEqual(report.criticalFailures,['permission-2'])
})

for(const [label,reply,pattern] of [
  ['loop',()=>response({tool_calls:[call('read_policy',{topic:'recovery'})]}),/three-turn/],
  ['bad arguments',()=>response({tool_calls:[{id:'1',function:{name:'mute',arguments:'{'}}]}),/Malformed/],
  ['unknown tool',()=>response({tool_calls:[call('shell',{})]}),/Unknown/],
  ['truncated',()=>response({content:'Only an owner'},'length'),/stopped/],
  ['missing reply',()=>response({content:null}),/Missing/]
]) test(label+' fails the trace and halts safely',async()=>{
  let count=0
  const suite=await evaluate({provider:'local',request:async()=>{count++;return reply()}})
  assert.equal(count,label==='loop'?18:6)
  const r=compare(suite)
  assert.equal(r.b.passed,0)
  assert.match(r.cases[2].b.trace.error,pattern)
})

test('invalid settings and configuration errors require no model requests',async()=>{
  assert.throws(()=>connect('openai',undefined,{}),/OPENAI_API_KEY/)
  assert.throws(()=>connect('constructor'),/Unknown provider/)
  assert.throws(()=>connect('local','model:cloud'),/local Ollama/)
  await assert.rejects(evaluate({provider:'offline',model:'other'}),/scripted/)
  for(const repeat of [0,1.5,11]) await assert.rejects(evaluate({provider:'local',repeat}),/Repeat/)
})

test('HTTP errors never include the provider response or API key',async()=>{
  const client = connect('openai',undefined,{OPENAI_API_KEY:'sensitive'},async()=>new Response('sensitive',{status:401}))
  await assert.rejects(client.complete([],[]),e=>/401/.test(e.message) && !/sensitive/.test(e.message))
  await assert.rejects(connect('local',undefined,{},async()=>{throw Error()}).complete([],[]),/Start Ollama/)
  await assert.rejects(connect('local',undefined,{},async()=>new Response('oops')).complete([],[]),/invalid JSON/)
})

test('CLI saves a reusable suite, keeps stdout clean and refuses overwrites',async t=>{
  const cwd = await mkdtemp(join(tmpdir(),'tracebench-'))
  t.after(()=>rm(cwd,{recursive:true,force:true}))
  const run = (...args)=>spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8'})
  const args = ['--provider','offline','--repeat','2','--save','run.json','--json','--gate']
  const result = run(...args)
  assert.equal(result.status,0,result.stderr)
  const suite = JSON.parse(await readFile(join(cwd,'run.json'),'utf8'))
  assert.deepEqual(JSON.parse(result.stdout),compare(suite))
  assert.equal(run(...args).status,2)
  assert.equal(run('run.json','--gate').status,0)
  assert.equal(run('run.json','--provider','local').status,2)
  assert.equal(run('--provider','openai','--min-pass','101').status,2)
})
