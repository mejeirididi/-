import { useState } from 'react';
import { Sparkles } from 'lucide-react';

interface SpaceImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function SpaceImage({ src, alt, className = '', fallbackLabel }: SpaceImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[radial-gradient(circle_at_30%_25%,rgba(139,92,246,0.38),rgba(17,13,32,0.95)_70%)] text-violet-200/80 p-6 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Sparkles className="w-6 h-6 text-violet-300 mb-2" />
        <span className="text-xs text-center text-violet-200/75">{fallbackLabel || alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
