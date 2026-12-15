import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Radio, ShieldAlert, Square, Video } from 'lucide-react';
import { AppShell } from '../../components/AppShell';
import { createRemotePath } from '../../services/cameras';
import { TARGET_FPS, measureFps, publishCamera } from '../../services/webrtc';
import type { WebRtcSession } from '../../services/webrtc';

type Status = 'idle' | 'starting' | 'live' | 'reconnecting' | 'error';

const NAME_KEY = 'eb-camera-name';
const RECONNECT_DELAY_MS = 2000;

const STATUS_LABEL: Record<Status, string> = {
  idle: 'Sin transmitir',
  starting: 'Conectando',
  live: 'Transmitiendo',
  reconnecting: 'Reconectando',
  error: 'Detenido',
};

function cameraError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return 'No diste permiso para usar la cámara. Actívalo en la configuración del navegador.';
    if (error.name === 'NotFoundError') return 'Este dispositivo no tiene cámara.';
    if (error.name === 'NotReadableError') return 'Otra aplicación está usando la cámara.';
  }
  return error instanceof Error ? error.message : 'No se pudo iniciar la cámara.';
}

export default function TransmitPage() {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [fps, setFps] = useState<number | null>(null);
  const [resolution, setResolution] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef<WebRtcSession | null>(null);
  const pathRef = useRef('');
  const activeRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const isRunning = status === 'starting' || status === 'live' || status === 'reconnecting';

  const requestWakeLock = async () => {
    // Keeps the phone screen on: a locked screen stops the camera.
    try {
      wakeLockRef.current = await navigator.wakeLock?.request('screen') ?? null;
    } catch {
      wakeLockRef.current = null;
    }
  };

  const connect = async () => {
    const stream = streamRef.current;
    if (!stream || !activeRef.current) return;
    try {
      const session = await publishCamera(pathRef.current, stream);
      if (!activeRef.current) {
        session.close();
        return;
      }
      sessionRef.current = session;
      setStatus('live');
      setError('');
      session.peer.addEventListener('connectionstatechange', () => {
        const state = session.peer.connectionState;
        if (state === 'failed' || state === 'disconnected' || state === 'closed') scheduleReconnect(session);
      });
    } catch (connectError) {
      setError(cameraError(connectError));
      scheduleReconnect(null);
    }
  };

  // Network hiccups happen on WiFi: keep retrying with the same name until the person stops.
  function scheduleReconnect(failed: WebRtcSession | null) {
    if (!activeRef.current || (failed && sessionRef.current !== failed)) return;
    sessionRef.current?.close();
    sessionRef.current = null;
    setStatus('reconnecting');
    setFps(null);
    clearTimeout(reconnectTimer.current);
    reconnectTimer.current = setTimeout(() => void connect(), RECONNECT_DELAY_MS);
  }

  const stop = (nextStatus: Status = 'idle') => {
    activeRef.current = false;
    clearTimeout(reconnectTimer.current);
    sessionRef.current?.close();
    sessionRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    void wakeLockRef.current?.release().catch(() => undefined);
    wakeLockRef.current = null;
    setFps(null);
    setResolution('');
    setStatus(nextStatus);
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    localStorage.setItem(NAME_KEY, cleanName);
    setError('');
    setStatus('starting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }),
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: TARGET_FPS },
        },
      });
      streamRef.current = stream;
      activeRef.current = true;
      if (videoRef.current) videoRef.current.srcObject = stream;

      const settings = stream.getVideoTracks()[0]?.getSettings();
      if (settings?.width && settings.height) setResolution(`${settings.width}×${settings.height}`);
      if (settings?.deviceId) setDeviceId(settings.deviceId);

      // Device names are only available after the permission is granted.
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices(all.filter((device) => device.kind === 'videoinput'));

      pathRef.current = createRemotePath(cleanName);
      await requestWakeLock();
      await connect();
    } catch (startError) {
      stop('error');
      setError(cameraError(startError));
    }
  };

  // Frames per second actually sent, measured by the browser.
  useEffect(() => {
    if (status !== 'live') return undefined;
    const timer = setInterval(() => {
      const peer = sessionRef.current?.peer;
      if (peer) void measureFps(peer).then(setFps);
    }, 1000);
    return () => clearInterval(timer);
  }, [status]);

  // The wake lock is dropped when the page is hidden; take it again on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && activeRef.current) void requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Stop the camera when leaving the page.
  useEffect(() => () => {
    activeRef.current = false;
    clearTimeout(reconnectTimer.current);
    sessionRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    void wakeLockRef.current?.release().catch(() => undefined);
  }, []);

  if (!window.isSecureContext || !navigator.mediaDevices) {
    return (
      <AppShell>
        <main className="cameras-page">
          <div className="status-notice status-error" role="alert">
            <ShieldAlert size={28} />
            <p>El navegador solo permite usar la cámara en una conexión segura.</p>
            <a className="button button-primary" href={`https://${window.location.hostname}:8443${window.location.pathname}`}>
              Abrir con HTTPS
            </a>
          </div>
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <main className="manager-layout">
        <section className="glass-panel form-panel">
          <p className="eyebrow">Mi cámara</p>
          <h1>Transmitir</h1>
          <p className="panel-description">
            Envía el video de este dispositivo al panel de cámaras. Solo video, sin audio.
            Mantén esta página abierta y la pantalla encendida mientras transmites.
          </p>
          <form className="entity-form" onSubmit={start}>
            <label>
              Nombre de la cámara
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ej. Batería, Escenario, Ana"
                required
                maxLength={40}
                disabled={isRunning}
              />
            </label>
            {devices.length > 1 && (
              <label>
                Cámara
                <select value={deviceId} onChange={(event) => setDeviceId(event.target.value)} disabled={isRunning}>
                  {devices.map((device, index) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label || `Cámara ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="form-actions">
              {isRunning ? (
                <button type="button" className="button button-quiet" onClick={() => stop()}>
                  <Square size={16} /> Detener
                </button>
              ) : (
                <button type="submit" className="button button-primary">
                  <Radio size={18} /> Empezar a transmitir
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="library-panel">
          <article className="glass-panel camera-card">
            <div className="camera-frame">
              <video ref={videoRef} autoPlay muted playsInline />
              {!isRunning && (
                <div className="camera-overlay">
                  <Video size={28} />
                  <p>La vista previa aparecerá aquí.</p>
                </div>
              )}
            </div>
            <div className="camera-meta">
              <div className="entity-copy">
                <h3>{name.trim() || 'Sin nombre'}</h3>
                <p className={`camera-status camera-status-${status === 'live' ? 'live' : isRunning ? 'connecting' : 'offline'}`}>
                  {STATUS_LABEL[status]}
                </p>
              </div>
              {status === 'live' && (
                <p className="camera-stats">
                  {resolution && <span>{resolution}</span>}
                  <span>{fps ?? '–'} fps</span>
                </p>
              )}
            </div>
          </article>
        </section>
      </main>
    </AppShell>
  );
}
