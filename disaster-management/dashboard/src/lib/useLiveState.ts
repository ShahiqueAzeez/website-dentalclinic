import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import events from '@shared/events.json';
import { applyServerEvent, emptyState, REDUCED_EVENTS } from '@shared/stateReducer';
import type { Alert, EventPayloads, StateSnapshot } from '@shared/types';
import { API_URL, api } from './api';

const E = events.serverToClient;

export function useLiveState(token: string, handlers: { onAlert?: (a: Alert) => void; onUnauthorized?: () => void } = {}) {
  const [state, setState] = useState<StateSnapshot>(emptyState);
  const [connected, setConnected] = useState(false);
  const [calls, setCalls] = useState<EventPayloads['calls:placed'] | null>(null);
  const handlersRef = useRef(handlers);
  useEffect(() => { handlersRef.current = handlers; });

  useEffect(() => {
    const socket: Socket = io(API_URL, { auth: { token }, transports: ['websocket', 'polling'] });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', (err) => {
      setConnected(false);
      if (/token|unknown user|unauthorized/i.test(err.message)) handlersRef.current.onUnauthorized?.();
    });
    for (const ev of REDUCED_EVENTS) socket.on(ev, (payload: unknown) => setState((s) => applyServerEvent(s, ev, payload)));
    socket.on(E.ALERT_NEW, (a: Alert) => handlersRef.current.onAlert?.(a));
    socket.on(E.CALLS_PLACED, (c: EventPayloads['calls:placed']) => setCalls(c));
    socket.on(E.STATE_REFRESH, () => { api<StateSnapshot>('/api/state', { token }).then(setState).catch(() => {}); });
    return () => { socket.close(); };
  }, [token]);

  return { state, connected, calls };
}
