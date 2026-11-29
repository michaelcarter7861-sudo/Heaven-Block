/**
 * Portal build configuration.
 *
 * `VITE_PORTAL` is injected by the portal build scripts:
 *   npm run build:crazy  -> VITE_PORTAL=crazy  (dist-crazy)
 *   npm run build:yandex -> VITE_PORTAL=yandex (dist-yandex)
 * Android, Cloudflare Pages and every other build leave it undefined, so the
 * native/desktop behaviour is completely untouched.
 */

export type PortalId = 'crazy' | 'yandex';

interface VitePortalEnv {
  DEV?: boolean;
  VITE_PORTAL?: string;
  VITE_ADS_TEST_MODE?: string;
}

const viteEnv: VitePortalEnv =
  ((import.meta as unknown as { env?: VitePortalEnv }).env ?? {}) as VitePortalEnv;

function normalizePortal(value: string | undefined): PortalId | undefined {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (raw === 'crazy' || raw === 'crazygames') return 'crazy';
  if (raw === 'yandex' || raw === 'yandexgames') return 'yandex';
  return undefined;
}

/** The active HTML5 portal build target, or undefined for web/Android builds. */
export const PORTAL: PortalId | undefined = normalizePortal(viteEnv.VITE_PORTAL);

/** True inside a CrazyGames / Yandex Games portal bundle. */
export const IS_PORTAL_BUILD = PORTAL !== undefined;

/** Portal builds must never expose dev-only controls. */
export const PORTAL_SHOW_DEV_CONTROLS = !IS_PORTAL_BUILD;

/**
 * Portal builds hide external outbound links (stores, socials, policy pages):
 * both CrazyGames and Yandex reject them in review.
 */
export const PORTAL_HIDE_EXTERNAL_LINKS = IS_PORTAL_BUILD;

export const IS_DEV_BUILD = Boolean(viteEnv.DEV);

/**
 * The lone build-time branch that keeps native ad SDKs out of portal bundles.
 * Rollup folds this to `false` for portal builds (dead-code elimination deletes
 * every Capacitor/AdMob/Unity/Start.io import behind it), while web and Android
 * builds keep `true`.
 */
export const NATIVE_AD_BUILD = !IS_PORTAL_BUILD;

/**
 * True only inside the native Android/iOS Capacitor shell.
 *
 * Probed from the global the Capacitor runtime injects (`window.Capacitor`)
 * before the app bundle runs, so this file never imports the Capacitor package
 * and portal bundles stay free of it.
 */
export const IS_NATIVE = (() => {
  try {
    const cap = (
      globalThis as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }
    ).Capacitor;
    return Boolean(cap?.isNativePlatform?.());
  } catch {
    return false;
  }
})();
