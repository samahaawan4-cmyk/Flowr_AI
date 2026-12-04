import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config(process.env.FLOWR_ENV_PATH ? {path: process.env.FLOWR_ENV_PATH} : undefined);
const __filename=fileURLToPath(import.meta.url);
const __dirname=path.dirname(__filename);
const PORT=Number(process.env.PORT)||3000;

interface Attachment {name:string;mimeType:string;data:string;kind:'image'|'text'}
interface ChatMessage {role:'user'|'model';text:string;attachments?:Attachment[]}
function settings(){return {url:(process.env.FLOWR_API_URL||'').trim().replace(/\/+$/,''),key:(process.env.FLOWR_API_KEY||'').trim()};}
function chatUrl(url:string){if(!url)throw new Error('Enter your permanent Cloudflare Worker gateway URL in Flowr settings.');return url.endsWith('/chat')?url:url+'/chat';}
function buildPrompt(messages:ChatMessage[],systemInstruction?:string){
  const history=messages.slice(-16).map(m=>{
    const role=m.role==='model'?'JARVIS':'User';
    const attachments=(m.attachments||[]).map(a=>a.kind==='text'?('\n[Attached file: '+a.name+']\n'+a.data):('\n[Image attached: '+a.name+'; image input is not supported by this JARVIS endpoint]')).join('');
    return role+': '+(m.text||'')+attachments;
  }).join('\n\n');
  return (systemInstruction?.trim()?systemInstruction.trim()+'\n\n':'')+'Continue this conversation as JARVIS. Use the conversation history below as context.\n\n'+history+'\n\nJARVIS:';
}
async function askJarvis(message:string,signal?:AbortSignal){
  const c=settings();
  if(!c.url||!c.key)throw new Error('JARVIS is not configured. Add the permanent gateway URL and API key in Flowr settings.');
  const response=await fetch(chatUrl(c.url),{method:'POST',headers:{'Content-Type':'application/json','x-api-key':c.key},body:JSON.stringify({message}),signal});
  if(!response.ok){const detail=(await response.text()).slice(0,900);throw new Error('JARVIS API returned '+response.status+': '+(detail||response.statusText));}
  const data=await response.json() as {response?:string};
  if(typeof data.response!=='string')throw new Error('JARVIS API response did not contain a response field.');
  return data.response;
}
function sendError(res:express.Response,err:unknown){const message=err instanceof Error?err.message:String(err);const status=/401|403|invalid api key/i.test(message)?401:/429|rate.?limit|quota/i.test(message)?429:/404|not found/i.test(message)?404:502;res.status(status).json({error:message});}
async function startServer(){
 const app=express();app.use(express.json({limit:'25mb'}));
 app.get('/api/health',(_req,res)=>{const c=settings();res.json({ok:true,provider:'JARVIS-Qwen-adapter',configured:Boolean(c.url&&c.key),model:'JARVIS · Qwen2.5-1.5B + trained adapter'});});
 app.post('/api/test-connection',async(_req,res)=>{try{const reply=await askJarvis('Reply with exactly: Flowr is connected to my trained JARVIS model.');res.json({ok:true,model:'JARVIS · Qwen2.5-1.5B + trained adapter',reply});}catch(err){sendError(res,err);}});
 app.post('/api/chat',async(req,res)=>{
  const body=req.body as {messages?:ChatMessage[];systemInstruction?:string};
  if(!Array.isArray(body.messages)||!body.messages.length){res.status(400).json({error:'Messages array is required.'});return;}
  res.setHeader('Content-Type','text/event-stream; charset=utf-8');res.setHeader('Cache-Control','no-cache, no-transform');res.setHeader('Connection','keep-alive');res.setHeader('X-Accel-Buffering','no');res.flushHeaders?.();
  const controller=new AbortController();let closed=false;
  req.on('aborted',()=>{closed=true;controller.abort();});
  res.on('close',()=>{if(!res.writableEnded){closed=true;controller.abort();}});
  const emit=(event:Record<string,unknown>)=>{if(!closed&&!res.writableEnded)res.write('data: '+JSON.stringify(event)+'\n\n');};
  try{const answer=await askJarvis(buildPrompt(body.messages,body.systemInstruction),controller.signal);if(!closed){emit({type:'delta',text:answer});emit({type:'done'});}}
  catch(err){if(!closed)emit({type:'error',message:err instanceof Error?err.message:String(err)});}
  finally{if(!res.writableEnded)res.end();}
 });
 app.post('/api/title',(req,res)=>{const prompt=String(req.body?.prompt||'').trim();const words=prompt.replace(/\s+/g,' ').split(' ').slice(0,6).join(' ');res.json({title:words?words.slice(0,48):'New Conversation'});});
 app.post('/api/suggestions',(_req,res)=>res.json({suggestions:[]}));
 if(process.env.NODE_ENV!=='production'){const {createServer}=await import('vite');const vite=await createServer({server:{middlewareMode:true},appType:'spa'});app.use(vite.middlewares);}
 else{const dist=process.env.FLOWR_DIST_DIR||path.resolve(__dirname,'dist');app.use(express.static(dist));app.get('*',(_req,res)=>res.sendFile(path.join(dist,'index.html')));}
 app.listen(PORT,'127.0.0.1',()=>console.log('Flowr local bridge listening on '+PORT));
}
startServer();
