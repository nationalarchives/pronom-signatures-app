import {contextBridge, ipcRenderer} from "electron"

contextBridge.exposeInMainWorld('pronomApp', {
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke('open-external', url),
    waitForToken: (deviceCode: string, interval: number): Promise<void> => ipcRenderer.invoke('wait-for-token', {deviceCode, interval}),
})