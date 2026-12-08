import { SpotMyPicApiClient } from '@spotmypic/sdk';

const ACCESS_KEY = 'smp_access_token';
const REFRESH_KEY = 'smp_refresh_token';

export const tokenStorage = {
  getAccessToken(): string | null {
    return window.sessionStorage.getItem(ACCESS_KEY);
  },
  getRefreshToken(): string | null {
    return window.localStorage.getItem(REFRESH_KEY);
  },
  setTokens(accessToken: string, refreshToken: string): void {
    window.sessionStorage.setItem(ACCESS_KEY, accessToken);
    window.localStorage.setItem(REFRESH_KEY, refreshToken);
  },
  clear(): void {
    window.sessionStorage.removeItem(ACCESS_KEY);
    window.localStorage.removeItem(REFRESH_KEY);
  },
};

export const apiClient = new SpotMyPicApiClient({
  baseUrl: import.meta.env.VITE_API_BASE_URL || '',
  getAccessToken: () => tokenStorage.getAccessToken(),
});
