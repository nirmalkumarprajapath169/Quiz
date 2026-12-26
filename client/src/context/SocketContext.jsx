import { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);
export function SocketProvider({ children }) {
  const { token } = useAuth(); const [socket, setSocket] = useState(null);
  useEffect(() => {
    if (!token) { socket?.disconnect(); setSocket(null); return; }
    const next = io(import.meta.env.VITE_SOCKET_URL || window.location.origin, { auth: { token }, autoConnect: true, transports: ['websocket', 'polling'] });
    setSocket(next); return () => { next.disconnect(); setSocket(current => current === next ? null : current); };
  }, [token]);
  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}
export const useSocket = () => useContext(SocketContext);
