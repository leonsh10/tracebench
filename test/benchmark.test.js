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
