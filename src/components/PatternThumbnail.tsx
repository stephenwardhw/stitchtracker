import React, { useEffect, useState } from 'react';
import { FileImage, FileText } from 'lucide-react';
import { PatternSourceType } from '../types/pattern';

interface PatternThumbnailProps {
  name: string;
  sourceType: PatternSourceType;
  thumbnailDataUrl?: string | null;
  className?: string;
  iconClassName?: string;
}

export const PatternThumbnail: React.FC<PatternThumbnailProps> = ({
  name,
  sourceType,
  thumbnailDataUrl,
  className = 'w-10 h-10 rounded-lg',
  iconClassName = 'w-4 h-4',
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [thumbnailDataUrl]);

  const showImage = Boolean(thumbnailDataUrl && !hasError);

  return (
    <span
      className={`relative overflow-hidden shrink-0 inline-flex items-center justify-center border border-slate-200 dark:border-slate-700 bg-gradient-to-br from-slate-100 to-slate-200/70 dark:from-slate-800 dark:to-slate-900 ${className}`}
    >
      {showImage ? (
        <img
          src={thumbnailDataUrl!}
          alt={`${name} thumbnail`}
          referrerPolicy="no-referrer"
          onError={() => setHasError(true)}
          className="w-full h-full object-cover"
        />
      ) : sourceType === 'pdf' ? (
        <FileText
          className={`text-[#0F5C6E] dark:text-sky-400 ${iconClassName}`}
          aria-hidden="true"
        />
      ) : (
        <FileImage
          className={`text-amber-600 dark:text-amber-400 ${iconClassName}`}
          aria-hidden="true"
        />
      )}
    </span>
  );
};
