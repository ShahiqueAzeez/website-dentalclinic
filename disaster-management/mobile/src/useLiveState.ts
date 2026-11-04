import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import events from '../../shared/events.json';
import { applyServerEvent, emptyState, REDUCED_EVENTS } from '../../shared/stateReducer';
import type { Ack, Alert, RescueRequest, StateSnapshot, ZoneWarning } from '../../shared/types';
import { getApiUrl } from './config';
import { api } from './api';
import { setSocketConnected } from './services/notifications';

const E = events.serverToClient;

export interface LiveHandlers {
  onAlert?: (a: Alert) => void;
  onZoneWarning?: (w: ZoneWarning) => void;
  onRescueCreated?: (r: RescueRequest) => void;
  onUnauthorized?: () => void;
}

/** Socket.IO connection + shared reducer. Same event handling as the dashboard. */
export function useLiveState(token: string, handlers: LiveHandlers = {}) {
  const [state, setState] = useState<StateSnapshot>(emptyState);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const h = useRef(handlers);
  useEffect(() => { h.current = handlers; });

  useEffect(() => {
    const socket = io(getApiUrl(), { auth: { token }, transports: ['websocket'], reconnectionDelayMax: 5000 });
    socketRef.current = socket;
    socket.on('connect', () => { setConnected(true); setSocketConnected(true); });
    socket.on('disconnect', () => { setConnected(false); setSocketConnected(false); });
    socket.on('connect_error', (err) => {
      setConnected(false); setSocketConnected(false);
      if (/token|unknown user|unauthorized/i.test(err.message)) h.current.onUnauthorized?.();
    });
    for (const ev of REDUCED_EVENTS) socket.on(ev, (p: unknown) => setState((s) => applyServerEvent(s, ev, p)));
    socket.on(E.ALERT_NEW, (a: Alert) => h.current.onAlert?.(a));
    socket.on(E.ZONE_WARNING, (w: ZoneWarning) => h.current.onZoneWarning?.(w));
    socket.on(E.RESCUE_CREATED, (r: RescueRequest) => h.current.onRescueCreated?.(r));
    socket.on(E.STATE_REFRESH, () => { api<StateSnapshot>('/api/state', { token }).then(setState).catch(() => {}); });
    return () => { socket.close(); socketRef.current = null; setSocketConnected(false); };
  }, [token]);

  /** Emit with ack; rejects on server error or 10 s timeout. Stable identity (tracker effects depend on it). */
  const emit = useCallback(<T,>(event: string, payload: unknown) => new Promise<T>((resolve, reject) => {
    const s = socketRef.current;
    if (!s || !s.connected) return reject(new Error('Not connected to server'));
    s.timeout(10000).emit(event, payload, (err: Error | null, res: Ack<T>) => {
      if (err) return reject(new Error('Server did not respond'));
      if (res.ok) resolve(res.data); else reject(new Error(res.error));
    });
  }), []);

  return { state, connected, emit };
}
