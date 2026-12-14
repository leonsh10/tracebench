import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {compare,judgeSuite,validate} from '../docs/engine.js'
import {demo} from '../docs/demo.js'
import {localJudge} from '../judge.js'

test('a better average can still block release',()=>{
  const r=compare(demo)
  assert.ok(r.b.score>r.a.score)
  assert.equal(r.regressions,2)
  assert.equal(r.fixed,5)
  assert.equal(r.b.passed,13)
  assert.equal(r.ready,false)
})
test('a corrected candidate meets the gate',()=>{
  assert.equal(compare(demo,1,2).ready,true)
  assert.equal(compare(demo,1,2,{minPass:95}).ready,false)
  assert.equal(compare(demo,0,1,{maxRegressions:2}).ready,true)
})
test('matches by ID, independent of trace order',()=>{
  const s=structuredClone(demo)
  s.runs[1].traces.reverse()
  assert.deepEqual(compare(demo),compare(s))
})
test('orders object keys independently and checks nested arguments',()=>{
  const s=structuredClone(demo)
  const args={params:{a:[1,2],b:2}}
  s.cases[0].expected.tools=[{name:'tool',args}]
  s.runs[0].traces[0].tools=[{name:'tool',args:{params:{b:2,a:[1,2]}}}]
  assert.ok(compare(s).cases[0].a.tools)
  args.params.a.reverse()
  assert.ok(!compare(s).cases[0].a.tools)
})
test('a correct reply cannot hide the wrong workspace',()=>{
  const t=compare(demo).cases[3].b
  assert.equal(t.response,1)
  assert.equal(t.tools,false)
  assert.equal(t.pass,false)
})
test('unexpected or repeated calls fail the trace',()=>{
  const s=structuredClone(demo)
  s.runs[0].traces[2].tools=s.runs[0].traces[0].tools
  s.runs[0].traces[0].tools=[...s.runs[0].traces[0].tools,...s.runs[0].traces[0].tools]
  const r=compare(s)
  assert.ok(!r.cases[0].a.pass && !r.cases[2].a.pass)
})
test('source recall is macro-averaged, missing targets are excluded',()=>{
  const s=structuredClone(demo)
  for(const c of s.cases)c.expected.sources=[]
  assert.equal(compare(s).b.recall,null)
  s.cases[0].expected.sources=['billing/renewal','another']
  assert.equal(compare(s).b.recall,50)
})
test('latency uses nearest-rank p95, cost sums across traces',()=>{
  const a=compare(demo).a
  assert.equal(a.p95,1880)
  assert.ok(Math.abs(a.usd-.2614)<1e-10)
})
for(const [label,edit] of [
  ['duplicate case',s=>s.cases.push(s.cases[0])],
  ['unknown trace',s=>s.runs[1].traces[0].id='X'],
  ['duplicate trace',s=>s.runs[1].traces[0].id='TC-02'],
  ['missing trace',s=>s.runs[1].traces.pop()],
  ['negative cost',s=>s.runs[1].traces[0].usd=-2],
  ['invalid latency',s=>s.runs[1].traces[0].ms=NaN],
  ['partial judging',s=>s.runs[0].traces[0].judge=1],
  ['duplicate name',s=>s.runs[1].name=s.runs[0].name],
  ['empty terms',s=>s.cases[0].expected.terms=[]]
])test('rejects '+label,()=>{
  const s=structuredClone(demo)
  edit(s)
  assert.throws(()=>validate(s))
})
test('invalid policy and run selection',()=>{
  assert.throws(()=>compare(demo,1,1))
  assert.throws(()=>compare(demo,0,1,{minPass:101}))
  assert.throws(()=>compare(demo,0,1,{maxRegressions:-1}))
})
test('judge result can veto a pass and leaves input unchanged',async()=>{
  const s=await judgeSuite(demo,async ()=>.79)
  assert.equal(compare(s).a.passed,0)
  assert.ok(!('judge' in demo.runs[0].traces[0]))
  await assert.rejects(judgeSuite(demo,async ()=>1.1))
})
test('local model adapter sends the prompt and parses JSON',async()=>{
  const judge=localJudge('local',async(url,opts)=>{
    assert.equal(url,'http://127.0.0.1:11434/api/generate')
    assert.equal(JSON.parse(JSON.parse(opts.body).prompt).prompt,'sample')
    return {ok:true,json:async()=>({response:'{"score":0.9}'})}
  })
  assert.equal(await judge({prompt:'sample'}),.9)
})
test('judge transport errors stop scoring',async()=>{
  const judge=localJudge('local',async()=>({ok:false,status:404}))
  await assert.rejects(judge({}),/404/)
})
const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../cli.js',import.meta.url)),...args],{encoding:'utf8'})
test('gate exits 1 for blocked, 0 for ready and 2 for invalid input',()=>{
  assert.equal(cli('--gate').status,1)
  assert.equal(cli('--gate','--candidate','2').status,0)
  assert.equal(cli('--gate','--candidate','0').status,2)
})
test('JSON output can be consumed in CI',()=>{
  assert.deepEqual(JSON.parse(cli('--json').stdout),compare(demo))
})
