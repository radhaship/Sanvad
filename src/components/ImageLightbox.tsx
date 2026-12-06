import React, { useEffect, useState } from 'react';
import { Download, EyeOff, X, ZoomIn, ZoomOut } from 'lucide-react';

interface ImageLightboxProps {
  imageUrl: string;
  caption?: string;
  viewOnce?: boolean;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  imageUrl,
  caption,
  viewOnce = false,
  onClose,
}) => {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setZoomed(false);
  }, [imageUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/95 backdrop-blur-md flex flex-col select-none animate-fade-in"
      onClick={onClose}
      onContextMenu={(e) => {
        if (viewOnce) e.preventDefault();
      }}
    >
      <div
        className="px-4 py-3 flex items-center justify-between text-white shrink-0 border-b border-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex items-center gap-2 max-w-[70%]">
          {viewOnce && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-500/20 border border-teal-400/40 text-teal-300 text-[11px] font-semibold shrink-0">
              <EyeOff className="w-3 h-3" />
              <span>View once</span>
            </span>
          )}
          <p className="text-sm font-semibold truncate">
            {caption || (viewOnce ? 'Closes after viewing' : 'Full Photo')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
            title={zoomed ? 'Zoom out' : 'Zoom in'}
            aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
          >
            {zoomed ? <ZoomOut className="w-5 h-5" /> : <ZoomIn className="w-5 h-5" />}
          </button>
          {!viewOnce && (
            <a
              href={imageUrl}
              download={`sanvad-photo-${Date.now()}.jpg`}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 transition-colors"
              title="Download photo"
              aria-label="Download photo"
            >
              <Download className="w-5 h-5" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
            aria-label="Close photo"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div
        className={`flex-1 flex items-center justify-center p-3 sm:p-6 ${
          zoomed ? 'overflow-auto' : 'overflow-hidden'
        }`}
      >
        <img
          src={imageUrl}
          alt={caption || 'Full photo'}
          draggable={!viewOnce}
          onClick={(e) => {
            e.stopPropagation();
            setZoomed((z) => !z);
          }}
          className={`transition-transform duration-200 rounded-xl shadow-2xl ${
            zoomed
              ? 'max-w-none max-h-none w-auto h-auto scale-150 sm:scale-175 cursor-zoom-out'
              : 'max-w-[96vw] max-h-[84dvh] w-auto h-auto object-contain cursor-zoom-in'
          }`}
        />
      </div>
    </div>
  );
};
