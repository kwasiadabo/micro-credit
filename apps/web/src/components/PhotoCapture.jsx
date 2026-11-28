import { useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, RefreshCw } from 'lucide-react';
import { Button, Modal } from './ui.jsx';

const MAX_SIDE = 900; // px — plenty for a profile photo, small on mobile data

/** Downscale any image source to a JPEG File (keeps uploads small and strips camera metadata). */
async function toJpeg(source, width, height) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  return new File([blob], `customer-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
}

async function fileToJpeg(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (bitmap) return toJpeg(bitmap, bitmap.width, bitmap.height);
  // Fallback for browsers without createImageBitmap options
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = URL.createObjectURL(file);
  });
  return toJpeg(img, img.naturalWidth, img.naturalHeight);
}

/** Live webcam only works on secure origins (HTTPS / localhost); phones on plain http use the camera app. */
const canUseWebcam = () => typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
const isTouch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

/**
 * Take a customer's photo: device camera (phones/tablets), live webcam (computers), or a file.
 * Calls onCapture(file: JPEG File) when the user confirms.
 */
export default function PhotoCapture({ open, onClose, onCapture, saving, title = 'Customer photo' }) {
  const videoRef = useRef(null);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  const [stream, setStream] = useState(null);
  const [shot, setShot] = useState(null); // { file, url }
  const [error, setError] = useState(null);
  const webcam = canUseWebcam() && !isTouch();

  const stop = () => {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  };

  useEffect(() => {
    if (!open) {
      stop();
      setShot(null);
      setError(null);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);
  useEffect(() => () => shot && URL.revokeObjectURL(shot.url), [shot]);
  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
  }, [stream]);

  async function startWebcam() {
    setError(null);
    try {
      setStream(await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false }));
    } catch (e) {
      setError(e.name === 'NotAllowedError' ? 'Camera permission was refused. Allow camera access in the browser, or choose a file.' : 'No camera found. Choose a file instead.');
    }
  }

  async function snap() {
    const v = videoRef.current;
    const file = await toJpeg(v, v.videoWidth, v.videoHeight);
    stop();
    setShot({ file, url: URL.createObjectURL(file) });
  }

  async function picked(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/')) return setError('Choose an image file.');
    try {
      const file = await fileToJpeg(f);
      setShot({ file, url: URL.createObjectURL(file) });
      setError(null);
    } catch {
      setError('That image could not be read. Try another photo.');
    }
  }

  const footer = shot ? (
    <>
      <Button variant="secondary" icon={RefreshCw} onClick={() => setShot(null)}>Retake</Button>
      <Button loading={saving} onClick={() => onCapture(shot.file)}>Use photo</Button>
    </>
  ) : stream ? (
    <>
      <Button variant="secondary" onClick={stop}>Cancel</Button>
      <Button icon={Camera} onClick={snap}>Capture</Button>
    </>
  ) : null;

  return (
    <Modal open={open} onClose={() => { stop(); onClose(); }} title={title} footer={footer}>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={picked} />
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={picked} />
      {shot ? (
        <img src={shot.url} alt="Captured" className="mx-auto max-h-[55vh] rounded-lg object-contain" />
      ) : stream ? (
        <video ref={videoRef} autoPlay playsInline muted className="mx-auto max-h-[55vh] w-full rounded-lg bg-black object-contain" />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Take a clear, front-facing photo of the customer in good light.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {webcam ? (
              <Button icon={Camera} onClick={startWebcam}>Use camera</Button>
            ) : (
              <Button icon={Camera} onClick={() => cameraRef.current?.click()}>Take photo</Button>
            )}
            <Button variant="secondary" icon={ImageUp} onClick={() => fileRef.current?.click()}>Choose a file</Button>
          </div>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
    </Modal>
  );
}
