import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Camera as CameraIcon, Download, Maximize2, Radio, RefreshCw, Smartphone, VideoOff } from 'lucide-react';
import { AppShell } from '../../components/AppShell';
import { StatusNotice } from '../../components/StatusNotice';
import { getCameraSnapshotUrl, getCameraStreamUrl, getCameras } from '../../services/cameras';
import type { Camera } from '../../services/cameras';
import { measureFps, watchCamera } from '../../services/webrtc';

type FeedState = 'connecting' | 'live' | 'offline';

const REFRESH_MS = 3000; // new cameras appear on their own
const RETRY_MS = 2000;

const STATE_LABEL: Record<FeedState, string> = { connecting: 'Conectando', live: 'En vivo', offline: 'Sin señal' };

function openFullscreen(event: MouseEvent<HTMLButtonElement>) {
  const frame = event.currentTarget.closest('.camera-card')?.querySelector('.camera-frame');
  void frame?.requestFullscreen?.();
}

interface FeedCardProps {
  camera: Camera;
  state: FeedState;
  fps?: number | null;
  children: ReactNode;
  overlay?: ReactNode;
  actions?: ReactNode;
}

function FeedCard({ camera, state, fps, children, overlay, actions }: FeedCardProps) {
  const Icon = camera.kind === 'remote' ? Smartphone : CameraIcon;
  return (
    <article className="glass-panel camera-card">
      <div className="camera-frame">
        {children}
        {state === 'connecting' && <p className="camera-overlay">Conectando...</p>}
        {state === 'offline' && overlay}
      </div>
      <div className="camera-meta">
        <div className="entity-main">
          <span className="entity-icon"><Icon size={20} /></span>
          <div className="entity-copy">
            <h3>{camera.name}</h3>
            <p className={`camera-status camera-status-${state}`}>
              {STATE_LABEL[state]}
              {state === 'live' && fps != null && <span className="camera-fps"> · {fps} fps</span>}
            </p>
          </div>
        </div>
        <div className="entity-actions">
          {actions}
          <button
            type="button"
            className="icon-button icon-button-edit"
            onClick={openFullscreen}
            disabled={state !== 'live'}
            aria-label={`Ver ${camera.name} en pantalla completa`}
            title="Pantalla completa"
          >
            <Maximize2 size={18} />
          </button>
        </div>
      </div>
    </article>
  );
}

/** Webcam connected to the server, served by the API as MJPEG. */
function ServerFeed({ camera }: { camera: Camera }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<FeedState>('connecting');

  const reconnect = () => {
    setState('connecting');
    setAttempt((current) => current + 1);
  };

  return (
    <FeedCard
      camera={camera}
      state={state}
      overlay={(
        <div className="camera-overlay">
          <VideoOff size={28} />
          <p>La cámara no responde.</p>
          <button type="button" className="button button-quiet" onClick={reconnect}>
            <RefreshCw size={16} /> Reintentar
          </button>
        </div>
      )}
      actions={(
        <a
          className="icon-button icon-button-download"
          href={getCameraSnapshotUrl(camera.source)}
          download={`camara-servidor-${camera.source}.jpg`}
          aria-label={`Guardar foto de ${camera.name}`}
          title={`Guardar foto de ${camera.name}`}
        >
          <Download size={18} />
        </a>
      )}
    >
      {state !== 'offline' && (
        <img
          key={attempt}
          src={getCameraStreamUrl(camera.source, attempt)}
          alt={`Video en vivo de ${camera.name}`}
          onLoad={() => setState('live')}
          onError={() => setState('offline')}
        />
      )}
    </FeedCard>
  );
}

/** Camera a person is sending from their browser, received through MediaMTX. */
function RemoteFeed({ camera }: { camera: Camera }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<FeedState>('connecting');
  const [fps, setFps] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let session: Awaited<ReturnType<typeof watchCamera>> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let statsTimer: ReturnType<typeof setInterval> | undefined;

    const connect = async () => {
      try {
        const current = await watchCamera(camera.source, (stream) => {
          if (videoRef.current) videoRef.current.srcObject = stream;
        });
        if (!active) {
          current.close();
          return;
        }
        session = current;
        current.peer.addEventListener('connectionstatechange', () => {
          const peerState = current.peer.connectionState;
          if (peerState === 'connected') setState('live');
          if (peerState === 'failed' || peerState === 'disconnected') retry();
        });
        statsTimer = setInterval(() => void measureFps(current.peer).then((value) => active && setFps(value)), 1000);
      } catch {
        retry();
      }
    };

    // If the person's WiFi drops for a moment, keep trying while they are still listed.
    const retry = () => {
      if (!active) return;
      clearInterval(statsTimer);
      session?.close();
      session = null;
      setState('offline');
      setFps(null);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        if (!active) return;
        setState('connecting');
        void connect();
      }, RETRY_MS);
    };

    void connect();
    return () => {
      active = false;
      clearTimeout(retryTimer);
      clearInterval(statsTimer);
      session?.close();
    };
  }, [camera.source]);

  return (
    <FeedCard
      camera={camera}
      state={state}
      fps={fps}
      overlay={(
        <div className="camera-overlay">
          <VideoOff size={28} />
          <p>Se perdió la señal. Reconectando...</p>
        </div>
      )}
    >
      <video ref={videoRef} autoPlay muted playsInline />
    </FeedCard>
  );
}

export default function CameraWall() {
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    const load = () => getCameras(controller.signal)
      .then((list) => {
        setCameras(list);
        setError('');
      })
      .catch((requestError: unknown) => {
        if (requestError instanceof DOMException && requestError.name === 'AbortError') return;
        setError(requestError instanceof Error ? requestError.message : 'No se pudieron cargar las cámaras.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [reloadKey]);

  const reload = () => {
    setIsLoading(true);
    setError('');
    setReloadKey((key) => key + 1);
  };

  const remoteCount = cameras.filter((camera) => camera.kind === 'remote').length;

  return (
    <AppShell>
      <main className="cameras-page">
        <div className="section-heading">
          <div>
            <p className="eyebrow">En vivo</p>
            <h2>Cámaras <span>{cameras.length}</span></h2>
          </div>
          <Link to="/transmit" className="button button-primary">
            <Radio size={18} /> Transmitir mi cámara
          </Link>
        </div>
        <StatusNotice
          loading={isLoading && !cameras.length}
          error={error}
          empty={!cameras.length}
          emptyMessage="No hay cámaras conectadas."
          onRetry={reload}
        />
        {!error && !remoteCount && !isLoading && (
          <p className="camera-hint">
            Para sumar una cámara, abre <strong>{window.location.origin}/transmit</strong> desde un celular o computadora en la misma red.
          </p>
        )}
        {cameras.length > 0 && (
          <div className="camera-grid">
            {cameras.map((camera) => (
              camera.kind === 'remote'
                ? <RemoteFeed key={camera.id} camera={camera} />
                : <ServerFeed key={camera.id} camera={camera} />
            ))}
          </div>
        )}
      </main>
    </AppShell>
  );
}
