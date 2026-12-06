import { getDataSaverEnabled } from './preferences';

export async function acquireBestCameraStream(options: {
  facingMode: 'user' | 'environment';
  includeAudio: boolean;
  mode?: 'call' | 'photo';
  dataSaver?: boolean;
}): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera/microphone access is unavailable on this device.');
  }

  const dataSaver = options.dataSaver ?? getDataSaverEnabled();

  const audioConstraint: boolean | MediaTrackConstraints = options.includeAudio
    ? {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      }
    : false;

  const tiers: MediaTrackConstraints[] =
    options.mode === 'photo'
      ? dataSaver
        ? [
            {
              facingMode: options.facingMode,
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            {
              facingMode: options.facingMode,
            },
          ]
        : [
            {
              facingMode: options.facingMode,
              width: { ideal: 3840 },
              height: { ideal: 2160 },
            },
            {
              facingMode: options.facingMode,
              width: { ideal: 2560 },
              height: { ideal: 1440 },
            },
            {
              facingMode: options.facingMode,
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            {
              facingMode: options.facingMode,
            },
          ]
      : dataSaver
      ? [
          {
            facingMode: options.facingMode,
            width: { ideal: 960 },
            height: { ideal: 540 },
            frameRate: { ideal: 24, max: 24 },
          },
          {
            facingMode: options.facingMode,
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 20, max: 24 },
          },
          {
            facingMode: options.facingMode,
          },
        ]
      : [
          {
            facingMode: options.facingMode,
            width: { ideal: 2560 },
            height: { ideal: 1440 },
            frameRate: { ideal: 60, max: 60 },
          },
          {
            facingMode: options.facingMode,
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 30, max: 60 },
          },
          {
            facingMode: options.facingMode,
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          {
            facingMode: options.facingMode,
          },
        ];

  let lastError: unknown;
  for (const videoTier of tiers) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoTier,
        audio: audioConstraint,
      });
      stream.getVideoTracks().forEach((track) => {
        try {
          if ('contentHint' in track) {
            track.contentHint = 'motion';
          }
        } catch {
          // Ignore unsupported contentHint
        }
      });
      return stream;
    } catch (err) {
      lastError = err;
      if (
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' ||
          err.name === 'NotFoundError' ||
          err.name === 'SecurityError')
      ) {
        throw err;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Could not initialize HD camera stream.');
}

export async function acquireBestDisplayStream(options?: {
  dataSaver?: boolean;
}): Promise<MediaStream> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
    throw new Error(
      'Screen sharing is not supported in this browser. Please try Chrome, Edge, or Firefox on desktop.'
    );
  }

  const dataSaver = options?.dataSaver ?? getDataSaverEnabled();

  const hdVideoConstraints = (
    dataSaver
      ? {
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 },
          frameRate: { ideal: 15, max: 20 },
          cursor: 'always',
        }
      : {
          width: { ideal: 2560, max: 3840 },
          height: { ideal: 1440, max: 2160 },
          frameRate: { ideal: 60, max: 60 },
          cursor: 'always',
        }
  ) as MediaTrackConstraints;

  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: hdVideoConstraints,
      audio: audioConstraints,
    });
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === 'NotAllowedError' || err.name === 'AbortError')
    ) {
      throw err;
    }
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: hdVideoConstraints,
        audio: false,
      });
    } catch (err2) {
      if (
        err2 instanceof DOMException &&
        (err2.name === 'NotAllowedError' || err2.name === 'AbortError')
      ) {
        throw err2;
      }
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
    }
  }

  stream.getVideoTracks().forEach((track) => {
    try {
      if ('contentHint' in track) {
        track.contentHint = 'detail';
      }
    } catch {
      // Ignore unsupported contentHint
    }
  });

  return stream;
}

export async function boostSenderVideoQuality(
  pc: RTCPeerConnection,
  options: { maxBitrateBps: number; contentHint: 'motion' | 'detail'; maxFramerate?: number }
): Promise<void> {
  const senders = pc.getSenders();
  const targetFps =
    options.maxFramerate ?? (options.maxBitrateBps <= 1_800_000 ? 24 : 60);
  for (const sender of senders) {
    const track = sender.track;
    if (!track || track.kind !== 'video') continue;

    try {
      if ('contentHint' in track) {
        track.contentHint = options.contentHint;
      }
    } catch {
      // Ignore
    }

    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0] = {
        ...params.encodings[0],
        maxBitrate: options.maxBitrateBps,
        scaleResolutionDownBy: 1,
        maxFramerate: targetFps,
      };
      (params as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference =
        'maintain-resolution';
      await sender.setParameters(params);
    } catch {
      // Some WebView/browser builds restrict setParameters on certain codecs
    }
  }
}

export function formatResolutionBadge(videoEl: HTMLVideoElement | null): string | null {
  if (!videoEl || !videoEl.videoHeight) return null;
  const h = Math.min(videoEl.videoWidth || videoEl.videoHeight, videoEl.videoHeight);
  const maxSide = Math.max(videoEl.videoWidth || 0, videoEl.videoHeight || 0);
  if (h >= 2160 || maxSide >= 3840) return '4K UHD';
  if (h >= 1440 || maxSide >= 2560) return '1440p QHD';
  if (h >= 1080 || maxSide >= 1920) return '1080p HD';
  if (h >= 720 || maxSide >= 1280) return '720p HD';
  return null;
}
