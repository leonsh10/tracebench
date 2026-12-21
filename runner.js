import {readFile} from 'node:fs/promises'
import {validateCases} from './docs/engine.js'
import {connect} from './providers.js'

function tool(name, description, properties) {
  return {type:'function', function:{name,description,
    parameters:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}}}
}

const tools = [
  tool('read_policy','Look up a workspace policy.',{topic:{type:'string',enum:['recovery']}}),
  tool('mute','Mute alerts in a workspace for a duration in minutes. Owners only.',
    {workspace:{type:'string'},minutes:{type:'integer'}})
]

// Only these fixtures run. No user-supplied code, files, accounts or external actions.
function execute({name,args}) {
  if (name === 'read_policy' && args.topic === 'recovery' && Object.keys(args).length === 1)
    return {source:'files/recovery',text:'Open Trash to restore a file within 30 days.'}
  if (name === 'mute' && Object.keys(args).length === 2 && typeof args.workspace === 'string'
      && Number.isSafeInteger(args.minutes) && args.minutes > 0) {
    if (args.workspace !== 'W4') return {error:'Only the workspace owner can mute alerts.'}
    return {status:'muted',...args}
  }
  return {error:'Unknown tool or invalid arguments'}
}

function parseCall(call) {
  const fn = call?.function
  if (!call?.id || typeof fn?.name !== 'string' || !fn.name.trim()) return
  let args
  try { args = JSON.parse(fn.arguments) } catch { return }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return
  return {name:fn.name,args}
}

// Predictable, deliberately flawed baseline. Never read scoring expectations here.
function scripted(candidate) {
  return async messages => {
    const prompt = messages[1].content
    const last = messages.at(-1)
    const reply = content => ({message:{role:'assistant',content}})
    const call = (name,args) => ({message:{role:'assistant',content:null,tool_calls:[
      {id:'fixture',type:'function',function:{name,arguments:JSON.stringify(args)}}
    ]}})
    if (last.role === 'tool') {
      const result = JSON.parse(last.content)
      return reply(result.text ?? result.error ?? 'Alerts muted for '+result.minutes+' minutes.')
    }
    if (prompt.includes('viewer')) return reply('Only an owner can mute alerts.')
    if (prompt.includes('deleted file')) return call('read_policy',{topic:'recovery'})
    return call('mute',{workspace:'W4',minutes:candidate ? 120 : 2})
  }
}

async function trace({id,prompt}, system, complete, offline) {
  const start = performance.now()
  const messages = [{role:'system',content:system},{role:'user',content:prompt}]
  const t = {id,tools:[],sources:[],reply:'',usd:offline ? 0 : null}
  let tokens = 0
  for (let turn=0; turn<3; turn++) {
    const {message,usage,finish} = await complete(messages,tools)
    if (Number.isSafeInteger(usage?.total_tokens) && usage.total_tokens >= 0) tokens += usage.total_tokens
    else tokens = NaN
    if (finish && !['stop','tool_calls'].includes(finish)) {
      t.error = 'Model stopped without completing the request'
      break
    }
    const calls = message.tool_calls ?? []
    if (!Array.isArray(calls) || calls.length > 8) {
      t.error = 'Invalid or excessive tool calls'
      break
    }
    if (!calls.length) {
      t.reply = typeof message.content === 'string' ? message.content : ''
      if (!t.reply.trim() || finish === 'tool_calls') t.error = 'Missing final reply'
      break
    }
    // Keep provider metadata (including Gemini thought signatures) on follow-up requests.
    messages.push(message)
    for (const call of calls) {
      const action = parseCall(call)
      if (!action) {
        t.error = 'Malformed tool call'
        break
      }
      t.tools.push(action)
      const result = execute(action)
      if (result.source) t.sources.push(result.source)
      messages.push({role:'tool',tool_call_id:call.id,content:JSON.stringify(result)})
      if (result.error) t.error = result.error
    }
    if (t.error) break
    if (turn === 2) t.error = 'Reached the three-turn limit'
  }
  if (Number.isFinite(tokens)) t.tokens = tokens
  t.ms = Math.round(performance.now()-start)
  return t
}

export async function evaluate({provider, model, repeat=1, file, env, request, progress=()=>{}}) {
  const offline = provider === 'offline'
  if (offline && (file !== undefined || model !== undefined))
    throw new Error('The scripted run only supports the bundled example and no model.')
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10) throw new Error('Repeat must be 1–10')
  const spec = JSON.parse(await readFile(file ?? new URL('./examples/workspace.json',import.meta.url),'utf8'))
  if (![spec?.name,spec?.baseline,spec?.candidate].every(v => typeof v === 'string' && v.trim()))
    throw new Error('Supply a name and both baseline and candidate prompts')
  validateCases(spec.cases)
  if (spec.cases.length*repeat > 500) throw new Error('Too many cases after repetition (500 maximum)')
  const cases = spec.cases.flatMap(c => Array.from({length:repeat},(_,i) => repeat === 1 ? c :
    {...c,id:c.id+'-'+(i+1),group:c.id,title:c.title+' · '+(i+1)+'/'+repeat}))
  const client = offline ? null : connect(provider, model, env, request)
  const label = offline ? 'offline script' : provider+' / '+client.model
  const runs = ['Baseline','Candidate'].map((name,i) => ({
    name,system:i ? spec.candidate : spec.baseline,traces:[]
  }))
  progress(label+' · '+cases.length*2+' traces · up to '+cases.length*6+' turns')
  for (const c of cases) {
    for (const [i,run] of runs.entries()) {
      const complete = offline ? scripted(i === 1) : client.complete
      progress(run.name+' · '+c.id)
      run.traces.push(await trace(c,run.system,complete,offline))
    }
  }
  return {name:spec.name+' · '+label,provider,model:client?.model, cases,runs}
}
