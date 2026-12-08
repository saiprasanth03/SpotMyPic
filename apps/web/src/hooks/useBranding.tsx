import React, { createContext, useContext, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_BRANDING } from '@spotmypic/configuration';
import type { PlatformBrandingConfig } from '@spotmypic/shared-types';
import { apiClient } from '../services/api';

const BrandingContext = createContext<PlatformBrandingConfig>(DEFAULT_BRANDING);

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const { data } = useQuery({
    queryKey: ['platform-branding'],
    queryFn: () => apiClient.getBranding(),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const branding = data ?? DEFAULT_BRANDING;

  useEffect(() => {
    document.title = `${branding.platformName} — ${branding.tagline}`;
    document.documentElement.style.setProperty('--brand-primary', branding.primaryColor);
    document.documentElement.style.setProperty('--brand-secondary', branding.secondaryColor);
    document.documentElement.style.setProperty('--brand-accent', branding.accentColor);

    let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = branding.faviconDataUri;
  }, [branding]);

  return <BrandingContext.Provider value={branding}>{children}</BrandingContext.Provider>;
}

export function useBranding(): PlatformBrandingConfig {
  return useContext(BrandingContext);
}
