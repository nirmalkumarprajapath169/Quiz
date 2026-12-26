import { createContext, useContext, useMemo, useState } from 'react';
import { api } from '../services/api';

const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('quizclub-user') || 'null'); } catch { return null; } });
  const [token, setToken] = useState(() => localStorage.getItem('quizclub-token'));
  async function authenticate(path, data) {
    const response = await api.post(`/auth/${path}`, data);
    localStorage.setItem('quizclub-token', response.data.token); localStorage.setItem('quizclub-user', JSON.stringify(response.data.user));
    setToken(response.data.token); setUser(response.data.user); return response.data.user;
  }
  function logout() { localStorage.removeItem('quizclub-token'); localStorage.removeItem('quizclub-user'); setToken(null); setUser(null); }
  const value = useMemo(() => ({ user, token, login: data => authenticate('login', data), register: data => authenticate('register', data), logout, setUser, setToken }), [user, token]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
