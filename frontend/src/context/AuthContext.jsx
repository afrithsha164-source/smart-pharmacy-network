import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { authApi } from "../services/api";

const TOKEN_STORAGE_KEY = "spn_customer_token";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY));
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const refreshProfile = useCallback(
    async (activeToken = token) => {
      if (!activeToken) {
        setUser(null);
        setInitializing(false);
        return null;
      }
      try {
        const profile = await authApi.me(activeToken);
        setUser(profile);
        return profile;
      } catch {
        clearSession();
        return null;
      } finally {
        setInitializing(false);
      }
    },
    [token, clearSession]
  );

  useEffect(() => {
    refreshProfile(token);
  }, [token, refreshProfile]);

  const login = async (email, password) => {
    const response = await authApi.login({ email, password });
    localStorage.setItem(TOKEN_STORAGE_KEY, response.access_token);
    setToken(response.access_token);
    setUser(response.user);
    return response.user;
  };

  const register = async (formData) => {
    const response = await authApi.register(formData);
    localStorage.setItem(TOKEN_STORAGE_KEY, response.access_token);
    setToken(response.access_token);
    setUser(response.user);
    return response.user;
  };

  const logout = async () => {
    try {
      if (token) {
        await authApi.logout(token);
      }
    } catch {
      // Stateless token logout should always clear local state cleanly
    } finally {
      clearSession();
    }
  };

  const updateProfile = async (profileData) => {
    if (!token) return null;
    const updated = await authApi.updateProfile(token, profileData);
    setUser(updated);
    return updated;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        initializing,
        isAuthenticated: Boolean(user && token),
        login,
        register,
        logout,
        updateProfile,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return ctx;
}
