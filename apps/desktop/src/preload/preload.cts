import { contextBridge, ipcRenderer } from 'electron';

const desktopApi = {
  getSnapshot: () => ipcRenderer.invoke('desktop:getSnapshot'),
  onSnapshot: (callback: (snap: unknown) => void) => {
    const handler = (_event: unknown, snap: unknown) => callback(snap);
    ipcRenderer.on('desktop:snapshot', handler);
    return () => {
      ipcRenderer.removeListener('desktop:snapshot', handler);
    };
  },
  pairDevice: (payload: {
    email: string;
    password: string;
    deviceName: string;
    studioId?: string;
    studioSlug?: string;
  }) => ipcRenderer.invoke('desktop:pairDevice', payload),
  logoutDevice: () => ipcRenderer.invoke('desktop:logoutDevice'),
  fetchAuthorizedEvents: () => ipcRenderer.invoke('desktop:fetchAuthorizedEvents'),
  selectFolderDialog: () => ipcRenderer.invoke('desktop:selectFolderDialog'),
  scanFolder: (params: {
    folderPath: string;
    recursive: boolean;
    allowPhoto: boolean;
    allowVideo: boolean;
    allowedExtensions?: string[];
  }) => ipcRenderer.invoke('desktop:scanFolder', params),
  addMonitoredFolder: (params: Record<string, unknown>) =>
    ipcRenderer.invoke('desktop:addMonitoredFolder', params),
  removeMonitoredFolder: (folderId: string) =>
    ipcRenderer.invoke('desktop:removeMonitoredFolder', { folderId }),
  pauseSync: () => ipcRenderer.invoke('desktop:pauseSync'),
  resumeSync: () => ipcRenderer.invoke('desktop:resumeSync'),
  pauseJob: (jobId: string) => ipcRenderer.invoke('desktop:pauseJob', { jobId }),
  resumeJob: (jobId: string) => ipcRenderer.invoke('desktop:resumeJob', { jobId }),
  cancelJob: (jobId: string) => ipcRenderer.invoke('desktop:cancelJob', { jobId }),
  updateSettings: (partial: Record<string, unknown>) =>
    ipcRenderer.invoke('desktop:updateSettings', partial),
  cleanupCache: () => ipcRenderer.invoke('desktop:cleanupCache'),
  exportSanitizedDiagnostics: () => ipcRenderer.invoke('desktop:exportSanitizedDiagnostics'),
  openLogsFolder: () => ipcRenderer.invoke('desktop:openLogsFolder'),
};

contextBridge.exposeInMainWorld('luminaDesktop', Object.freeze(desktopApi));
