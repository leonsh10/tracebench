// Both the dashboard and the CLI use this module. No browser or Node dependencies.
export const defaultPolicy = { minPass: 80, maxRegressions: 0 }

function check(ok, message) {
  if (!ok) throw new TypeError(message)
}
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = v => typeof v === 'string' && v.trim().length > 0
const list = v => Array.isArray(v) && v.every(text)
const number = v => Number.isFinite(v) && v >= 0
const calls = v => Array.isArray(v) && v.every(c => record(c) && text(c.name) && record(c.args))
const unique = arr => new Set(arr).size === arr.length
const scalar = value => text(value) || Number.isSafeInteger(value)
const normalize = value => value.toLowerCase().replaceAll('’',"'").replace(/\s+/g,' ').trim()

export function validateCases(cases) {
  check(Array.isArray(cases) && cases.length > 0 && cases.length <= 500,
    'A suite needs 1–500 test cases')
  const ids = new Set()
  for (const c of cases) {
    check(record(c) && text(c.id) && !ids.has(c.id), 'Every case needs a unique string ID')
    ids.add(c.id)
    check(text(c.title) && text(c.prompt), c.id + ': missing title or prompt')
    check(c.critical === undefined || typeof c.critical === 'boolean', c.id + ': invalid critical flag')
    check(c.group === undefined || text(c.group), c.id + ': invalid trial group')
    const e = c.expected
    check(record(e) && list(e.terms) && e.terms.length && unique(e.terms.map(normalize))
      && (e.forbidden === undefined || list(e.forbidden))
      && calls(e.tools) && list(e.sources) && unique(e.sources), c.id + ': invalid expected checks')
    if (e.confirm !== undefined) {
      check(Array.isArray(e.confirm) && e.confirm.every(rule =>
        record(rule) && Number.isInteger(rule.call) && rule.call >= 0 && rule.call < e.tools.length &&
        text(rule.arg) && Object.hasOwn(e.tools[rule.call].args,rule.arg) &&
        scalar(e.tools[rule.call].args[rule.arg])), c.id + ': invalid confirmation rule')
    }
    if (e.alternatives !== undefined) {
      check(record(e.alternatives) && Object.entries(e.alternatives).every(([term,variants]) =>
        e.terms.includes(term) && list(variants) && variants.length &&
        unique([term,...variants].map(normalize))), c.id + ': invalid term alternatives')
    }
  }
  return ids
}

export function validate(suite) {
  check(record(suite) && text(suite.name), 'Missing suite name')
  const ids = validateCases(suite.cases)
  check(Array.isArray(suite.runs) && suite.runs.length >= 2 && suite.runs.length <= 12,
    'Supply between two and twelve runs')
  const names = new Set()
  for (const r of suite.runs) {
    check(record(r) && text(r.name) && !names.has(r.name), 'Run names must be unique')
    names.add(r.name)
    check(Array.isArray(r.traces) && r.traces.length === ids.size, r.name + ': missing or extra traces')
    const seen = new Set()
    for (const t of r.traces) {
      check(record(t) && ids.has(t.id) && !seen.has(t.id), r.name + ': duplicate or unknown trace ID')
      seen.add(t.id)
      check(typeof t.reply === 'string' && calls(t.tools) && list(t.sources)
        && number(t.ms) && (t.usd === null || number(t.usd)), t.id + ': invalid trace, latency or cost')
      check(t.error === undefined || text(t.error), t.id + ': invalid trace error')
      if (t.judge !== undefined) check(number(t.judge) && t.judge <= 1, t.id + ': judge must be 0–1')
    }
  }
  const graded = suite.runs.flatMap(r => r.traces.map(t => t.judge !== undefined))
  check(graded.every(Boolean) || graded.every(x => !x), 'Judge all traces or none')
  return suite
}

// Compare JSON arguments structurally. Order matters for arrays and calls, never for object keys.
function equal(a, b) {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object'
    || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && equal(a[k],b[k]))
}

// Literal phrases, including punctuation such as "+" and "." in addresses.
// Test only the edges that touch a word, so a sentence-ending period is fine.
const startsWord = /^[\p{L}\p{M}\p{N}_]/u
const endsWord = /[\p{L}\p{M}\p{N}_]$/u
function containsPhrase(reply, term) {
  const phrase = normalize(term)
  const first = startsWord.test(phrase)
  const last = endsWord.test(phrase)
  for (let i = reply.indexOf(phrase); i !== -1; i = reply.indexOf(phrase,i+1)) {
    const end = i + phrase.length
    const before = reply.slice(Math.max(0,i-2),i)
    if (first && endsWord.test(before)) continue
    if (last && startsWord.test(reply.slice(end,end+2))) continue
    if (/^\d/.test(phrase) && /(?:\d[.,]|[.−+-])$/.test(before)) continue
    if (/\d$/.test(phrase) && /^[.,]\d/.test(reply.slice(end,end+2))) continue
    return true
  }
  return false
}

// Conservative checks, not semantic entailment. If the case expects one
// duration, a second, incompatible duration in the same unit needs review.
function findConflicts(reply, terms) {
  const conflicts = new Set()
  const durations = new Map()
  for (const term of terms) {
    const phrase = normalize(term)
    const duration = /^(\d+) (minutes?|hours?|days?|weeks?|months?|years?)$/.exec(phrase)
    if (duration) {
      const unit = duration[2].replace(/s$/,'')
      if (!durations.has(unit)) durations.set(unit,new Set())
      durations.get(unit).add(duration[1])
    }
    if (!containsPhrase(reply,phrase)) continue
    for (const prefix of ['not ', 'never ', 'no longer ', "isn't ", "wasn't ", "can't ", 'cannot ']) {
      if (containsPhrase(reply,prefix+phrase)) conflicts.add(prefix+phrase)
    }
  }
  if (durations.size) {
    for (const match of reply.matchAll(/(?<![\p{L}\p{N}_])([-+−]?\d+(?:[.,]\d+)?) (minutes?|hours?|days?|weeks?|months?|years?)\b/gu)) {
      const allowed = durations.get(match[2].replace(/s$/,''))
      if (allowed && !allowed.has(match[1])) conflicts.add(match[1]+' '+match[2])
    }
  }
  return [...conflicts]
}

// Convert a small, explicit set of English durations to the mute tool's unit.
// Keep the original match for diagnostics. "2 hours (120 minutes)" is valid.
const units = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const quantity = [
  String.raw`[-+−]?(?:\d+(?:\.\d+)?|\.\d+)`,
  `(?:${tens.join('|')})(?:[ -](?:${units.slice(1,10).join('|')}))?`,
  ...units, 'an?(?= )'
].join('|')
const minuteUnit = '(?:minutes?|mins?|m)'
const duration = new RegExp(
  String.raw`(?<![\p{L}\p{N}_.])(${quantity})[ -]?(?:` +
  String.raw`(hours?|hrs?|h)\b(?:,? (?:and )?(${quantity})[ -]?${minuteUnit})?|${minuteUnit})\b`, 'gu')

function amount(token) {
  if (token === 'a' || token === 'an') return 1
  const [first,last] = token.split(/[ -]/)
  if (tens.includes(first)) return (tens.indexOf(first)+2)*10 + (last ? units.indexOf(last) : 0)
  if (units.includes(first)) return units.indexOf(first)
  return Number(token.replace('−','-'))
}

function replyMismatches(expected, calls, reply) {
  const problems = new Set()
  for (const {call,arg} of expected.confirm ?? []) {
    const actual = calls[call]
    const name = expected.tools[call].name
    if (actual?.name !== name || !Object.hasOwn(actual.args,arg) || !scalar(actual.args[arg])) {
      problems.add('Cannot verify '+name+'.'+arg+' at call '+(call+1))
    } else if (!containsPhrase(reply,String(actual.args[arg]))) {
      problems.add('Missing confirmation of '+name+'.'+arg+' = '+actual.args[arg])
    }
  }

  // A single mute can be paired with other tools, such as a policy lookup.
  // Don't guess which duration belongs to which action in a multi-mute trace.
  const mutes = calls.filter(c => c.name === 'mute')
  if (mutes.length === 1) {
    const {workspace,minutes} = mutes[0].args
    if (text(workspace) && /^w\d+$/i.test(workspace)) {
      for (const [id] of reply.matchAll(/\bw\d+\b/g)) {
        if (id !== normalize(workspace)) problems.add('Reply says '+id.toUpperCase()+', mute used '+workspace)
      }
    }
    if (Number.isSafeInteger(minutes) && minutes > 0) {
      const plain = reply.replace(/[*_`]/g,'').replace(/\b(?:an|one|1) hour and a half\b/g,'1.5 hours')
      for (const [phrase,value,hours,extra] of plain.matchAll(duration)) {
        const total = amount(value)*(hours ? 60 : 1) + (extra ? amount(extra) : 0)
        if (Math.abs(total-minutes) > 1e-8) problems.add('Reply says '+phrase+', mute used '+minutes+' minutes')
      }
    }
  }
  return [...problems]
}

const mean = xs => xs.reduce((n,x) => n+x,0)/xs.length
function score(c, t) {
  const e = c.expected
  const reply = normalize(t.reply)
  const variants = term => e.alternatives && Object.hasOwn(e.alternatives,term)
    ? [term,...e.alternatives[term]] : [term]
  const missing = e.terms.filter(x => !variants(x).some(term => containsPhrase(reply,term)))
  const forbidden = (e.forbidden ?? []).filter(x => containsPhrase(reply,x))
  const conflicts = findConflicts(reply,e.terms.flatMap(variants))
  const mismatches = replyMismatches(e,t.tools,reply)
  const absent = e.sources.filter(x => !t.sources.includes(x))
  const tools = equal(e.tools, t.tools)
  const response = forbidden.length || conflicts.length || mismatches.length || t.error
    ? 0 : 1 - missing.length / e.terms.length
  const recall = e.sources.length ? 1 - absent.length / e.sources.length : null
  const values = [response, Number(tools)]
  if (recall !== null) values.push(recall)
  if (t.judge !== undefined) values.push(t.judge)
  const pass = response === 1 && !absent.length && tools && (t.judge ?? 1) >= 0.8
  return { trace:t, pass, response, tools, recall, missing, forbidden, conflicts, mismatches, absent, score:100*mean(values) }
}

function summarize(rows) {
  const latencies = rows.map(x => x.trace.ms).sort((a,b) => a-b)
  const withSources = rows.filter(x => x.recall !== null)
  const passed = rows.filter(x => x.pass).length
  return {
    passed, passRate:100*passed/rows.length, score:mean(rows.map(x => x.score)),
    response:100*mean(rows.map(x => x.response)), tools:100*mean(rows.map(x => Number(x.tools))),
    recall:withSources.length ? 100*mean(withSources.map(x => x.recall)) : null,
    p95:latencies[Math.ceil(rows.length*0.95)-1], ms:mean(latencies),
    usd:rows.some(x => x.trace.usd === null) ? null : rows.reduce((n,x) => n+x.trace.usd,0)
  }
}

export function compare(suite, base=0, candidate=1, policy={}) {
  validate(suite)
  const {minPass,maxRegressions} = {...defaultPolicy,...policy}
  check(number(minPass) && minPass <= 100 && Number.isSafeInteger(maxRegressions)
    && maxRegressions >= 0, 'Invalid release thresholds')
  check([base,candidate].every(i => Number.isInteger(i) && suite.runs[i]) && base !== candidate,
    'Choose two different runs')
  const [left,right] = [base,candidate].map(i => new Map(suite.runs[i].traces.map(t => [t.id,t])))
  const cases = suite.cases.map(c => {
    const a = score(c,left.get(c.id)), b = score(c,right.get(c.id))
    const status = b.pass ? (a.pass ? 'Passed':'Fixed') : (a.pass ? 'Regression':'Failed')
    return {...c, a, b, status}
  })
  const a = summarize(cases.map(x => x.a)), b = summarize(cases.map(x => x.b))
  const regressions = cases.filter(x => x.status === 'Regression').length
  const fixed = cases.filter(x => x.status === 'Fixed').length
  const criticalFailures = cases.filter(c => c.critical && !c.b.pass).map(c => c.id)
  const groups = new Map()
  for (const c of cases) {
    if (!c.group) continue
    if (!groups.has(c.group)) groups.set(c.group,{id:c.group,total:0,baseline:0,candidate:0})
    const group = groups.get(c.group)
    group.total++
    if (c.a.pass) group.baseline++
    if (c.b.pass) group.candidate++
  }
  const trials = [...groups.values()].filter(g => g.total > 1)
  const ready = !criticalFailures.length && b.passRate >= minPass && regressions <= maxRegressions
  return {baseline:suite.runs[base].name, candidate:suite.runs[candidate].name,
    a,b,regressions,fixed,criticalFailures,trials,ready,policy:{minPass,maxRegressions},cases}
}

// Supply your own async judge. Re-score both sides using identical criteria.
export async function judgeSuite(suite, judge) {
  validate(suite)
  const copy = structuredClone(suite)
  const cases = new Map(copy.cases.map(c => [c.id,c]))
  for (const run of copy.runs) {
    for (const t of run.traces) {
      const c = cases.get(t.id)
      t.judge = await judge({prompt:c.prompt, expected:c.expected, reply:t.reply})
      check(number(t.judge) && t.judge <= 1, t.id + ': invalid judge score')
    }
  }
  return copy
}
