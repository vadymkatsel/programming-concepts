import type { SVGProps } from 'react';
import { cn } from '@/shared/lib/cn';

interface BrandLogoProps extends SVGProps<SVGSVGElement> {
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_MAP = {
  sm: { width: 34, height: 21 },
  md: { width: 46, height: 29 },
  lg: { width: 55, height: 34 },
} as const;

export function BrandLogo({ size = 'md', className, ...props }: BrandLogoProps) {
  const { width, height } = SIZE_MAP[size];

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 61 38"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn('shrink-0 transition-transform duration-200', className)}
      {...props}
    >
      <path
        d="M0 38V0H13.7028V4.18931H5.03282V33.8107H13.7028V38H0Z"
        fill="var(--accent-color)"
      />
      <path
        d="M23.1693 26.0668L35.7302 19.4232V19.0846L23.1693 12.441V6.60134L41.3551 16.3341V22.1737L23.1693 31.9065V26.0668Z"
        fill="var(--accent-color)"
      />
      <path
        d="M61 0V38H47.2972V33.8107H55.9672V4.18931H47.2972V0H61Z"
        fill="var(--accent-color)"
      />
    </svg>
  );
}
