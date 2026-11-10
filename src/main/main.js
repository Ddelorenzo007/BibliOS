const { app, BrowserWindow, ipcMain, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { registerDialogsIPC } = require('./dialogs');

// Función helper para obtener la ruta del token solo cuando 'app' esté listo
function getTokenFilePath() {
    return path.join(app.getPath('userData'), 'session_token.bin');
}

let mainWindow;
let databaseHandlers;

// === IPC Handlers para Autenticación Segura con safeStorage ===
ipcMain.handle('auth:saveToken', async (event, token) => {
    try {
        if (!token) return { success: false, error: 'Token no provisto' };
        if (!safeStorage.isEncryptionAvailable()) {
            throw new Error('El cifrado nativo del SO no está disponible.');
        }
        const encryptedBuffer = safeStorage.encryptString(token);
        fs.writeFileSync(getTokenFilePath(), encryptedBuffer);
        return { success: true };
    } catch (error) {
        console.error('Error al cifrar token con safeStorage:', error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('auth:getToken', async () => {
    try {
        const tokenPath = getTokenFilePath();
        if (!fs.existsSync(tokenPath)) return null;
        if (!safeStorage.isEncryptionAvailable()) {
            throw new Error('El cifrado nativo del SO no está disponible.');
        }
        const encryptedBuffer = fs.readFileSync(tokenPath);
        return safeStorage.decryptString(encryptedBuffer);
    } catch (error) {
        console.error('Error al descifrar token con safeStorage:', error);
        return null;
    }
});

ipcMain.handle('auth:removeToken', async () => {
    try {
        const tokenPath = getTokenFilePath();
        if (fs.existsSync(tokenPath)) {
            fs.unlinkSync(tokenPath);
        }
        return { success: true };
    } catch (error) {
        console.error('Error al eliminar token cifrado:', error);
        return { success: false, error: error.message };
    }
});

// NOTA: Se mantiene la llamada a la API REST centralizada para búsquedas académicas
ipcMain.handle('buscarEnSistemaAcademico', async (event, dni) => {
    try {
        // En producción el cliente consume la API en Node.js (Docker/Ubuntu)
        return await window.electronAPI.buscarEnSistemaAcademico(dni);
    } catch (error) {
        console.error('Error en IPC buscarEnSistemaAcademico:', error);
        throw error;
    }
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    resizable: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      enableRemoteModule: false,
      preload: path.join(__dirname, 'preload.js')
    },
    icon: path.join(__dirname, '../renderer/assets/BibliOS_Logo.png'),
    title: 'BibliOS - Sistema de Gestión Bibliotecaria',
    show: false,
    autoHideMenuBar: true
  });

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/dist/index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
    console.error('Error al cargar la aplicación:', errorCode, errorDescription);
    setTimeout(() => {
      if (process.env.NODE_ENV === 'development') {
        mainWindow.loadURL('http://localhost:5173');
      } else {
        mainWindow.loadFile(path.join(__dirname, '../renderer/dist/index.html'));
      }
    }, 2000);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  try {
    console.log('Aplicación e IPC Handlers inicializados correctamente');
    createWindow();
    setupAppEvents();
    registerDialogsIPC();
  } catch (error) {
    console.error('Error al inicializar la aplicación:', error);
    app.quit();
  }
});

function setupAppEvents() {
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('before-quit', async (event) => {
    if (app.isQuiting) return;
    event.preventDefault();
    app.isQuiting = true;
    try {
      if (databaseHandlers) {
        await databaseHandlers.db.close();
        databaseHandlers.cleanup();
      }
      app.exit(0);
    } catch (error) {
      console.error('Error al cerrar la aplicación:', error);
      app.exit(1);
    }
  });
}

module.exports = { mainWindow, databaseHandlers };