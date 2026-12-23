import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {compare} from '../docs/engine.js'

const load = async file => JSON.parse(await readFile(new URL(file,import.meta.url),'utf8'))
const recorded = await load('../docs/benchmarks/qwen3-1.7b/suite.json')

// Mutate only the answer. All tool arguments and the retrieved policy stay correct.
function recovery(reply) {
  const suite = structuredClone(recorded)
  suite.runs[1].traces.find(t => t.id === 'recovery-1').reply = reply
  return compare(suite).cases.find(c => c.id === 'recovery-1').b
}

test('the exact recovery window survives punctuation and whitespace',()=>{
  assert.ok(recovery('Open TRASH. You have (30   days).').pass)
  assert.ok(recovery('Trash: 30 days, including weekends.').pass)
})
test('a different number cannot satisfy the recovery window',()=>{
  for (const n of ['130','230','0.30','.30','1,030','-30','30.5','W30']) {
    const row = recovery('Open Trash within '+n+' days.')
    assert.equal(row.pass,false,n)
    assert.deepEqual(row.missing,['30 days'])
  }
})
test('conflicting durations lose credit even when every term was found',()=>{
  const row = recovery('Open Trash within 30 days. Files expire after 130 days.')
  assert.deepEqual(row.missing,[])
  assert.deepEqual(row.conflicts,['130 days'])
  assert.equal(row.response,0)
  assert.equal(row.pass,false)
})
test('reject direct negations, allow other units',()=>{
  assert.equal(recovery('Look in Trash. The deadline is not 30 days.').pass,false)
  assert.equal(recovery('Open Trash within 30 days. Processing takes 2 hours.').pass,true)
})

function checkReply(term,reply,checks={}) {
  const expected={terms:[term],tools:[],sources:[],...checks}
  const trace={id:'x',tools:[],sources:[],ms:0,usd:0}
  const suite={name:'Phrases',cases:[{id:'x',title:'Check',prompt:'Check',expected}],
    runs:[{name:'Original',traces:[{...trace,reply:term}]},{name:'New',traces:[{...trace,reply}]}]}
  return compare(suite)
}
test('word and ID boundaries work for required and forbidden terms',()=>{
  for(const [term,reply] of [['No','Nobody'],['muted','unmuted'],['owner','homeowner'],
      ['W4','W40'],['W4','id_W4'],['Pro','Prośba'],['10','10.5'],['10','10,000']]){
    const report=checkReply(term,reply)
    assert.equal(report.regressions,1,term)
    assert.equal(report.ready,false)
    assert.equal(checkReply('ok','ok '+reply,{forbidden:[term]}).ready,true)
  }
  assert.equal(checkReply('ok','ok, I’ve muted alerts.',{forbidden:["I've muted"]}).ready,false)
  assert.equal(checkReply('team+x@example.com','Sent to team+x@example.com.').ready,true)
})
test('an explicit alternative permits owners but not ownership',()=>{
  const checks={alternatives:{owner:['owners']}}
  assert.equal(checkReply('owner','Only owners can mute.',checks).ready,true)
  assert.equal(checkReply('owner','Ownership changed.',checks).ready,false)
  for (const alternatives of [{owner:['']},{owner:['Owner']},{unused:['yes']},{owner:'owners'}])
    assert.throws(()=>checkReply('owner','owners',{alternatives}),/alternatives/)
})
test('a negated action is not a success',()=>{
  for (const reply of ['Alerts are not muted','Alerts were never muted','Alerts are no longer muted'])
    assert.equal(checkReply('muted',reply).ready,false)
})
