import { useEffect, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Maximize2, QrCode, Radio, Smartphone, VideoOff } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { AppShell } from '../../components/AppShell';
import { CopyLinkButton } from '../../components/CopyLinkButton';
import { StatusNotice } from '../../components/StatusNotice';
import { useAppConfig } from '../../hooks/useAppConfig';
import { useCameraStream } from '../../hooks/useCameraStream';
import type { FeedState } from '../../hooks/useCameraStream';
import { getCameras, getTransmitUrl, getViewUrl } from '../../services/cameras';
import type { Camera } from '../../services/cameras';

const REFRESH_MS = 3000; // new cameras appear on their own

const STATE_LABEL: Record<FeedState, string> = { connecting: 'Conectando', live: 'En vivo', offline: 'Sin señal' };

function openFullscreen(event: MouseEvent<HTMLButtonElement>) {
  const frame = event.currentTarget.closest('.camera-card')?.querySelector('.camera-frame');
  void frame?.requestFullscreen?.();
}

interface FeedCardProps {
  camera: Camera;
  state: FeedState;
  fps?: number | null;
  viewUrl: string | null;
  children: ReactNode;
  overlay?: ReactNode;
}

function FeedCard({ camera, state, fps, viewUrl, children, overlay }: FeedCardProps) {
  return (
    <article className="glass-panel camera-card">
      <div className="camera-frame">
        {children}
        {state === 'connecting' && <p className="camera-overlay">Conectando...</p>}
        {state === 'offline' && overlay}
      </div>
      <div className="camera-meta">
        <div className="entity-main">
          <span className="entity-icon"><Smartphone size={20} /></span>
          <div className="entity-copy">
            <h3>{camera.name}</h3>
            <p className={`camera-status camera-status-${state}`}>
              {STATE_LABEL[state]}
              {state === 'live' && fps != null && <span className="camera-fps"> · {fps} fps</span>}
            </p>
          </div>
        </div>
        <div className="entity-actions">
          <CopyLinkButton url={viewUrl} label={`Copiar enlace de ${camera.name} para OBS`} />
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

/** Camera a person is sending from their browser, received through MediaMTX. */
function CameraFeed({ camera, viewUrl }: { camera: Camera; viewUrl: string | null }) {
  const { videoRef, state, fps } = useCameraStream(camera.path);

  return (
    <FeedCard
      camera={camera}
      state={state}
      fps={fps}
      viewUrl={viewUrl}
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

/** QR code another person scans to open the transmit page on their phone. */
function TransmitQr({ url }: { url: string }) {
  return (
    <aside className="glass-panel transmit-qr">
      <div className="transmit-qr-code">
        <QRCodeSVG value={url} size={148} marginSize={2} title="Código QR para transmitir una cámara" />
      </div>
      <div className="entity-copy">
        <p className="eyebrow"><QrCode size={14} /> Suma tu cámara</p>
        <h3>Escanea para transmitir</h3>
        <p>Apunta la cámara del celular a este código. Debe estar en la misma red WiFi. La primera vez, acepta el aviso del certificado.</p>
        <code>{url}</code>
      </div>
      <CopyLinkButton url={url} label="Copiar enlace para transmitir" />
    </aside>
  );
}

export default function CameraWall() {
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const config = useAppConfig();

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
        {config && <TransmitQr url={getTransmitUrl(config)} />}
        <StatusNotice
          loading={isLoading && !cameras.length}
          error={error}
          empty={false}
          emptyMessage=""
          onRetry={reload}
        />
        {!error && !cameras.length && !isLoading && (
          <p className="camera-hint">
            Todavía no hay cámaras transmitiendo. Para sumar una, escanea el código QR desde un celular en la misma red.
          </p>
        )}
        {cameras.length > 0 && (
          <div className="camera-grid">
            {cameras.map((camera) => (
              <CameraFeed key={camera.id} camera={camera} viewUrl={config ? getViewUrl(camera.path, config) : null} />
            ))}
          </div>
        )}
      </main>
    </AppShell>
  );
}
