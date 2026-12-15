import { apiRequest } from './api';

/** A camera someone is sending from their browser. */
export interface Camera {
  id: string;
  name: string;
  /** MediaMTX path, e.g. cam/ana-x7k2m9qp */
  path: string;
}

export function getCameras(signal?: AbortSignal): Promise<Camera[]> {
  return apiRequest<Camera[]>('/cameras/', signal ? { signal } : {});
}

const DEVICE_ID_KEY = 'eb-camera-device-id';

/** Random id saved in this browser, so its camera keeps the same address (and OBS link). */
function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    id = Array.from(bytes, (byte) => (byte % 36).toString(36)).join('');
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

/** MediaMTX path for this device's camera: cam/ana-lopez-x7k2m9 (same every time). */
export function getCameraPath(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'camara';
  return `cam/${slug}-${getDeviceId()}`;
}

interface AppConfig {
  httpPort: string;
  httpsPort: string;
}

let configPromise: Promise<AppConfig> | null = null;

/** Public ports, served by nginx at /config.json (in `pnpm dev` the current port is used). */
export function getAppConfig(): Promise<AppConfig> {
  configPromise ??= fetch('/config.json')
    .then((response) => (response.ok ? response.json() as Promise<AppConfig> : Promise.reject(new Error())))
    .catch(() => ({ httpPort: window.location.port, httpsPort: window.location.port }));
  return configPromise;
}

/**
 * Link to show only this camera, for an OBS "Browser" source.
 * Plain HTTP: watching needs no certificate, so OBS has nothing to reject.
 */
export function getViewUrl(path: string, config: AppConfig): string {
  const port = config.httpPort && config.httpPort !== '80' ? `:${config.httpPort}` : '';
  const protocol = config.httpPort === window.location.port ? window.location.protocol : 'http:';
  return `${protocol}//${window.location.hostname}${port}/view/${path}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The clipboard is not available over plain HTTP: let the person copy it by hand.
    window.prompt('Copia este enlace:', text);
    return false;
  }
}
