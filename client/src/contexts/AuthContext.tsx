import React, { createContext, useContext, useState, useEffect } from 'react';
import { User } from '../types';
import { apiRequest, setAuthToken, clearAuthToken, getAuthToken } from '../services/api';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: (googlePayload: { email?: string; name?: string; token?: string }) => Promise<void>;
  loginDemo: (email: string) => Promise<void>;
  register: (data: { name: string; email: string; password: string; phone?: string; departmentId?: string }) => Promise<void>;
  logout: () => void;
  updateSessionUser: (token: string, updatedUser: User) => void;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isPrincipal: boolean;
  isExecutive: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const token = getAuthToken();
    if (token) {
      apiRequest<User>('/auth/me')
        .then((userData) => {
          setUser(userData);
        })
        .catch(() => {
          clearAuthToken();
          setUser(null);
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(res.token);
    setUser(res.user);
  };

  const loginWithGoogle = async (googlePayload: { email?: string; name?: string; token?: string }) => {
    const res = await apiRequest<{ token: string; user: User }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify(googlePayload),
    });
    setAuthToken(res.token);
    setUser(res.user);
  };

  const loginDemo = async (email: string) => {
    const res = await apiRequest<{ token: string; user: User }>('/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    setAuthToken(res.token);
    setUser(res.user);
  };

  const register = async (data: { name: string; email: string; password: string; phone?: string; departmentId?: string }) => {
    const res = await apiRequest<{ token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    setAuthToken(res.token);
    setUser(res.user);
  };

  const logout = () => {
    clearAuthToken();
    setUser(null);
  };

  const updateSessionUser = (nextToken: string, updatedUser: User) => {
    setAuthToken(nextToken);
    setUser(updatedUser);
  };

  const isAdmin = !!user && (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN');
  const isSuperAdmin = !!user && user.role === 'SUPER_ADMIN';
  const isPrincipal = !!user && user.role === 'PRINCIPAL';
  const isExecutive = !!user && user.role === 'EXECUTIVE';

  return (
    <AuthContext.Provider value={{ user, loading, login, loginWithGoogle, loginDemo, register, logout, updateSessionUser, isAdmin, isSuperAdmin, isPrincipal, isExecutive }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
