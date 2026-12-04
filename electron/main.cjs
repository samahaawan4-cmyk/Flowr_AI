// @ts-nocheck
const {app,BrowserWindow,Menu,ipcMain,shell,safeStorage}=require('electron');
const {spawn}=require('child_process');
const fs=require('fs');
const net=require('net');
const path=require('path');
let mainWindow=null,serverProcess=null;
function getConfigPath(){return path.join(app.getPath('userData'),'flowr-desktop.json');}
function readConfig(){
  try {
    const raw=JSON.parse(fs.readFileSync(getConfigPath(),'utf8'));
    if(raw.apiKeyEncrypted && safeStorage.isEncryptionAvailable()) raw.apiKey=safeStorage.decryptString(Buffer.from(raw.apiKeyEncrypted,'base64'));
    return raw;
  } catch{return null;}
}
function writeConfig(config){
  fs.mkdirSync(path.dirname(getConfigPath()),{recursive:true});
  const stored={...config};
  if(stored.apiKey && !safeStorage.isEncryptionAvailable()) throw new Error('Secure API-key storage is unavailable on this system. Flowr will not save your key in plain text.');
  if(stored.apiKey && safeStorage.isEncryptionAvailable()){
    stored.apiKeyEncrypted=safeStorage.encryptString(stored.apiKey).toString('base64');
    delete stored.apiKey;
  }
  fs.writeFileSync(getConfigPath(),JSON.stringify(stored,null,2),'utf8');
}
function findFreePort(){return new Promise((resolve,reject)=>{const s=net.createServer();s.unref();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});}
function waitForServer(url,timeoutMs=15000){const start=Date.now();return new Promise((resolve,reject)=>{const check=async()=>{try{const r=await fetch(url+'/api/health');if(r.ok){resolve();return;}}catch{}if(Date.now()-start>timeoutMs){reject(new Error('Flowr local server timed out while starting.'));return;}setTimeout(check,200);};void check();});}
function stopLocalServer(){if(serverProcess){try{serverProcess.kill();}catch{}serverProcess=null;}}
async function startLocalServer(api){
  stopLocalServer();const port=await findFreePort();const root=app.getAppPath();
  serverProcess=spawn(process.execPath,[path.join(root,'server.mjs')],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1',NODE_ENV:'production',PORT:String(port),FLOWR_API_URL:api.url,FLOWR_API_KEY:api.key,FLOWR_MODEL_ID:api.model,FLOWR_DIST_DIR:path.join(root,'dist')},stdio:'ignore',windowsHide:true});
  const url='http://127.0.0.1:'+port;await waitForServer(url);return url;
}
async function launchConfigured(win){
  const c=readConfig();
  if(c?.mode==='remote' && c.remoteUrl){stopLocalServer();await win.loadURL(c.remoteUrl);return;}
  if(c?.mode==='local' && c.apiUrl && c.apiKey){const url=await startLocalServer({url:c.apiUrl,key:c.apiKey,model:'JARVIS'});await win.loadURL(url);return;}
  await win.loadFile(path.join(__dirname,'setup.html'));
}
function showSetup(){stopLocalServer();if(mainWindow) void mainWindow.loadFile(path.join(__dirname,'setup.html'));}
function buildMenu(win){Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Flowr',submenu:[{label:'Reload',accelerator:'CmdOrCtrl+R',click:()=>win.reload()},{label:'Connection / Model API Settings',click:showSetup},{type:'separator'},{role:'quit'}]},{role:'editMenu'},{role:'viewMenu'}]));}
function createWindow(){
  const icon=path.join(app.getAppPath(),'public/assets/aistudio/a88fd0eb-38f8-44c1-9e03-66d496fdc0ca_624e8b59.png');
  mainWindow=new BrowserWindow({width:1280,height:840,minWidth:820,minHeight:600,backgroundColor:'#000000',title:'Flowr',icon:fs.existsSync(icon)?icon:undefined,autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false}});
  mainWindow.webContents.setWindowOpenHandler(({url})=>{shell.openExternal(url);return {action:'deny'};});
  buildMenu(mainWindow);void launchConfigured(mainWindow);mainWindow.on('closed',()=>{mainWindow=null;});
}
ipcMain.handle('flowr:save-remote',async(_e,raw)=>{const u=new URL(String(raw||'').trim());if(!['https:','http:'].includes(u.protocol))throw new Error('Enter a valid HTTP or HTTPS URL.');writeConfig({mode:'remote',remoteUrl:u.toString()});if(mainWindow)await launchConfigured(mainWindow);return true;});
ipcMain.handle('flowr:test-model-api',async(_e,input)=>{
  const apiUrl=String(input?.apiUrl||'').trim().replace(/\/+$/,'');
  const apiKey=String(input?.apiKey||'').trim();
  if(!apiUrl||!apiKey)throw new Error('JARVIS API URL and API key are required.');
  const parsed=new URL(apiUrl);if(!['https:','http:'].includes(parsed.protocol))throw new Error('API URL must use HTTP or HTTPS.');
  const target=apiUrl.endsWith('/chat')?apiUrl:apiUrl+'/chat';
  const response=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json','x-api-key':apiKey},body:JSON.stringify({message:'Reply with exactly: Flowr is connected to my trained JARVIS model.'})});
  if(!response.ok)throw new Error('JARVIS API returned '+response.status+': '+(await response.text()).slice(0,500));
  const data=await response.json();if(typeof data?.response!=='string')throw new Error('Unexpected response. Expected JSON containing a response field.');
  return {ok:true,model:'JARVIS · Qwen2.5-1.5B + trained adapter',reply:data.response};
});
ipcMain.handle('flowr:save-model-api',async(_e,input)=>{
  const apiUrl=String(input?.apiUrl||'').trim().replace(/\/+$/,'');
  const apiKey=String(input?.apiKey||'').trim();
  const modelId=String(input?.modelId||'').trim();
  if(!apiUrl || !apiKey) throw new Error('JARVIS API URL and API key are required.');
  const parsed=new URL(apiUrl);if(!['https:','http:'].includes(parsed.protocol))throw new Error('API URL must use HTTP or HTTPS.');
  writeConfig({mode:'local',apiUrl,apiKey,modelId:'JARVIS'});
  if(mainWindow)await launchConfigured(mainWindow);return true;
});
ipcMain.handle('flowr:get-settings',()=>{const c=readConfig()||{};return {mode:c.mode||'local',apiUrl:c.apiUrl||'',modelId:'JARVIS · Qwen2.5-1.5B + trained adapter',hasApiKey:Boolean(c.apiKey)};});
app.whenReady().then(()=>{createWindow();app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow();});});
app.on('before-quit',stopLocalServer);app.on('window-all-closed',()=>{stopLocalServer();if(process.platform!=='darwin')app.quit();});
