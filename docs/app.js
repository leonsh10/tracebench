import {compare,validate} from './engine.js'
import {demo} from './demo.js'

const $ = id => document.getElementById(id)
const modal = document.querySelector('dialog')
const paths = {
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  history:'M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v5l3 2',
  book:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  git:'M9 22v-3q0-2 1-2c-5-.5-7-3-7-7q0-2 2-4-.7-2 0-4l4 2h6l4-2q.7 2 0 4 2 2 2 4c0 4-2 6-7 7q1 1 1 2v3M9 20q-4 1-5-2l-2-1',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  play:'M6 4v16l14-8z', left:'M15 6l-6 6 6 6',right:'M9 6l6 6-6 6',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',close:'M6 6l12 12M6 18 18 6',
  settings:'M3 7h5m4 0h9M3 17h10m4 0h4M8 4v6h4V4zm5 10v6h4v-6z',
  score:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  pass:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  cost:'M17 7q0-3-5-3t-5 4q0 3 5 4t5 4q0 4-5 4t-5-3M12 2v20',
  alert:'M12 3 2 20h20zM12 9v4m0 3v.3',up:'M5 17 18 4M6 4h12v12',down:'M5 5l13 13M6 18h12V6'
}
const icon = (name,w=17) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
for(const el of document.querySelectorAll('[data-icon]')) el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon))

const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const pct = n => +n.toFixed(1)+'%'
const sec = n => n<1000 ? +n.toFixed(1)+' ms' : +(n/1000).toFixed(2)+' s'
const money = n => n===null?'N/A':'$'+n.toFixed(n>0 && n<0.1 ? 5:3)
const fmt = {score:pct,passRate:pct,ms:sec,usd:money}
const plural = (n,s) => `${n} ${s}${n===1?'':'s'}`
const states = {Regression:'#ee6576',Failed:'#ecab3c',Fixed:'#7763ed',Passed:'#19b58a'}
const priority = Object.keys(states)
const history = []
let suite=demo, base=0, candidate=1, report, page=0, timer
const recordings = new Map()
const replays = new Map([
  ['qwen3','./benchmarks/qwen3-1.7b/suite.json'],
  ['holdout','./benchmarks/holdout/suite.json'],
  ['consistency','./benchmarks/consistency/suite.json']
])
function note(text){
  clearTimeout(timer)
  $('toast').textContent=text
  timer=setTimeout(()=>$('toast').textContent='',3500)
}
function show(title,html,wide=false){
  $('modalTitle').textContent=title
  $('content').innerHTML=html
  modal.classList.toggle('wide',wide)
  if(!modal.open) modal.showModal()
  modal.scrollTop=0
}
$('close').onclick=()=>modal.close()
function delta(a,b,relative=false){
  if(a===null || b===null)return ''
  if(relative && !a && b) return '<span class="delta">New</span>'
  const diff = relative && a ? (b-a)*100/a : b-a
  if(Math.abs(diff)<0.05) return '<span class="delta">—</span>'
  return `<span class="delta ${(diff>0)!==relative?'good':'bad'}">${icon(diff>0?'up':'down',13)}<span>${+Math.abs(diff).toFixed(1)}${relative?'%':' pp'}</span></span>`
}
function releaseSummary({a,b,ready,regressions,policy,criticalFailures,trials}){
  const low=b.passRate<policy.minPass
  const excess=regressions>policy.maxRegressions
  const title=ready?'Release checks passed':'Release blocked'
  const reason=criticalFailures.length?plural(criticalFailures.length,'critical failure'):regressions?plural(regressions,'regression'):low?'Low pass rate':''
  const verdict=$('verdict')
  verdict.className=ready?'good':'bad'
  verdict.innerHTML=icon(ready?'pass':'alert',16)+title+(reason?' · '+reason:'')+icon('right',14)
  verdict.setAttribute('aria-label',verdict.textContent+(regressions && !criticalFailures.length?'. Show regressions':'. View release checks'))
  verdict.onclick=()=>{
    if(!regressions || criticalFailures.length)return $('gate').click()
    selectStatus('Regression')
    $('filter').focus({preventScroll:true})
  }
  const notes=[]
  if(criticalFailures.length)notes.push('Critical checks failed on '+criticalFailures.join(', ')+'.')
  const mixed=trials.filter(g=>g.candidate>0 && g.candidate<g.total)
  if(mixed.length)notes.push('Inconsistent candidate results on '+mixed.map(g=>g.id+' ('+g.candidate+'/'+g.total+')').join(', ')+'.')
  if(excess){
    const count=regressions===1?'one case':regressions+' cases'
    const prefix=b.score>a.score?'The average score improved, but ':''
    const result=prefix+count+' that previously passed now '+(regressions===1?'fails.':'fail.')
    notes.push(result[0].toUpperCase()+result.slice(1))
  }
  if(low)notes.push('The pass rate of '+pct(b.passRate)+' is below the '+policy.minPass+'% minimum.')
  $('release-note').textContent=notes.join(' ')
}
function render(){
  releaseSummary(report)
  const {a,b,baseline,candidate:name,regressions,ready,policy,cases}=report
  const origin=suite===demo || suite===recordings.get('consistency') ? 'Synthetic demo'
    : [...recordings.values()].includes(suite) ? 'Ollama replay' : 'Local data'
  $('meta').innerHTML=`<span>${origin}</span>${esc(suite.name)} <b>•</b> ${plural(cases.length,report.trials.length?'trial':'test case')}`
  $('metrics').innerHTML=[
    ['score','Average score','score'],['pass','Pass rate','passRate'],
    ['clock','Avg. latency','ms'],['cost','Total cost','usd']
  ].map(([glyph,title,key],i)=>`<div class="panel stat">
    <div class="label"><i>${icon(glyph,18)}</i>${title}</div>
    <div><strong>${fmt[key](b[key])}</strong>${delta(a[key],b[key],i>=2)}</div>
    <small>Baseline &nbsp; ${fmt[key](a[key])}</small></div>`).join('')
  const label=(value,role)=>value===role?role:esc(value)+' · '+role
  $('keys').innerHTML=`<span><i class="dot base"></i>${label(baseline,'Baseline')}</span><span><i class="dot candidate"></i>${label(name,'Candidate')}</span>`
  const counts=priority.map(status=>cases.filter(x=>x.status===status).length)
  let start=0
  const segments=priority.map((s,i)=>{
    if(!counts[i])return ''
    const len=100*counts[i]/cases.length
    const gap=len===100 ? 0 : Math.min(.85,len*.15)
    const arc=`<circle cx="60" cy="60" r="52" pathLength="100" stroke="${states[s]}" stroke-dasharray="${len-gap} 100" stroke-dashoffset="${-start}" />`
    start+=len
    return arc
  })
  $('breakdown').innerHTML=`<div class="ring"><svg aria-hidden="true" viewBox="0 0 120 120" fill="none" stroke-width="12"><g transform="rotate(-90 60 60)">${segments.join('')}</g></svg>
    <div><strong>${cases.length}</strong>${report.trials.length?'Trials':'Test cases'}</div></div><div class="legend">${priority.map((s,i)=>`<button data-filter="${s}"><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill="${states[s]}"/></svg>${s==='Regression'?'Regressions':s}<b>${counts[i]}</b></button>`).reverse().join('')}</div>`
  $('gate').className=ready?'good':'bad'
  $('gate').innerHTML=icon(ready?'pass':'alert')+(ready?'Release checks passed':'Release blocked')+`<small>${report.criticalFailures.length?'Critical failure':b.passRate<policy.minPass?'Low pass rate':plural(regressions,'regression')}</small>`+icon('right',15)
  $('filter').value=$('search').value=''
  page=0
  draw()
  table()
}
function draw(){
  if(!report)return
  const chart=$('chart'),w=chart.clientWidth,h=chart.clientHeight,key=$('metric').value
  const {cases}=report
  $('chart-title').textContent=({score:'Score',ms:'Latency',usd:'Cost'})[key]+(report.trials.length?' by trial':' by test case')
  if(key==='usd' && (report.a.usd===null || report.b.usd===null)){
    chart.textContent='Cost comparison unavailable. One or more traces have no price.'
    return
  }
  const value=x=>key==='score'?x.score:x.trace[key]
  const max=key==='score'?100:Math.max(0.00001,...cases.flatMap(c=>[value(c.a),value(c.b)]))
  const margin=key==='score'?39:64, bottom=h-24, height=bottom-10
  const step=(w-margin)/cases.length, bw=Math.min(22,step*.35)
  const skip=Math.max(1,Math.ceil(26/step))
  const grid=Array.from({length:5},(_,i)=>{
    const y=bottom-i*height/4
    return `<path d="M${margin} ${y}H${w}" stroke="#e5e6ef" stroke-dasharray="${i?'3 3':'none'}"/>
    <text x="${margin-7}" y="${y+4}" text-anchor="end">${fmt[key](i*max/4)}</text>`
  })
  const bars=cases.map((c,i)=>{
    const x=margin+step*(i+.5)
    const bar=(v,offset,color)=>`<rect x="${x+offset}" y="${bottom-height*v/max}" width="${bw}" height="${height*v/max}" rx="${Math.min(bw*.23,3)}" fill="${color}"/>`
    const label=`${c.id} · ${c.title} — ${fmt[key](value(c.a))} → ${fmt[key](value(c.b))}`
    return `<g role="button" aria-label="${esc(label)}" tabindex="${cases.length<=30?'0':'-1'}" data-index="${i}">
      <rect class="hit" x="${x-step/2}" width="${step}" height="${bottom}" fill="transparent"/>
      ${bar(value(c.a),-bw*1.08,'var(--base)')}${bar(value(c.b),bw*.08,'var(--violet)')}
      ${i%skip?'':`<text x="${x}" y="${h-4}" text-anchor="middle">${String(i+1).padStart(2,'0')}</text>`}
      <title>${esc(label)}</title></g>`
  })
  chart.innerHTML=`<svg viewBox="0 0 ${w} ${h}">${grid.join('')}${bars.join('')}</svg>`
}
$('metric').onchange=draw
new ResizeObserver(draw).observe($('chart'))
function table(){
  const query=$('search').value.toLowerCase(),filter=$('filter').value
  const list=report.cases.map((c,i)=>({...c,i})).filter(c=>(!filter||c.status===filter)
    && [c.id,c.title,c.prompt].some(v=>v.toLowerCase().includes(query)))
    .sort((x,y)=>priority.indexOf(x.status)-priority.indexOf(y.status))
  $('count').textContent=list.length
  const start=page*8
  $('rows').innerHTML=list.slice(start,start+8).map(c=>`<tr data-index="${c.i}">
    <td><button><span>${esc(c.id)}</span>${esc(c.title)}</button></td><td>${pct(c.a.score)}</td>
    <td>${pct(c.b.score)}</td><td>${delta(c.a.score,c.b.score)}</td><td>${sec(c.b.trace.ms)}</td>
    <td><span class="outcome ${c.status}">${c.status}</span></td><td>${icon('right',16)}</td></tr>`).join('')
    || '<tr><td colspan="7">No matching cases. Try another search or filter.</td></tr>'
  $('range').textContent=`${list.length?start+1:0}–${Math.min(start+8,list.length)} of ${list.length} cases`
  $('prev').disabled=!page
  $('next').disabled=start+8>=list.length
}
$('prev').onclick=()=>{page--;table()}
$('next').onclick=()=>{page++;table()}
$('filter').onchange=$('search').oninput=()=>{page=0;table()}
function selectStatus(s){
  $('filter').value=s
  $('search').value=''
  page=0
  table()
  $('results').scrollIntoView()
}
$('breakdown').onclick=e=>{
  const btn=e.target.closest('[data-filter]')
  if(btn)selectStatus(btn.dataset.filter)
}
const toolsText=calls=>esc(calls.map(c=>c.name+'('+JSON.stringify(c.args)+')').join('\n')||'No calls')
function inspect(i){
  const c=report.cases[i]
  const column=(r,name,index)=>{
    const system=suite.runs[index].system
    const t=r.trace
    const errors=[t.error,
      r.forbidden.length?'Forbidden phrases · '+r.forbidden.join(', '):null,
      r.conflicts.length?'Conflicting phrases · '+r.conflicts.join(', '):null,
      ...r.mismatches,
      !r.tools?'Tool calls differ from expected':null,
      r.missing.length?'Missing terms · '+r.missing.join(', '):null,
      r.absent.length?'Missing sources · '+r.absent.join(', '):null,
      t.judge<.8?'Judge below 80%':null].filter(Boolean)
    return `<div class="trace"><div class="flex">${esc(name)}<span class="outcome ${r.pass?'good':'bad'}">${pct(r.score)}</span></div>
      ${typeof system==='string'?'<details><summary>System prompt</summary><p>'+esc(system)+'</p></details>':''}
      <small>Reply</small><p>${esc(t.reply)||'Empty reply'}</p>
      <small>Tool calls</small><pre>${toolsText(t.tools)}</pre>
      <small>Retrieved sources</small>${esc(t.sources.join(', ')||'None')}
      <small>Latency and cost</small>${sec(t.ms)} · ${money(t.usd)}
      ${Number.isSafeInteger(t.tokens)?'<small>Total tokens</small>'+t.tokens:''}
      ${t.judge===undefined?'':'<small>Judge</small>'+pct(t.judge*100)}
      <small>Checks</small>${errors.length?errors.map(msg=>`<p>${esc(msg)}</p>`).join(''):'All checks passed'}</div>`
  }
  show(c.id+' · '+c.title,`<span class="outcome ${c.status}">${c.status}</span>
    ${c.critical?'<strong> · Critical</strong>':''}
    <h3>Request</h3><p>${esc(c.prompt)}</p>
    <h3>Expected behavior</h3><pre>${toolsText(c.expected.tools)}</pre>
    ${(c.expected.confirm ?? []).map(({call,arg}) =>
      '<p>Reply must include '+esc(c.expected.tools[call].name+'.'+arg)+' from call '+(call+1)+'</p>').join('')}
    <p>Required terms · ${esc(c.expected.terms.map(term =>
      Object.hasOwn(c.expected.alternatives ?? {},term)
        ? [term,...c.expected.alternatives[term]].join(' or ') : term).join(', '))}</p>
    ${c.expected.forbidden?.length?'<p>Forbidden phrases · '+esc(c.expected.forbidden.join(', '))+'</p>':''}
    <p>Sources · ${esc(c.expected.sources.join(', ')||'None required')}</p>
    <div class="pair">${column(c.a,report.baseline,base)}${column(c.b,report.candidate,candidate)}</div>`,true)
}
$('rows').onclick=$('chart').onclick=e=>{
  const target=e.target.closest('[data-index]')
  if(target)inspect(Number(target.dataset.index))
}
$('chart').onkeydown=e=>{
  if(['Enter',' '].includes(e.key)){e.preventDefault();$('chart').onclick(e)}
}
function run(data,left,right,policy,save=true){
  report=compare(data,left,right,policy)
  suite=data
  base=left
  candidate=right
  if(save){
    history.unshift({data,left,right,policy:report.policy,ready:report.ready,date:new Date()})
    if(history.length>12)history.pop()
  }
  modal.close()
  render()
  window.scrollTo(0,0)
}
function configure(data=suite,left=base,right=candidate){
  const options=selected=>data.runs.map(({name},i)=>`<option value="${i}" ${selected===i?'selected':''}>${esc(name)}</option>`).join('')
  show('Run evaluation',`<p>Compare recorded agent traces against the same test cases. No model calls or uploads.</p>
    <form id="setup">
    <h3>${esc(data.name)} · ${data.cases.length} cases</h3>
    <div class="pair"><label>Baseline<select id="left">${options(left)}</select></label>
    <label>Candidate<select id="right">${options(right)}</select></label></div>
    <h3>Release rules</h3>
    <div class="pair"><label>Minimum pass rate (%)<input id="min" type="number" min="0" max="100" step="any" required value="${report.policy.minPass}"></label>
    <label>Allowed regressions<input id="max" type="number" min="0" step="1" required value="${report.policy.maxRegressions}"></label></div>
    <h3>Use your own traces</h3>
    <label>Import a suite (.json, up to 2 MB)<input id="file" type="file" accept=".json,application/json"></label>
    <p class="error" role="alert" id="error"></p>
    <div class="actions"><button type="button" class="btn" id="sample">${data===demo?'Download sample':'Use demo data'}</button>
    <button class="btn primary">${icon('play')}Run evaluation</button></div></form>`)
  $('sample').onclick=()=>data===demo?saveFile(demo,'sample'):configure(demo,0,1)
  $('file').onchange=async e=>{
    const file=e.target.files[0]
    if(!file)return
    const form=$('setup')
    try{
      if(file.size>2000000)throw Error('Choose a file smaller than 2 MB.')
      const imported=validate(JSON.parse(await file.text()))
      if(form.isConnected && modal.open)configure(imported,0,1)
    }catch(err){
      if(form.isConnected){
        $('error').textContent='Import failed. '+err.message
        e.target.value=''
      }
    }
  }
  $('setup').onsubmit=e=>{
    e.preventDefault()
    try{
      run(data,+$('left').value,+$('right').value,{minPass:+$('min').value,maxRegressions:+$('max').value})
      note('Evaluation complete · '+report.b.passed+' of '+report.cases.length+' passed')
    }catch(err){$('error').textContent=err.message}
  }
}
$('new').onclick=$('policy').onclick=()=>configure()
$('gate').onclick=()=>{
  const {b,policy,regressions}=report
  show('Release checks',`<div class="block"><p>Pass rate · ${pct(b.passRate)} (minimum ${policy.minPass}%)</p>
    <p>Regressions · ${regressions} (${policy.maxRegressions} allowed)</p>
    <p>Critical failures · ${report.criticalFailures.length} (none allowed)</p></div>
    ${report.trials.length?'<h3>Repeated trials</h3>'+report.trials.map(g=>'<p>'+esc(g.id)+' · '+g.baseline+'/'+g.total+' → '+g.candidate+'/'+g.total+' passed</p>').join(''):''}
    <h3>${report.ready?'Ready under these rules':'Release blocked'}</h3>
    <p>Any failed critical case blocks release. A regression is a case that passed on the baseline and failed on the candidate. Fixes elsewhere don’t cancel it out.</p>
    <div class="actions"><button id="rules" class="btn">Edit rules</button><button id="review" class="btn primary">${regressions?'Inspect regressions':'View cases'}</button></div>`)
  $('rules').onclick=()=>configure()
  $('review').onclick=()=>{modal.close();selectStatus(regressions?'Regression':'')}
}
$('history').onclick=()=>{
  show('Run history','<p>Up to 12 comparisons in this tab. Reloading clears your history.</p>'+history.map((r,i)=>`<div class="block history">
  <div class="flex"><span class="muted">${esc(r.data.name)} · ${r.date.toLocaleTimeString()}</span><span class="outcome ${r.ready?'good':'bad'}">${r.ready?'Ready':'Blocked'}</span></div>
  <button data-run="${i}">${esc(r.data.runs[r.left].name)} → ${esc(r.data.runs[r.right].name)} ${icon('right')}</button></div>`).join(''))
  for(const btn of $('content').querySelectorAll('[data-run]'))btn.onclick=()=>{
    const r=history[btn.dataset.run]
    run(r.data,r.left,r.right,r.policy,false)
  }
}
$('overview').onclick=()=>{selectStatus('');window.scrollTo(0,0)}
function saveFile(data,name){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  link.download='tracebench-'+name+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}
$('download').onclick=()=>{
  show('Export JSON','<p>Reports include scores and full traces. Suites contain all runs and can be imported again. Keep private data on your device.</p><div class="actions"><button id="suite" class="btn">Save suite</button><button class="btn primary" id="report">Save report</button></div>')
  $('suite').onclick=()=>{saveFile(suite,'suite');modal.close()}
  $('report').onclick=()=>{saveFile(report,'report');modal.close()}
}
$('guide').onclick=()=>show('How to read a run',`<p>Start with the synthetic demo. Open “Remove a guest” to see a correct-looking reply paired with the wrong workspace ID. Run v1.2 against v1.1 to try a fix.</p>
  <h3>Did the reply match the call?</h3>
  <p>The tool muted alerts for 14 minutes. The reply said 40. Open the first case in this synthetic example to see why the tool passes and the reply fails.</p>
  <button id="consistency" class="btn">Compare replies and calls</button>
  <h3>Real model run</h3>
  <p>Qwen3 1.7B ran three support tasks three times per prompt on a local CPU. Inspect the saved replies and tool calls. The tools use fictional workspaces.</p>
  <button id="replay" class="btn">Replay the original run</button>
  <p>How well do the same prompts handle new requests? Try eight different tasks, including a corrected duration and a quoted instruction. Each prompt got one attempt per task.</p>
  <button id="holdout" class="btn">Replay the holdout</button>
  <h3>How scoring works</h3>
  <p>Each case averages required phrase coverage, exact tool calls and source recall. Cases without required sources skip recall. An optional judge adds a fourth check.</p>
  <p>Terms match whole words, so “130 days” fails a check for “30 days”. Forbidden phrases, direct negations and conflicting durations give the reply zero credit. These checks can still miss incorrect answers. Inspect the trace before shipping.</p>
  <p>Passing requires all deterministic checks and a judge score of at least 80% when included. Score and pass rate changes use percentage points (pp). Latency and cost changes are relative.</p>
  <h3>Current candidate</h3>
  <p>Phrase coverage · ${pct(report.b.response)}<br>Exact tools · ${pct(report.b.tools)}<br>Source recall · ${report.b.recall===null?'N/A':pct(report.b.recall)}<br>95th percentile latency · ${sec(report.b.p95)}</p>
  <h3>Try your own data</h3><p>Run <code>npm run eval:offline</code> in a clone or try a model with <code>npm run eval:local</code>. Import the saved JSON under Run evaluation. The browser evaluates data locally. Costs and latencies come from the file.</p>
  <div class="actions"><button id="example" class="btn">Download sample</button><a class="btn" href="https://github.com/leonsh10/tracebench#readme" target="_blank" rel="noopener">Read the docs ↗</a></div>`)
$('content').addEventListener('click',e=>{
  if(e.target.id==='example')saveFile(demo,'sample')
  if(e.target.id==='replay')replay('qwen3')
  if(e.target.id==='holdout')replay('holdout')
  if(e.target.id==='consistency')replay('consistency')
})
async function replay(key){
  const path=replays.get(key)
  try {
    // Fetch only bundled examples. Imported traces stay in this tab.
    if(!recordings.has(key)){
      const response=await fetch(path,{
        mode:'same-origin',credentials:'omit',redirect:'error'
      })
      if(!response.ok)throw new Error('Replay unavailable')
      recordings.set(key,validate(await response.json()))
    }
    run(recordings.get(key),0,1)
  } catch {
    if(!report)run(demo,0,1)
    show('Replay unavailable','<p>Download the recorded suite, then choose Run evaluation to import it.</p><a class="btn" href="'+path+'" download>Download suite</a>')
  }
}
const requested=new URLSearchParams(location.search).get('run')
if(replays.has(requested))replay(requested)
else run(demo,0,1)
