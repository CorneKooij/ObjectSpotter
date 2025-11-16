export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

export const APP_TITLE = import.meta.env.VITE_APP_TITLE || "App";

export const APP_LOGO = "https://placehold.co/128x128/E1E7EF/1F2937?text=App";

export const BUILT_IN_FORGE_API_URL = import.meta.env.VITE_FRONTEND_FORGE_API_URL || "";

export const FRONTEND_FORGE_API_KEY = import.meta.env.VITE_FRONTEND_FORGE_API_KEY || "";

// Generate login URL at runtime so redirect URI reflects the current origin.
// Note: VITE_FRONTEND_FORGE_API_URL and VITE_FRONTEND_FORGE_API_KEY are provided by the platform for S3 storage access.
export const getLoginUrl = () => {
  const oauthPortalUrl = import.meta.env.VITE_OAUTH_PORTAL_URL;
  const appId = import.meta.env.VITE_APP_ID;
  const redirectUri = `${window.location.origin}/api/oauth/callback`;
  const state = btoa(redirectUri);

  const url = new URL(`${oauthPortalUrl}/app-auth`);
  url.searchParams.set("appId", appId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("type", "signIn");

  return url.toString();
};
