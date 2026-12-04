// @ts-nocheck
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('flowrDesktop',{
  saveRemoteUrl:url=>ipcRenderer.invoke('flowr:save-remote',url),
  saveModelApi:settings=>ipcRenderer.invoke('flowr:save-model-api',settings),\n  testModelApi:settings=>ipcRenderer.invoke('flowr:test-model-api',settings),
  getSettings:()=>ipcRenderer.invoke('flowr:get-settings'),
});
