import { useCallback, useEffect, useState, type RefObject } from 'react';

/** Safari's AirPlay additions to the video element. */
type AirPlayVideo = HTMLVideoElement & {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
};

/** How long the AirPlay device has to stay away before the video counts as back on this screen. */
const AIRPLAY_END_GRACE_MS = 3000;

export const airPlaySupported = typeof window !== 'undefined' && 'WebKitPlaybackTargetAvailabilityEvent' in window;

/**
 * AirPlay for the video element (Safari on Mac, iPhone and iPad). `available` turns true once an
 * AirPlay device is on the network; `active` while the video is being sent to one.
 */
export function useAirPlay(videoRef: RefObject<HTMLVideoElement | null>) {
  const [available, setAvailable] = useState(false);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const video = videoRef.current as AirPlayVideo | null;
    if (!video || !airPlaySupported) return;
    video.setAttribute('x-webkit-airplay', 'allow');
    const onAvailability = (e: Event) => setAvailable((e as Event & { availability?: string }).availability === 'available');
    // Loading a new stream (which turning AirPlay on or off does, see usePlaybackStream) drops the
    // device for a moment. Counting that as AirPlay ending would load the stream again, which drops
    // the device again, back and forth. So AirPlay only ends once the device has stayed away.
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const onWireless = () => {
      clearTimeout(leaving);
      if (video.webkitCurrentPlaybackTargetIsWireless) setActive(true);
      else leaving = setTimeout(() => setActive(false), AIRPLAY_END_GRACE_MS);
    };
    video.addEventListener('webkitplaybacktargetavailabilitychanged', onAvailability);
    video.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWireless);
    return () => {
      clearTimeout(leaving);
      video.removeEventListener('webkitplaybacktargetavailabilitychanged', onAvailability);
      video.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWireless);
    };
  }, [videoRef]);

  /** Opens the system's device list. Has to be called from a click. */
  const pick = useCallback(() => {
    (videoRef.current as AirPlayVideo | null)?.webkitShowPlaybackTargetPicker?.();
  }, [videoRef]);

  return { available, active, pick };
}
