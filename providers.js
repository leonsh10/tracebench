// A single Chat Completions transport. Provider URLs never come from a suite.
export const providers = {
  local: {url:'http://127.0.0.1:11434/v1/chat/completions', model:'qwen3:4b'},
  openai: {url:'https://api.openai.com/v1/chat/completions', key:'OPENAI_API_KEY', model:'gpt-4.1-mini'},
  anthropic: {url:'https://api.anthropic.com/v1/chat/completions', key:'ANTHROPIC_API_KEY', model:'claude-haiku-4-5'},
  gemini: {url:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key:'GEMINI_API_KEY', model:'gemini-3.6-flash'}
}

export function connect(provider, model, env=process.env, request=fetch) {
  if (!Object.hasOwn(providers,provider)) throw new Error('Unknown provider. Choose local, openai, anthropic or gemini.')
  const config = providers[provider]
  model ??= config.model
  if (!model.trim()) throw new Error('Supply a model name')
  if (provider === 'local' && /cloud/i.test(model)) throw new Error('Choose a local Ollama model for eval:local')
  const headers = {'Content-Type':'application/json'}
  if (config.key) {
    const key = env[config.key]?.trim()
    if (!key) throw new Error('Set '+config.key+' in your shell or try npm run eval:offline without a key.')
    headers.Authorization = 'Bearer '+key
  }

  async function complete(messages, tools) {
    let response
    try {
      response = await request(config.url, {
        method:'POST', headers, redirect:'error', signal:AbortSignal.timeout(120000),
        body:JSON.stringify({model, messages, tools, stream:false, max_tokens:2048})
      })
    } catch (error) {
      if (error.name === 'TimeoutError') throw new Error(provider+' timed out after 120 seconds')
      throw new Error(provider === 'local'
        ? 'Cannot reach Ollama at 127.0.0.1:11434. Start Ollama and run ollama pull '+model+'.'
        : 'Could not connect to '+provider+'. Check your network.')
    }
    // Provider errors may contain credentials or prompt data. Never echo their bodies.
    if (!response.ok) {
      const hints = {401:'Check your API key.',403:'Check model access.',429:'Check your quota or try later.',
        404:provider === 'local' ? 'Run ollama pull '+model : 'Check the model name.'}
      throw new Error(provider+' returned HTTP '+response.status+'. '+(hints[response.status] ?? 'Check model and tool support.'))
    }
    let data
    try { data = await response.json() }
    catch { throw new Error(provider+' returned invalid JSON') }
    const choice = data?.choices?.[0]
    if (choice?.message?.role !== 'assistant') throw new Error(provider+' returned no assistant message')
    return {message:choice.message, usage:data.usage, finish:choice.finish_reason}
  }
  return {model,complete}
}
