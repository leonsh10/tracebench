#!/usr/bin/env node
import {evaluate} from './runner.js'
import {mkdir,open,readFile,writeFile,unlink} from 'node:fs/promises'
import {compare, judgeSuite} from './docs/engine.js'
import {demo} from './docs/demo.js'
import {localJudge} from './judge.js'
import {parseArgs} from 'node:util'

try {
  const {positionals,values} = parseArgs({allowPositionals:true, options:{
    provider:{type:'string'}, model:{type:'string'}, repeat:{type:'string'}, spec:{type:'string'},
    baseline:{type:'string'},candidate:{type:'string'},judge:{type:'string'},
    'min-pass':{type:'string'},'max-regressions':{type:'string'},
    json:{type:'boolean'},gate:{type:'boolean'},save:{type:'string'},help:{type:'boolean'}
  }})
  if (values.help) {
    console.log('tracebench [suite.json] [--baseline 0] [--candidate 1] [--min-pass 80] [--max-regressions 0] [--judge local-model] [--save scored-suite.json] [--json] [--gate]')
    console.log('tracebench --provider offline|local|openai|anthropic|gemini [--model NAME] [--spec FILE] [--repeat 1-10] [--save FILE] [--json] [--gate]')
    console.log('Offline uses a script. Local requires Ollama. Cloud calls can incur charges. See README for keys.')
    process.exit(0)
  }
  if (positionals.length > 1) throw new Error('Expected one input file')
  const live = values.provider !== undefined
  if (live && positionals.length) throw new Error('Choose a recorded suite or a provider, not both')
  if (!live && [values.model,values.repeat,values.spec].some(v=>v!==undefined))
    throw new Error('--model, --repeat and --spec require --provider')
  if (values.save === '') throw new Error('Supply a file name for --save')
  const args = [Number(values.baseline ?? 0),Number(values.candidate ?? 1),{
    minPass:Number(values['min-pass'] ?? 80),maxRegressions:Number(values['max-regressions'] ?? 0)
  }]
  let suite, output = values.save
  if (live) {
    // Reject invalid gates or run indexes before making a billable call.
    if (args[0] !== 0 || args[1] !== 1) throw new Error('Use run indexes 0 and 1 when generating traces')
    compare(demo,...args)
    if (!output) {
      await mkdir('results',{recursive:true})
      output = 'results/run-'+Date.now()+'.json'
    }
    // Verify a new file can be written before spending any provider credits.
    const probe = await open(output,'wx')
    await probe.close()
    await unlink(output)
    const progress = message => console.error(message)
    suite = await evaluate({provider:values.provider,model:values.model,repeat:Number(values.repeat ?? 1),
      file:values.spec,progress})
  } else {
    suite = positionals.length ? JSON.parse(await readFile(positionals[0],'utf8')) : demo
  }
  let report = compare(suite,...args)
  if (values.judge) {
    suite = await judgeSuite(suite,localJudge(values.judge))
    report = compare(suite,...args)
  }
  if (output) {
    await writeFile(output,JSON.stringify(suite,null,2),{flag:'wx'})
    console.error('Saved '+output+' · Import it under Run evaluation in the dashboard.')
  }
  if (values.json) console.log(JSON.stringify(report,null,2))
  else {
    console.log(suite.name, live || positionals.length ? '' : '(synthetic demo)')
    console.table([report.a,report.b].map((s,i) => ({
      run:i ? report.candidate:report.baseline, passed:s.passed+'/'+report.cases.length,
      score:s.score.toFixed(1),tools:s.tools.toFixed(1)+'%',recall:s.recall?.toFixed(1) ?? 'N/A',
      p95:s.p95+' ms',totalUSD:s.usd?.toFixed(5) ?? 'N/A'
    })))
    for (const c of report.cases.filter(c => !c.b.pass)) {
      const r = c.b
      const reasons = [r.trace.error,!r.tools && 'tool mismatch',
        ...r.missing.map(x=>'missing '+x),...r.forbidden.map(x=>'forbidden '+x),
        ...r.conflicts.map(x=>'conflicting phrase '+x),
        ...r.mismatches,
        ...r.absent.map(x=>'missing source '+x),r.trace.judge < .8 && 'low judge score']
      console.log(c.status,c.id,c.title,c.critical ? '[critical]' : '',reasons.filter(Boolean).join(', '))
    }
    for (const c of report.cases.filter(c => c.status === 'Fixed')) {
      console.log('Fixed',c.id,c.title)
    }
    for (const g of report.trials) {
      const mixed = g.candidate > 0 && g.candidate < g.total
      console.log(g.id,g.baseline+'/'+g.total,'→',g.candidate+'/'+g.total,mixed ? 'inconsistent candidate' : '')
    }
    console.log(report.ready ? 'PASS' : 'BLOCKED',report.regressions,report.regressions===1?'regression':'regressions')
    if (!live && !positionals.length && args[0]===0 && args[1]===1) console.log('Inspect Remove a guest. Run npm start and open http://127.0.0.1:4173/')
  }
  if (values.gate && !report.ready) process.exitCode = 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
