import { useEffect, useRef, useState } from 'react';
import { eventResponse, remember, stored } from './api.js';

interface WorkspaceEvent { sequence: number; projectId: string; type: string; runId?: string }

function isWorkspaceEvent(value: unknown): value is WorkspaceEvent {
  return typeof value === 'object' && value !== null &&
    'sequence' in value && typeof value.sequence === 'number' && Number.isSafeInteger(value.sequence) && value.sequence >= 0 &&
    'projectId' in value && typeof value.projectId === 'string' && 'type' in value && typeof value.type === 'string' &&
    (!('runId' in value) || typeof value.runId === 'string');
}

async function receive(body: ReadableStream<Uint8Array>, signal: AbortSignal, accept: (event: WorkspaceEvent) => void) {
  const reader = body.getReader(), decoder = new TextDecoder();
  let buffer = '';
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > 256000) throw Error('EVENT_FRAME_LIMIT');
      let boundary: number;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = frame.split('\n').find(line => line.startsWith('data: '));
        if (!data) continue;
        const event: unknown = JSON.parse(data.slice(6));
        if (isWorkspaceEvent(event)) accept(event);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function retryDelay(signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(done, 2000);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

export function useWorkspaceEvents(projectId: string, refresh: () => void) {
  const [state, setState] = useState<'connecting' | 'connected' | 'retrying'>('connecting');
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; }, [refresh]);
  useEffect(() => {
    if (!projectId) return;
    const abort = new AbortController(), key = 'craft.events:' + projectId;
    let cursor = Number(stored(key) ?? 0), refreshTimer: ReturnType<typeof setTimeout> | undefined;
    if (!Number.isSafeInteger(cursor) || cursor < 0) cursor = 0;
    function accept(event: WorkspaceEvent) {
      if (event.projectId !== projectId || (event.sequence <= cursor && event.type !== 'sync.required')) return;
      cursor = event.sequence;
      remember(key, String(cursor));
      if (event.type === 'project.changed' || event.type === 'sync.required') {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => { latest.current(); }, 150);
      }
      const detail = event.runId ?? '';
      if (event.type === 'project.changed') {
        window.dispatchEvent(new CustomEvent('craft:target-change', { detail: '' }));
      } else if (event.type === 'agent.progress') {
        window.dispatchEvent(new CustomEvent('craft:agent-progress', { detail }));
      } else if (event.type === 'task.changed' || event.type === 'sync.required') {
        window.dispatchEvent(new CustomEvent('craft:task-change', { detail }));
      }
    }
    async function subscribe() {
      setState('connecting');
      const response = await eventResponse(projectId, cursor, abort.signal);
      if (!response.body) throw Error('EVENT_BODY_MISSING');
      setState('connected');
      await receive(response.body, abort.signal, accept);
    }
    async function connect() {
      while (!abort.signal.aborted) {
        try {
          await subscribe();
        } catch {
          if (abort.signal.aborted) break;
        }
        if (abort.signal.aborted) break;
        setState('retrying');
        await retryDelay(abort.signal);
      }
    }
    void connect();
    return () => { abort.abort(); clearTimeout(refreshTimer); };
  }, [projectId]);
  return state;
}
