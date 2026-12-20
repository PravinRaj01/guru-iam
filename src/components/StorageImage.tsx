import { useState } from "react";

// The images that used to live in the old storage buckets are served from
// public/logos/ and public/illustrations/.
interface StorageImageProps {
  bucket: 'logos' | 'illustrations';
  path: string;
  alt: string;
  className?: string;
  fallback?: React.ReactNode;
}

const StorageImage = ({ bucket, path, alt, className, fallback }: StorageImageProps) => {
  const [error, setError] = useState(false);

  if (error) {
    return fallback ? <>{fallback}</> : null;
  }

  return (
    <img
      src={`/${bucket}/${path}`}
      alt={alt}
      className={className}
      decoding="async"
      onError={() => setError(true)}
    />
  );
};

export default StorageImage;
