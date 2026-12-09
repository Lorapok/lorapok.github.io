import type { ImgHTMLAttributes } from 'react';
import { responsiveImageProps } from '../lib/responsiveImage';

export default function OptimizedImage({ src = '', sizes = '100vw', loading = 'lazy', decoding = 'async', ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  return <img {...responsiveImageProps(src, sizes)} loading={loading} decoding={decoding} {...props} />;
}
