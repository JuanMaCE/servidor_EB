/**
 * WebRTC with MediaMTX, video only.
 * - publishCamera: sends this device's camera (WHIP).
 * - watchCamera: receives a camera someone is sending (WHEP).
 * Signaling goes through nginx at /media/; the video goes straight to MediaMTX.
 */

const MEDIA_URL = '/media';
const ICE_GATHERING_TIMEOUT_MS = 2000;

export const TARGET_FPS = 30;

export type Quality = '480p' | '720p' | '1080p';

interface QualitySettings {
  label: string;
  width: number;
  height: number;
  /** Upper limit; the browser uses less when the image is simple or the network is busy. */
  maxBitrate: number;
  /** A LAN has room: start near the target instead of WebRTC's default 320x180. */
  startBitrateKbps: number;
}

export const QUALITIES: Record<Quality, QualitySettings> = {
  '480p': { label: '480p · usa menos red', width: 854, height: 480, maxBitrate: 1_200_000, startBitrateKbps: 800 },
  '720p': { label: '720p · recomendada', width: 1280, height: 720, maxBitrate: 2_500_000, startBitrateKbps: 1500 },
  '1080p': { label: '1080p (1920×1080) · máxima', width: 1920, height: 1080, maxBitrate: 5_000_000, startBitrateKbps: 3000 },
};

export const DEFAULT_QUALITY: Quality = '720p';

export interface WebRtcSession {
  peer: RTCPeerConnection;
  close: () => void;
}

/** Waits until local network candidates are known; on a LAN this takes milliseconds. */
function waitForIceGathering(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      peer.removeEventListener('icegatheringstatechange', onChange);
      clearTimeout(timer);
      resolve();
    };
    const onChange = () => {
      if (peer.iceGatheringState === 'complete') done();
    };
    const timer = setTimeout(done, ICE_GATHERING_TIMEOUT_MS);
    peer.addEventListener('icegatheringstatechange', onChange);
  });
}

/**
 * WebRTC starts at ~300 kbps and takes ~20 s to reach 720p. On a local network that
 * caution is not needed, so tell Chrome-based browsers to start higher. Other
 * browsers ignore this parameter.
 */
function withStartBitrate(sdp: string, startKbps: number): string {
  const lines = sdp.split('\r\n');
  const videoPayloads = new Set<string>();
  let inVideo = false;
  for (const line of lines) {
    if (line.startsWith('m=')) inVideo = line.startsWith('m=video');
    const match = inVideo && /^a=rtpmap:(\d+) (VP8|VP9|H264|AV1)\//i.exec(line);
    if (match) videoPayloads.add(match[1]);
  }
  const withFmtp = new Set<string>();
  const result = lines.map((line) => {
    const match = /^a=fmtp:(\d+) (.*)$/.exec(line);
    if (!match || !videoPayloads.has(match[1])) return line;
    withFmtp.add(match[1]);
    return `${line};x-google-start-bitrate=${startKbps}`;
  });
  // Codecs without an fmtp line (VP8) get one after their rtpmap.
  return result.flatMap((line) => {
    const match = /^a=rtpmap:(\d+) /.exec(line);
    if (match && videoPayloads.has(match[1]) && !withFmtp.has(match[1])) {
      return [line, `a=fmtp:${match[1]} x-google-start-bitrate=${startKbps}`];
    }
    return [line];
  }).join('\r\n');
}

async function negotiate(peer: RTCPeerConnection, endpoint: string, startKbps?: number): Promise<string | null> {
  await peer.setLocalDescription(await peer.createOffer());
  await waitForIceGathering(peer);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp' },
    body: peer.localDescription?.sdp,
  });
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? 'La cámara ya no está transmitiendo.'
        : `El servidor de video respondió con el estado ${response.status}.`,
    );
  }

  const answer = await response.text();
  await peer.setRemoteDescription({ type: 'answer', sdp: startKbps ? withStartBitrate(answer, startKbps) : answer });
  const location = response.headers.get('Location');
  return location ? new URL(location, window.location.href).href : null;
}

function sessionFor(peer: RTCPeerConnection, sessionUrl: string | null): WebRtcSession {
  return {
    peer,
    close: () => {
      peer.close();
      // Tell MediaMTX right away instead of waiting for the connection to time out.
      if (sessionUrl) void fetch(sessionUrl, { method: 'DELETE', keepalive: true }).catch(() => undefined);
    },
  };
}

function mediaPath(path: string): string {
  return `${MEDIA_URL}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export async function publishCamera(path: string, stream: MediaStream, quality: Quality): Promise<WebRtcSession> {
  const settings = QUALITIES[quality];
  const [track] = stream.getVideoTracks();
  if (!track) throw new Error('No hay video para enviar.');

  // Keeps the motion smooth: if the network gets slow, lower resolution before frame rate.
  track.contentHint = 'motion';

  const peer = new RTCPeerConnection();
  const transceiver = peer.addTransceiver(track, {
    direction: 'sendonly',
    streams: [stream],
    sendEncodings: [{ maxBitrate: settings.maxBitrate, maxFramerate: TARGET_FPS }],
  });

  try {
    const sessionUrl = await negotiate(peer, `${mediaPath(path)}/whip`, settings.startBitrateKbps);
    const parameters = transceiver.sender.getParameters();
    parameters.degradationPreference = 'maintain-framerate';
    await transceiver.sender.setParameters(parameters).catch(() => undefined);
    return sessionFor(peer, sessionUrl);
  } catch (error) {
    peer.close();
    throw error;
  }
}

export async function watchCamera(path: string, onStream: (stream: MediaStream) => void): Promise<WebRtcSession> {
  const peer = new RTCPeerConnection();
  peer.addTransceiver('video', { direction: 'recvonly' });
  peer.addEventListener('track', (event) => {
    onStream(event.streams[0] ?? new MediaStream([event.track]));
  });

  try {
    const sessionUrl = await negotiate(peer, `${mediaPath(path)}/whep`);
    return sessionFor(peer, sessionUrl);
  } catch (error) {
    peer.close();
    throw error;
  }
}

export interface VideoStats {
  fps: number | null;
  width: number | null;
  height: number | null;
  /** Why the browser is sending less than asked: 'bandwidth' (network), 'cpu' (device), or 'none'. */
  limitation: string | null;
}

/** What is actually being sent or received, measured by the browser. */
export async function measureVideo(peer: RTCPeerConnection): Promise<VideoStats> {
  const stats = await peer.getStats();
  for (const report of stats.values()) {
    if ((report.type === 'outbound-rtp' || report.type === 'inbound-rtp') && report.kind === 'video') {
      const number = (value: unknown) => (typeof value === 'number' ? Math.round(value) : null);
      return {
        fps: number(report.framesPerSecond),
        width: number(report.frameWidth),
        height: number(report.frameHeight),
        limitation: typeof report.qualityLimitationReason === 'string' ? report.qualityLimitationReason : null,
      };
    }
  }
  return { fps: null, width: null, height: null, limitation: null };
}

export async function measureFps(peer: RTCPeerConnection): Promise<number | null> {
  return (await measureVideo(peer)).fps;
}
