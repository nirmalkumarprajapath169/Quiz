import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { api } from '../services/api';

function Probe() { const { user, register, logout } = useAuth(); return <div><span>{user?.name || 'Signed out'}</span><button onClick={()=>register({name:'Alex Player',email:'alex@example.com',password:'quizclub-password'})}>register</button><button onClick={logout}>logout</button></div>; }
describe('authentication state', () => {
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
  it('persists a successful registration and clears it on logout', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: { token: 'test-token', user: { id: 'u1', name: 'Alex Player', email: 'alex@example.com' } } });
    render(<AuthProvider><Probe/></AuthProvider>);
    fireEvent.click(screen.getByText('register'));
    await waitFor(()=>expect(screen.getByText('Alex Player')).toBeInTheDocument());
    expect(localStorage.getItem('quizclub-token')).toBe('test-token');
    fireEvent.click(screen.getByText('logout'));
    expect(screen.getByText('Signed out')).toBeInTheDocument();
  });
});
