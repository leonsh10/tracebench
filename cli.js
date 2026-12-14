#!/usr/bin/env node
import {readFile,writeFile} from 'node:fs/promises'
import {compare, judgeSuite} from './docs/engine.js'
import {demo} from './docs/demo.js'
import {localJudge} from './judge.js'
import {parseArgs} from 'node:util'

try {
  const {positionals,values} = parseArgs({allowPositionals:true, options:{
    baseline:{type:'string'},candidate:{type:'string'},judge:{type:'string'},
    'min-pass':{type:'string'},'max-regressions':{type:'string'},
    json:{type:'boolean'},gate:{type:'boolean'},save:{type:'string'},help:{type:'boolean'}
  }})
  if (values.help) {
    console.log('tracebench [suite.json] [--baseline 0] [--candidate 1] [--min-pass 80] [--max-regressions 0] [--judge local-model] [--save scored-suite.json] [--json] [--gate]')
    process.exit(0)
  }
  if (positionals.length > 1) throw new Error('Expected one input file')
  let suite = positionals.length ? JSON.parse(await readFile(positionals[0],'utf8')) : demo
  const args = [Number(values.baseline ?? 0),Number(values.candidate ?? 1),{
    minPass:Number(values['min-pass'] ?? 80),maxRegressions:Number(values['max-regressions'] ?? 0)
  }]
  let report = compare(suite,...args)
  if (values.judge) {
    suite = await judgeSuite(suite,localJudge(values.judge))
    report = compare(suite,...args)
  }
  if (values.save) await writeFile(values.save,JSON.stringify(suite,null,2),{flag:'wx'})
  if (values.json) console.log(JSON.stringify(report,null,2))
  else {
    console.log(suite.name, positionals.length ? '' : '(synthetic demo)')
    console.table([report.a,report.b].map((s,i) => ({
      run:i ? report.candidate:report.baseline, passed:s.passed+'/'+report.cases.length,
      score:s.score.toFixed(1),tools:s.tools.toFixed(1)+'%',recall:s.recall?.toFixed(1) ?? 'N/A',
      p95:s.p95+' ms',totalUSD:s.usd.toFixed(5)
    })))
    for (const c of report.cases.filter(c => !c.b.pass)) console.log(c.status,c.id,c.title)
    console.log(report.ready ? 'PASS' : 'BLOCKED',report.regressions,'regressions')
  }
  if (values.gate && !report.ready) process.exitCode = 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
