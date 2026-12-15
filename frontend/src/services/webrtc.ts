/**
 * WebRTC with MediaMTX, video only.
 * - publishCamera: sends this device's camera (WHIP).
 * - watchCamera: receives a camera someone is sending (WHEP).
 * Signaling goes through nginx at /media/; the video goes straight to MediaMTX.
 */

const MEDIA_URL = '/media';
const ICE_GATHERING_TIMEOUT_MS = 2000;

export const TARGET_FPS = 30;
const MAX_BITRATE = 2_500_000; // 2.5 Mbps: stable 720p at 30 fps on a home WiFi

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

async function negotiate(peer: RTCPeerConnection, endpoint: string): Promise<string | null> {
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

  await peer.setRemoteDescription({ type: 'answer', sdp: await response.text() });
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

export async function publishCamera(path: string, stream: MediaStream): Promise<WebRtcSession> {
  const [track] = stream.getVideoTracks();
  if (!track) throw new Error('No hay video para enviar.');

  // Keeps the motion smooth: if the network gets slow, lower resolution before frame rate.
  track.contentHint = 'motion';

  const peer = new RTCPeerConnection();
  const transceiver = peer.addTransceiver(track, {
    direction: 'sendonly',
    streams: [stream],
    sendEncodings: [{ maxBitrate: MAX_BITRATE, maxFramerate: TARGET_FPS }],
  });

  try {
    const sessionUrl = await negotiate(peer, `${mediaPath(path)}/whip`);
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

/** Frames per second actually sent or received, measured by the browser. */
export async function measureFps(peer: RTCPeerConnection): Promise<number | null> {
  const stats = await peer.getStats();
  for (const report of stats.values()) {
    if ((report.type === 'outbound-rtp' || report.type === 'inbound-rtp') && report.kind === 'video') {
      return typeof report.framesPerSecond === 'number' ? Math.round(report.framesPerSecond) : null;
    }
  }
  return null;
}
