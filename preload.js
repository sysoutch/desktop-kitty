const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kitty', {
  onWindows: (cb) => ipcRenderer.on('windows', (e, data) => cb(data)),
  onDisplays: (cb) => ipcRenderer.on('displays', (e, displays) => cb(displays)),
  getDisplays: () => ipcRenderer.invoke('get-displays'),
  setIgnoreMouse: (ignore) => ipcRenderer.send('set-ignore-mouse', ignore),
  showCatMenu: (x, y, info) => ipcRenderer.send('show-cat-menu', { x, y, info }),
  onCatMenu: (cb) => ipcRenderer.on('cat-menu', (e, action) => cb(action)),
  onMischief: (cb) => ipcRenderer.on('mischief', (e, state) => cb(state)),
  getMischief: () => ipcRenderer.invoke('get-mischief'),
  saveHousehold: (data) => ipcRenderer.send('household-save', data),
  getHousehold: () => ipcRenderer.invoke('household-get'),
  getNeeds: () => ipcRenderer.invoke('needs-get'), // older single-cat saves (read once)
  getCursor: () => ipcRenderer.invoke('get-cursor'),
  onChaseMode: (cb) => ipcRenderer.on('chase-mode', (e, on) => cb(on)),
  onCatsVisible: (cb) => ipcRenderer.on('cats-visible', (e, on) => cb(on)),
  onCatsPaused: (cb) => ipcRenderer.on('cats-paused', (e, on) => cb(on)),
  setCatCount: (n) => ipcRenderer.send('cat-count', n),
  windowAction: (req) => ipcRenderer.invoke('window-act', req),
  scanTabs: (hwnd, manual) => ipcRenderer.invoke('tabs-scan', { hwnd, manual: !!manual }),
  tabAction: (req) => ipcRenderer.invoke('tabs-act', req),
  binInfo: () => ipcRenderer.invoke('bin-info'),
  binEat: () => ipcRenderer.invoke('bin-eat'),
  iconsGet: () => ipcRenderer.invoke('icons-get'),
  iconsMove: (req) => ipcRenderer.invoke('icons-move', req),
  quit: () => ipcRenderer.send('quit'),
});
