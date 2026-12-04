import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config(process.env.FLOWR_ENV_PATH ? {path: process.env.FLOWR_ENV_PATH} : undefined);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

interface IncomingAttachment { name: string; mimeType: string; data: string; kind: 'image' | 'text' }
interface IncomingMessage { role: 'user' | 'model'; text: string; attachments?: IncomingAttachment[] }
type ApiMessage = {role: 'system' | 'user' | 'assistant'; content: string | Array<Record<string, unknown>>};

function config() {
  return {
    url: (process.env.FLOWR_API_URL || '').trim().replace(/\/+$/, ''),
    key: (process.env.FLOWR_API_KEY || '').trim(),
    model: (process.env.FLOWR_MODEL_ID || '').trim(),
  };
}
function endpoint(url: string) {
  if (!url) throw new Error('Set your model API URL in Flowr connection settings.');
  return url.endsWith('/chat/completions') ? url : url + (url.endsWith('/v1') ? '/chat/completions' : '/v1/chat/completions');
}
function headers(key: string) {
  return {'Content-Type': 'application/json', ...(key ? {Authorization: `Bearer ${key}`} : {})};
}
function toApiMessages(messages: IncomingMessage[], systemInstruction?: string): ApiMessage[] {
  const out: ApiMessage[] = [];
  if (systemInstruction?.trim()) out.push({role:'system',content:systemInstruction.trim()});
  for (const msg of messages) {
    const parts: Array<Record<string, unknown>> = [];
    if (msg.text?.trim()) parts.push({type:'text',text:msg.text});
    for (const a of msg.attachments || []) {
      if (!a.data) continue;
      if (a.kind === 'image' && a.mimeType.startsWith('image/')) {
        parts.push({type:'image_url',image_url:{url:`data:${a.mimeType};base64,${a.data}`}});
      } else if (a.kind === 'text') {
        parts.push({type:'text',text:`Attached file (${a.name}):\n${a.data}`});
      }
    }
    if (!parts.length) parts.push({type:'text',text:' '});
    out.push({role:msg.role === 'model' ? 'assistant' : 'user',content:parts.length === 1 && parts[0].type === 'text' ? String(parts[0].text) : parts});
  }
  return out;
}
async function callModel(messages: ApiMessage[], opts: {stream?: boolean; signal?: AbortSignal; temperature?: number} = {}) {
  const c = config();
  if (!c.url || !c.model) throw new Error('Model API is not configured. Open Flowr connection settings and enter the API URL, key, and model ID.');
  const response = await fetch(endpoint(c.url), {
    method:'POST', headers:headers(c.key), signal:opts.signal,
    body:JSON.stringify({model:c.model,messages,stream:Boolean(opts.stream),temperature:opts.temperature ?? 0.7}),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0,1000);
    throw new Error(`Model API returned ${response.status}: ${detail || response.statusText}`);
  }
  return response;
}
function sendError(res: express.Response, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const status = /401|403|unauthorized|forbidden/i.test(msg) ? 401 : /429|rate.?limit|quota/i.test(msg) ? 429 : /404|not found/i.test(msg) ? 404 : 502;
  res.status(status).json({error:msg});
}

async function startServer() {
  const app = express();
  app.use(express.json({limit:'25mb'}));
  app.get('/api/health', (_req,res) => {
    const c=config();
    res.json({ok:true,provider:'custom-openai-compatible',configured:Boolean(c.url && c.model),model:c.model || null});
  });
  app.post('/api/test-connection', async (_req,res) => {
    try {
      const response=await callModel([{role:'user',content:'Reply with exactly: Flowr connection successful.'}],{temperature:0});
      const data=await response.json() as any;
      res.json({ok:true,model:data?.model || config().model,reply:data?.choices?.[0]?.message?.content ?? ''});
    } catch(err) { sendError(res,err); }
  });
  app.post('/api/chat', async (req,res) => {
    const {messages,systemInstruction}=req.body as {messages?:IncomingMessage[];systemInstruction?:string};
    if (!Array.isArray(messages) || !messages.length) {res.status(400).json({error:'Messages array is required.'});return;}
    res.setHeader('Content-Type','text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control','no-cache, no-transform');
    res.setHeader('Connection','keep-alive');
    res.setHeader('X-Accel-Buffering','no');
    res.flushHeaders?.();
    const controller=new AbortController();
    let closed=false;
    res.on('close',()=>{if(!res.writableEnded){closed=true;controller.abort();}});
    const emit=(payload:Record<string,unknown>)=>{if(!closed && !res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);};
    try {
      const upstream=await callModel(toApiMessages(messages,systemInstruction),{stream:true,signal:controller.signal});
      if (!upstream.body) throw new Error('The model API did not return a response stream.');
      const reader=upstream.body.getReader();
      const decoder=new TextDecoder();
      let buffer='';
      while(!closed) {
        const {done,value}=await reader.read();
        if(done) break;
        buffer+=decoder.decode(value,{stream:true});
        const lines=buffer.split('\n');
        buffer=lines.pop() || '';
        for(const line of lines) {
          const trimmed=line.trim();
          if(!trimmed.startsWith('data:')) continue;
          const raw=trimmed.slice(5).trim();
          if(raw==='[DONE]') continue;
          try {
            const parsed=JSON.parse(raw);
            const delta=parsed?.choices?.[0]?.delta?.content;
            if(typeof delta==='string' && delta) emit({type:'delta',text:delta});
            else if(Array.isArray(delta)) for(const part of delta) if(part?.type==='text' && part.text) emit({type:'delta',text:part.text});
          } catch { /* ignore non-JSON SSE lines */ }
        }
      }
      if(!closed) emit({type:'done'});
    } catch(err) {
      if(!closed && !(err instanceof Error && err.name==='AbortError')) emit({type:'error',message:err instanceof Error?err.message:String(err)});
    } finally {if(!res.writableEnded) res.end();}
  });
  app.post('/api/title', async (req,res) => {
    const prompt=String(req.body?.prompt || '').trim();
    if(!prompt){res.status(400).json({error:'Prompt is required.'});return;}
    try {
      const response=await callModel([{role:'user',content:`Create a concise 3 to 5 word title for this chat. Return only the title.\n\n${prompt.slice(0,600)}`}],{temperature:0.3});
      const data=await response.json() as any;
      const title=String(data?.choices?.[0]?.message?.content || '').replace(/^[\"']|[\"']$/g,'').trim();
      res.json({title:title || 'New Conversation'});
    } catch(err){res.json({title:'New Conversation'});}
  });
  app.post('/api/suggestions', async (req,res) => {
    const user=String(req.body?.lastUserText || '').slice(0,400);
    const assistant=String(req.body?.lastModelText || '').slice(0,900);
    if(!assistant.trim()){res.json({suggestions:[]});return;}
    try {
      const response=await callModel([{role:'user',content:`Suggest 3 short follow-up prompts (under 9 words each) for this turn. Return only a JSON array of strings.\nUser: ${user}\nAssistant: ${assistant}`}],{temperature:0.4});
      const data=await response.json() as any;
      const raw=String(data?.choices?.[0]?.message?.content || '[]').replace(/^```(?:json)?\s*|\s*```$/g,'');
      const parsed=JSON.parse(raw);
      res.json({suggestions:Array.isArray(parsed)?parsed.filter((s:any)=>typeof s==='string').slice(0,3):[]});
    } catch {res.json({suggestions:[]});}
  });
  if(process.env.NODE_ENV!=='production'){
    const {createServer:createViteServer}=await import('vite');
    const vite=await createViteServer({server:{middlewareMode:true},appType:'spa'});
    app.use(vite.middlewares);
  } else {
    const distPath=process.env.FLOWR_DIST_DIR || path.resolve(__dirname,'dist');
    app.use(express.static(distPath));
    app.get('*',(_req,res)=>res.sendFile(path.join(distPath,'index.html')));
  }
  app.listen(PORT,'127.0.0.1',()=>console.log(`Flowr server listening on ${PORT}`));
}
startServer();
