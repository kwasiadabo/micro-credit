import { useQuery } from '@tanstack/react-query';
import { BRAND } from '@mc/shared';
import { api } from './api.js';

/** Company name + logo for the app chrome and sign-in page (public endpoint; works signed out). */
export function useBranding() {
  const { data } = useQuery({ queryKey: ['branding'], queryFn: () => api.get('/branding'), staleTime: 5 * 60_000 });
  return {
    companyName: data?.companyName ?? BRAND.name,
    hasCustomLogo: !!data?.hasCustomLogo,
    // Uploaded logo, or the built-in FTG emblem; versioned so a new upload shows immediately.
    logoUrl: data?.hasCustomLogo ? `/api/v1/branding/logo?v=${data.logoVersion}` : '/brand/ftg-emblem.png',
  };
}
