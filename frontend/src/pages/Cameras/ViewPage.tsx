import { useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useCameraStream } from '../../hooks/useCameraStream';

/**
 * Only the video of one camera, filling the window: for an OBS "Browser" source.
 * Transparent while there is no signal, and it waits until the person starts sending.
 *   /view/cam/ana-x7k2m9          fit the whole image
 *   /view/cam/ana-x7k2m9?fit=cover fill the frame, cropping the edges
 */
export default function ViewPage() {
  const path = useParams()['*'] ?? '';
  const [params] = useSearchParams();
  const { videoRef, state } = useCameraStream(path);

  useEffect(() => {
    document.documentElement.classList.add('view-mode');
    return () => document.documentElement.classList.remove('view-mode');
  }, []);

  return (
    <main className="view-page">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={params.get('fit') === 'cover' ? 'view-cover' : undefined}
        style={{ visibility: state === 'live' ? 'visible' : 'hidden' }}
      />
    </main>
  );
}
