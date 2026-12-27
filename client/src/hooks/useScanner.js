import { useState, useRef, useEffect, useCallback } from 'react';

// `paused`: keep the camera running but ignore decodes (e.g. while a result
// card or a dialog is showing), so a tag left in view doesn't fire again.
export default function useScanner({ onDecode, autoStart = false, paused = false } = {}) {
  const videoRef = useRef(null);
  const readerRef = useRef(null);
  const streamRef = useRef(null);
  const lastScannedRef = useRef({ text: null, timestamp: 0 });
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // Shared by both decoders: drops decodes while paused and repeats of the
  // same code within a second.
  const handleDecoded = useCallback((text) => {
    if (!text || pausedRef.current) return;
    const now = Date.now();
    if (lastScannedRef.current.text === text && now - lastScannedRef.current.timestamp < 1000) return;
    lastScannedRef.current = { text, timestamp: now };
    if (onDecode) onDecode(text);
  }, [onDecode]);

  const [cameraAvailable, setCameraAvailable] = useState(null); // null = checking, true = available, false = denied/unavailable
  const [isScanning, setIsScanning] = useState(false);

  const request = useRef(0);
  const [nativeFailed, setNativeFailed] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const stopScanner = useCallback(() => {
    request.current++;
    setRequesting(false);
    setIsScanning(false);
    if (readerRef.current) {
      try {
        readerRef.current.reset();
      } catch {
        // ignore
      }
      readerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startScanner = useCallback(async () => {
    stopScanner();
    const attempt = request.current;
    setCameraError('');
    lastScannedRef.current = { text: null, timestamp: 0 };

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Use a browser with camera support over HTTPS.');
      setCameraAvailable(false);
      return;
    }

    setRequesting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { 
          facingMode: 'environment',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          advanced: [{ focusMode: 'continuous' }]
        }
      });
      if (attempt !== request.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (attempt !== request.current) return;
        stopScanner();
        setCameraError('The camera disconnected. Reconnect it and try again.');
      });
      setCameraAvailable(true);
      setIsScanning(true);
    } catch (err) {
      if (attempt !== request.current) return;
      setCameraError(err.name === 'NotAllowedError' ? 'Allow camera access in site settings, then try again.'
        : err.name === 'NotFoundError' ? 'Connect a camera or enter the code manually.'
        : 'Close other apps using the camera and try again.');
      setCameraAvailable(false);
      setIsScanning(false);
    } finally {
      if (request.current === attempt) setRequesting(false);
    }
  }, [stopScanner]);

  const resetScannerState = useCallback(() => {
    lastScannedRef.current = { text: null, timestamp: 0 };
  }, []);

  // Start decoder once video element is mounted and camera stream is ready
  useEffect(() => {
    if (!isScanning || !streamRef.current || !videoRef.current) return;

    const videoElem = videoRef.current;
    const attempt = request.current;
    const failed = () => {
      if (request.current !== attempt) return;
      stopScanner();
      setCameraError('Could not start the reader. Retry or enter the code manually.');
    };
    if (videoElem.srcObject !== streamRef.current) {
      videoElem.srcObject = streamRef.current;
      videoElem.setAttribute('playsinline', 'true');
      videoElem.setAttribute('muted', 'true');
      videoElem.play().catch(failed);
    }

    // Use Native BarcodeDetector if available (Ultra-fast, hardware accelerated, handles all formats effortlessly)
    let detector;
    try {
      if (window.BarcodeDetector && !nativeFailed) detector = new window.BarcodeDetector();
    } catch { /* Use ZXing when the native API is unavailable. */ }
    if (detector) {
      let isLooping = true;
      let failures = 0;
      let timeoutId;

      const detectLoop = async () => {
        if (!isLooping) return;
        try {
          // Skip the detection work entirely while paused.
          if (!pausedRef.current && videoElem.readyState >= 2) {
            const barcodes = await detector.detect(videoElem);
            failures = 0;
            if (isLooping && barcodes.length > 0) handleDecoded(barcodes[0].rawValue);
          }
        } catch {
          // One error is transient; a detector that keeps failing (some
          // browsers offer one that can't read anything) is replaced by ZXing.
          failures += 1;
          if (isLooping && failures >= 10) {
            setNativeFailed(true);
            return;
          }
        }
        
        if (isLooping) {
          // Check roughly every 200ms
          timeoutId = setTimeout(() => {
            requestAnimationFrame(detectLoop);
          }, 200);
        }
      };

      detectLoop();

      readerRef.current = {
        reset: () => {
          isLooping = false;
          clearTimeout(timeoutId);
        }
      };
      
      return () => {
        if (readerRef.current) {
          readerRef.current.reset();
          readerRef.current = null;
        }
      };
    }

    // Fallback: ZXing Javascript Library, downloaded only now that a camera
    // is running without a native detector (it's large, and manual serial
    // lookup never needs it).
    let cancelled = false;
    let stopWaiting = null;
    import('@zxing/library').then(({ BrowserMultiFormatReader, DecodeHintType, BarcodeFormat }) => {
      if (cancelled || readerRef.current) return;
      const hints = new Map();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.AZTEC,
        BarcodeFormat.CODABAR,
        BarcodeFormat.CODE_39,
        BarcodeFormat.CODE_93,
        BarcodeFormat.CODE_128,
        BarcodeFormat.DATA_MATRIX,
        BarcodeFormat.EAN_8,
        BarcodeFormat.EAN_13,
        BarcodeFormat.ITF,
        BarcodeFormat.MAXICODE,
        BarcodeFormat.PDF_417,
        BarcodeFormat.QR_CODE,
        BarcodeFormat.RSS_14,
        BarcodeFormat.RSS_EXPANDED,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.UPC_EAN_EXTENSION
      ]);
      hints.set(DecodeHintType.TRY_HARDER, true);

      const reader = new BrowserMultiFormatReader(hints);
      reader.timeBetweenDecodingAttempts = 350; // Slower interval for all formats to save CPU
      readerRef.current = reader;

      // Decode the video this hook already plays. ZXing's own video setup
      // waits for a 'playing' event, which never comes when the picture
      // started before this chunk finished downloading (the usual case on
      // phones), and then nothing is ever read.
      const decode = () => {
        if (cancelled) return;
        reader.decodeContinuously(videoElem, result => {
          if (!cancelled && result) handleDecoded(result.getText());
        });
      };
      if (!videoElem.paused && videoElem.readyState >= 2) decode();
      else {
        videoElem.addEventListener('playing', decode, { once: true });
        stopWaiting = () => videoElem.removeEventListener('playing', decode);
      }
    }).catch(() => { if (!cancelled) failed(); });

    return () => {
      cancelled = true;
      stopWaiting?.();
      if (readerRef.current) {
        try {
          readerRef.current.reset();
        } catch {
          // ignore
        }
        readerRef.current = null;
      }
    };
  }, [isScanning, handleDecoded, stopScanner, nativeFailed]);

  useEffect(() => {
    if (autoStart) {
      startScanner();
    }
    return () => {
      stopScanner();
    };
  }, [startScanner, stopScanner, autoStart]);

  return {
    videoRef, requesting, cameraError,
    cameraAvailable,
    isScanning,
    startScanner,
    stopScanner,
    resetScannerState
  };
}
