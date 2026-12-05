'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { ensureGuestSession, resetSocket } from './socket';
import { apiUrl } from './api';

export interface User {
  id: string;
  username: string;
  nickname: string;
  role: 'USER' | 'ADMIN';
}

/** 比较两个用户对象核心字段是否一致，避免后台校验返回相同信息时替换引用 */
export function isSameUser(a: User | null, b: User | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.username === b.username &&
    a.nickname === b.nickname &&
    a.role === b.role
  );
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAdmin: boolean;
  isLoggedIn: boolean;
  /** 仅在凭证变更并调用 resetSocket() 销毁旧连接时递增，供等待室等长连接重建监听 */
  socketEpoch: number;
  login: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (username: string, password: string, nickname?: string) => Promise<{ success: boolean; error?: string }>;
  updateNickname: (nickname: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  authFetch: (url: string, options?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const TOKEN_KEY = 'zhanshuang_auth_token';
const USER_KEY = 'zhanshuang_auth_user';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [socketEpoch, setSocketEpoch] = useState<number>(0);
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {}
    resetSocket();
    setSocketEpoch((prev) => prev + 1);
    ensureGuestSession().catch(() => null);
  }, []);

  // 初始化从 localStorage 读取凭据并静默验证有效性；未登录时签发签名游客凭据
  useEffect(() => {
    let cancelled = false;
    try {
      const storedToken = localStorage.getItem(TOKEN_KEY);
      const storedUser = localStorage.getItem(USER_KEY);
      if (storedToken && storedUser) {
        const parsedUser = JSON.parse(storedUser) as User;
        setToken(storedToken);
        setUser(parsedUser);
        setIsLoading(false);

        // 后台静默校验 token 是否仍然有效
        fetch(apiUrl('/api/auth/me'), {
          headers: { Authorization: `Bearer ${storedToken}` },
        })
          .then(async (res) => {
            if (cancelled) return;
            if (res.ok) {
              const data = await res.json();
              if (cancelled) return;
              const nextUser = data.user as User | undefined;
              if (nextUser) {
                setUser((prev) => (isSameUser(prev, nextUser) ? prev : nextUser));
                if (!isSameUser(parsedUser, nextUser)) {
                  localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
                }
              }
            } else if (res.status === 401) {
              // Token 失效
              if (!cancelled) {
                logout();
              }
            }
          })
          .catch(() => {
            // 网络离线时保留缓存凭证
          });
        return () => {
          cancelled = true;
        };
      }
    } catch (e) {
      console.error('Failed to load auth state from localStorage:', e);
    }

    ensureGuestSession()
      .catch(() => null)
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [logout]);

  const login = useCallback(async (username: string, password: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || '登录失败，请检查账号密码' };
      }

      const receivedToken = data.token || data.data?.token;
      const receivedUser = data.user || data.data?.user;

      setToken(receivedToken);
      setUser(receivedUser);
      localStorage.setItem(TOKEN_KEY, receivedToken);
      localStorage.setItem(USER_KEY, JSON.stringify(receivedUser));
      resetSocket();
      setSocketEpoch((prev) => prev + 1);

      return { success: true };
    } catch (err: any) {
      return { success: false, error: '无法连接到认证服务器，请确认服务端已启动且网络通畅' };
    }
  }, []);

  const register = useCallback(async (username: string, password: string, nickname?: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(apiUrl('/api/auth/register'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, nickname }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || '注册失败，请更换账号名重试' };
      }

      const receivedToken = data.token || data.data?.token;
      const receivedUser = data.user || data.data?.user;

      setToken(receivedToken);
      setUser(receivedUser);
      localStorage.setItem(TOKEN_KEY, receivedToken);
      localStorage.setItem(USER_KEY, JSON.stringify(receivedUser));
      resetSocket();
      setSocketEpoch((prev) => prev + 1);

      return { success: true };
    } catch (err: any) {
      return { success: false, error: '无法连接到认证服务器，请确认服务端已启动且网络通畅' };
    }
  }, []);

  const updateNickname = useCallback(async (newNickname: string): Promise<{ success: boolean; error?: string }> => {
    if (!token) {
      return { success: false, error: '未登录' };
    }
    try {
      const res = await fetch(apiUrl('/api/auth/profile'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ nickname: newNickname }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || '更新指挥官名称失败' };
      }

      const currentUser = userRef.current;
      const updatedUser = data.user || data.data?.user || (currentUser ? { ...currentUser, nickname: newNickname } : null);
      const newToken = data.token || data.data?.token || token;

      if (updatedUser) {
        setUser(updatedUser);
        localStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
      }
      if (newToken) {
        setToken(newToken);
        localStorage.setItem(TOKEN_KEY, newToken);
      }
      resetSocket();
      setSocketEpoch((prev) => prev + 1);

      return { success: true };
    } catch (err: any) {
      return { success: false, error: '网络错误，更新名称失败' };
    }
  }, [token]);

  const authFetch = useCallback(
    async (url: string, options?: RequestInit): Promise<Response> => {
      const headers = new Headers(options?.headers || {});
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      return fetch(apiUrl(url), {
        ...options,
        headers,
      });
    },
    [token]
  );

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      token,
      isLoading,
      isAdmin: user?.role === 'ADMIN',
      isLoggedIn: !!user && !!token,
      socketEpoch,
      login,
      register,
      updateNickname,
      logout,
      authFetch,
    }),
    [user, token, isLoading, socketEpoch, login, register, updateNickname, logout, authFetch]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
