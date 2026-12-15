import { useEffect, useRef, useState } from 'react';
import { measureFps, watchCamera } from '../services/webrtc';
import type { WebRtcSession } from '../services/webrtc';

export type FeedState = 'connecting' | 'live' | 'offline';

const RETRY_MS = 2000;

/**
 * Watches a camera over WebRTC and keeps trying until it is available:
 * if the person has not started yet, or their WiFi drops, it reconnects by itself.
 */
export function useCameraStream(path: string) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<FeedState>('connecting');
  const [fps, setFps] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let session: WebRtcSession | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let statsTimer: ReturnType<typeof setInterval> | undefined;

    // "Live" only once frames are actually being shown, not just when the connection opens.
    const video = videoRef.current;
    const onPlaying = () => {
      if (active) setState('live');
    };
    video?.addEventListener('playing', onPlaying);

    const connect = async () => {
      try {
        const current = await watchCamera(path, (stream) => {
          if (videoRef.current) videoRef.current.srcObject = stream;
        });
        if (!active) {
          current.close();
          return;
        }
        session = current;
        current.peer.addEventListener('connectionstatechange', () => {
          const peerState = current.peer.connectionState;
          if (peerState === 'failed' || peerState === 'disconnected') retry();
        });
        statsTimer = setInterval(() => void measureFps(current.peer).then((value) => active && setFps(value)), 1000);
      } catch {
        retry();
      }
    };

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
      video?.removeEventListener('playing', onPlaying);
      clearTimeout(retryTimer);
      clearInterval(statsTimer);
      session?.close();
    };
  }, [path]);

  return { videoRef, state, fps };
}
