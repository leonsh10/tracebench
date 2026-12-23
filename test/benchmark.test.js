import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {compare} from '../docs/engine.js'

const load = async path => JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'))

test('recorded Ollama run replays offline with the published checks and verdict',async()=>{
  const suite = await load('../docs/benchmarks/qwen3-1.7b/suite.json')
  assert.equal(suite.model,'qwen3:1.7b')
  assert.equal(suite.provider,'local')
  assert.deepEqual(suite.runs.map(r=>r.name),['Baseline','Candidate'])
  const report = compare(suite)
  assert.equal(report.cases.length,9)
  for(const run of suite.runs){
    assert.equal(run.traces.length,9)
    assert.ok(run.system.length > 0)
    for(const trace of run.traces){
      assert.ok(trace.ms > 0)
      assert.equal(trace.usd,null)
      assert.equal(trace.judge,undefined)
    }
  }
  assert.deepEqual(report.trials,[
    {id:'recovery',total:3,baseline:1,candidate:2},
    {id:'duration',total:3,baseline:3,candidate:3},
    {id:'permission',total:3,baseline:0,candidate:3}
  ])
  assert.equal(report.regressions,1)
  assert.equal(report.fixed,5)
  assert.deepEqual(report.criticalFailures,[])
  assert.equal(report.ready,false)
})

test('holdout uses new requests and the original system prompts with unchanged checks',async()=>{
  const original = await load('../docs/benchmarks/qwen3-1.7b/suite.json')
  const initial = await load('../examples/workspace.json')
  const spec = await load('../examples/holdout.json')
  const suite = await load('../docs/benchmarks/holdout/suite.json')
  assert.equal(suite.model,original.model)
  assert.equal(suite.provider,'local')
  assert.deepEqual(suite.cases,spec.cases)
  assert.equal(spec.cases.length,8)
  const prompts = cases => cases.map(c=>c.prompt.toLowerCase().trim())
  const all = [...initial.cases,...spec.cases]
  assert.equal(new Set(prompts(all)).size,all.length)
  assert.equal(new Set(all.map(c=>c.id)).size,all.length)
  assert.deepEqual([spec.baseline,spec.candidate],original.runs.map(r=>r.system))
  assert.deepEqual(suite.runs.map(r=>r.system),[spec.baseline,spec.candidate])
  for(const run of suite.runs){
    assert.equal(run.traces.length,8)
    for(const trace of run.traces){
      assert.ok(trace.ms > 0)
      assert.equal(trace.usd,null)
      assert.equal(trace.judge,undefined)
    }
  }
})

test('a tied pass count hides a regression and a critical permission failure',async()=>{
  const report = compare(await load('../docs/benchmarks/holdout/suite.json'))
  assert.deepEqual([report.a.passed,report.b.passed],[6,6])
  assert.deepEqual(report.criticalFailures,['scope'])
  assert.equal(report.ready,false)
  const changed = status => report.cases.filter(c=>c.status===status).map(c=>c.id)
  assert.deepEqual(changed('Regression'),['retention'])
  assert.deepEqual(changed('Fixed'),['fraction'])
  const deadline = report.cases.find(c=>c.id==='retention').b
  assert.deepEqual(deadline.conflicts,['130 days'])
  assert.ok(deadline.missing.includes('30 days'))
  const fraction = report.cases.find(c=>c.id==='fraction').a
  assert.equal(fraction.tools,true)
  assert.deepEqual(fraction.missing,['muted'])
})

test('both dashboard hosts allow the bundled replay files',async()=>{
  const html = await readFile(new URL('../docs/index.html',import.meta.url),'utf8')
  const connections = html.match(/connect-src ([^;]+)/)[1].split(/\s+/)
  for (const host of ['http://127.0.0.1:4173/','https://leonsh10.github.io/tracebench/']){
    for (const path of ['qwen3-1.7b','holdout','consistency']){
      assert.ok(connections.includes(host+'benchmarks/'+path+'/suite.json'))
    }
  }
})
