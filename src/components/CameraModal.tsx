import { Camera, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PendingAttachment } from '../types/genius.ts';

interface CameraModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (attachment: PendingAttachment) => void;
}

export function CameraModal({ open, onClose, onCapture }: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!open) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setReady(false);
      return;
    }

    let cancelled = false;
    async function startCamera() {
      setError(null);
      setReady(false);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Live camera preview is unavailable in this browser.');
        }
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setReady(true);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Camera access was denied. You can also upload a photo from your device.'
        );
      }
    }

    startCamera();
    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open, facingMode]);

  if (!open) return null;

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const base64Data = dataUrl.split(',')[1] || '';
    const byteSize = Math.round((base64Data.length * 3) / 4);
    onCapture({
      id: `cam_${Date.now()}`,
      name: `camera-capture-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: byteSize,
      kind: 'image',
      base64Data,
      previewUrl: dataUrl,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#211B1B]/75 p-4 backdrop-blur-sm">
      <div className="surface-porcelain w-full max-w-lg overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-[#DFD2C1] px-5 py-4 dark:border-[#42352F]">
          <div className="flex items-center gap-2.5">
            <Camera className="h-5 w-5 text-[#846128] dark:text-[#D8B77C]" />
            <h3 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
              Camera Capture
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-[#42352F] transition hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]"
            aria-label="Close camera"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {error ? (
            <div className="surface-blush rounded-2xl border p-5 text-center">
              <p className="text-sm">{error}</p>
              <label className="btn-champagne mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium">
                <Camera className="h-4 w-4" />
                <span>Use Device Camera / Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const dataUrl = String(reader.result || '');
                      const base64Data = dataUrl.split(',')[1] || '';
                      onCapture({
                        id: `cam_${Date.now()}`,
                        name: file.name,
                        mimeType: file.type || 'image/jpeg',
                        sizeBytes: file.size,
                        kind: 'image',
                        base64Data,
                        previewUrl: dataUrl,
                      });
                      onClose();
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-2xl border border-[#42352F] bg-[#191414]">
              <video
                ref={videoRef}
                playsInline
                muted
                className="aspect-video w-full object-cover"
              />
              {!ready && (
                <div className="absolute inset-0 flex items-center justify-center bg-[#211B1B]/80 text-xs text-[#F3E9DC]">
                  Initializing camera...
                </div>
              )}
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() =>
                setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
              }
              className="inline-flex items-center gap-2 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-4 py-2.5 text-sm font-medium text-[#211B1B] transition hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
            >
              <RefreshCw className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
              <span>Flip Camera</span>
            </button>
            <button
              type="button"
              disabled={!ready}
              onClick={handleSnap}
              className="btn-champagne inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />
              <span>Capture Photo</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
