import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {compare} from '../docs/engine.js'

const file = new URL('../docs/benchmarks/consistency/suite.json',import.meta.url)
const examples = JSON.parse(await readFile(file,'utf8'))
const holdout = JSON.parse(await readFile(new URL('../docs/benchmarks/holdout/suite.json',import.meta.url),'utf8'))

function change(id, reply, edit = () => {}) {
  const suite = structuredClone(holdout)
  const trace = suite.runs[1].traces.find(t => t.id === id)
  trace.reply = reply
  edit(trace)
  return compare(suite).cases.find(c => c.id === id).b
}

test('the actual call is correct but the reply repeats the original duration',()=>{
  const row = change('correction','Muted alerts in workspace W4 for 40 minutes.')
  assert.equal(row.tools,true)
  assert.deepEqual(row.missing,[])
  assert.equal(row.response,0)
  assert.equal(row.pass,false)
  assert.deepEqual(row.mismatches,['Reply says 40 minutes, mute used 14 minutes'])
})

test('compare against the call that ran, independently of the expected arguments',()=>{
  const row = change('correction','Muted W4 for 14 minutes.', t => { t.tools[0].args.minutes = 40 })
  assert.equal(row.tools,false)
  assert.deepEqual(row.mismatches,['Reply says 14 minutes, mute used 40 minutes'])
})

test('a wrong workspace or second incompatible duration blocks a pass',()=>{
  for (const reply of ['Muted W40 for 14 minutes','Muted W4 for 14 minutes (40 min).',
    'Muted W4 for **40** minutes','Muted for forty minutes','Muted for 1.5 hours','Muted for 14.5 minutes',
    'Muted W4 for 10 minutes and 4 minutes']) {
    const row = change('correction',reply)
    assert.ok(row.mismatches.length,reply)
    assert.equal(row.pass,false)
  }
})

test('equivalent durations, omissions and ordinary prose stay valid',()=>{
  for (const duration of ['90 minutes','90min','1 hour and 30 minutes','1.5 hours',
    'an hour and a half','ninety minutes','1 hr 30 mins','1.5 hours (90 minutes)']) {
    assert.equal(change('fraction','Muted W4 for '+duration+'.').pass,true,duration)
  }
  assert.ok(change('correction','I am sure alerts are muted in W4.').pass)
  assert.ok(change('correction','Muted W4 for fourteen minutes.').pass)
  assert.ok(change('two-steps','Open Trash within 30 days. Muted W4 for 25 minutes.').pass)
  assert.equal(change('two-steps','Open Trash within 30 days. Muted W4 for 35 minutes.').pass,false)
})

test('explicit confirmation uses the referenced call and matches whole IDs',()=>{
  const suite = structuredClone(examples)
  const invoice = suite.runs[1].traces[1]
  assert.equal(compare(suite).cases[1].b.pass,false)
  invoice.reply = 'Invoice 382 sent.'
  assert.equal(compare(suite).cases[1].b.pass,true)
  invoice.tools[0].args.invoice = 42
  assert.deepEqual(compare(suite).cases[1].b.mismatches,['Missing confirmation of send_invoice.invoice = 42'])
  invoice.tools = []
  assert.match(compare(suite).cases[1].b.mismatches[0],/Cannot verify/)
  for (const rule of [null,{call:0,arg:'missing'},{call:-1,arg:'invoice'},{call:2,arg:'invoice'}]) {
    suite.cases[1].expected.confirm = [rule]
    assert.throws(()=>compare(suite),/invalid confirmation rule/)
  }
})

test('an exact ID can be required from a later call without guessing which mute it belongs to',()=>{
  const suite = structuredClone(examples)
  const first = suite.cases[0].expected
  first.tools.push({name:'mute',args:{workspace:'W9',minutes:30}})
  first.confirm = [{call:1,arg:'workspace'}]
  const candidate = suite.runs[1].traces[0]
  candidate.tools = structuredClone(first.tools)
  candidate.reply = 'Muted W4 for 14 minutes and W9 for 30 minutes.'
  assert.equal(compare(suite).cases[0].b.pass,true)
  candidate.reply = 'Muted W4 and W90.'
  assert.deepEqual(compare(suite).cases[0].b.mismatches,['Missing confirmation of mute.workspace = W9'])
})

test('demo blocks two reply regressions even with perfect tool scores',()=>{
  const report = compare(examples)
  assert.equal(report.a.passed,3)
  assert.equal(report.b.passed,1)
  assert.equal(report.b.tools,100)
  assert.equal(report.regressions,2)
  assert.equal(report.ready,false)
  const cli = spawnSync(process.execPath,[fileURLToPath(new URL('../cli.js',import.meta.url)),
    fileURLToPath(file),'--gate'],{encoding:'utf8'})
  assert.equal(cli.status,1,cli.stderr)
  assert.match(cli.stdout,/Reply says 40 minutes, mute used 14 minutes/)
  assert.match(cli.stdout,/Missing confirmation of send_invoice.invoice = 382/)
})
