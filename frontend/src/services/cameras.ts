import { apiRequest, toApiUrl } from './api';

export interface Camera {
  id: string;
  name: string;
  /** server: webcam on the server machine. remote: sent by a person from their browser. */
  kind: 'server' | 'remote';
  online: boolean;
  /** server: camera number for the MJPEG stream. remote: MediaMTX path. */
  source: string;
}

export function getCameras(signal?: AbortSignal): Promise<Camera[]> {
  return apiRequest<Camera[]>('/cameras/', signal ? { signal } : {});
}

/** Live MJPEG stream of a server camera; `attempt` forces the browser to reconnect. */
export function getCameraStreamUrl(source: string, attempt = 0): string {
  return toApiUrl(`/cameras/${source}/stream?attempt=${attempt}`);
}

export function getCameraSnapshotUrl(source: string): string {
  return toApiUrl(`/cameras/${source}/snapshot?t=${Date.now()}`);
}

/** MediaMTX path for a person's camera: cam/ana-lopez-x7k2 */
export function createRemotePath(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'camara';
  const suffix = Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  return `cam/${slug}-${suffix}`;
}
