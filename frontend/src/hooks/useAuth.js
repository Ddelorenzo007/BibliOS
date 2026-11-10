import { useState, useEffect } from 'react';

export const useAuth = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadAuthState();
  }, []);

  // Decodificador nativo de payload JWT (Base64)
  const decodeJWT = (token) => {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(window.atob(base64).split('').map((c) => {
          return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      
      return JSON.parse(jsonPayload);
    } catch (decodeError) {
      console.error('Error al decodificar el JWT:', decodeError);
      return null;
    }
  };

  const loadAuthState = async () => {
    try {
      // 1. Obtener token de safeStorage (Electron) o fallback a localStorage
      let token = null;
      if (window.authAPI?.getToken) {
        token = await window.authAPI.getToken();
      } else {
        token = localStorage.getItem('biblios_token');
      }

      // 2. Si el token existe, decodificar el payload para restaurar el estado
      if (token) {
        const payload = decodeJWT(token);
        if (payload) {
          setIsAuthenticated(true);
          setCurrentUser({
            id: payload.id,
            usuario: payload.usuario,
            nombre: payload.nombre,
            rol: payload.rol
          });
        }
      }
    } catch (error) {
      console.error('Error cargando el estado de sesión cifrado:', error);
    } finally {
      setLoading(false);
    }
  };

  const login = async (usuario, password) => {
    try {
      if (!window.electronAPI) {
        return { success: false, message: 'El cliente de API no está inicializado' };
      }

      // apiClient.js realiza la petición y guarda el token en safeStorage automáticamente
      const result = await window.electronAPI.login(usuario, password);

      if (result.success && result.token) {
        const payload = decodeJWT(result.token) || result.usuario;
        
        setIsAuthenticated(true);
        setCurrentUser({
          id: payload.id,
          usuario: payload.usuario,
          nombre: payload.nombre,
          rol: payload.rol
        });

        return { success: true };
      }

      return { success: false, message: result.message || 'Credenciales incorrectas' };
    } catch (error) {
      console.error('Error durante la autenticación:', error);
      return { success: false, message: error.message || 'Error durante la autenticación' };
    }
  };

  const logout = async () => {
    setIsAuthenticated(false);
    setCurrentUser(null);
    
    // apiClient.logout() elimina session_token.bin vía IPC en Electron o biblios_token en localStorage
    if (window.electronAPI?.logout) {
      await window.electronAPI.logout();
    }

    if (document.activeElement && document.activeElement.blur) {
      document.activeElement.blur();
    }
  };

  return {
    isAuthenticated,
    currentUser,
    loading,
    login,
    logout
  };
};