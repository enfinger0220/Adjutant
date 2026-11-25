import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClerkProvider, useAuth } from "@clerk/react";
import { dark } from "@clerk/ui/themes";
import { setTokenGetter } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { usePrefs } from "@/lib/store";

interface ClerkConfig { enabled: boolean; publishable_key: string; proxy_url: string }

// Installs the Clerk session token into the typed fetch layer; clears cached data on account switch.
function AuthBridge({ children }: { children: React.ReactNode }) {
  const { getToken, isSignedIn, userId } = useAuth();
  useEffect(() => {
    setTokenGetter(isSignedIn ? () => getToken() : null);
    queryClient.invalidateQueries();
  }, [isSignedIn, userId, getToken]);
  return <>{children}</>;
}

export default function ClerkAuthProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const prefs = usePrefs();
  const [config, setConfig] = useState<ClerkConfig | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async (attempt = 0) => {
      try {
        const cfg = (await (await fetch(`/api/clerk/config`)).json()) as ClerkConfig;
        if (cfg.enabled) { if (!cancelled) setConfig(cfg); return; }
      } catch { /* retry */ }
      if (cancelled) return;
      if (attempt >= 20) { setUnavailable(true); return; }
      setTimeout(() => load(attempt + 1), 1500);
    };
    load();
    return () => { cancelled = true; };
  }, []);

  if (unavailable) return <p style={{ padding: 24 }}>Sign-in is unavailable right now. Refresh the page to try again.</p>;
  if (!config) return null;
  const isDark = prefs.theme !== "light";
  return (
    <ClerkProvider
      publishableKey={config.publishable_key}
      proxyUrl={config.proxy_url || undefined}
      appearance={{
        ...(isDark ? { theme: dark, captcha: { theme: "dark" as const } } : {}),
        variables: { colorPrimary: "#C9A44C", colorPrimaryForeground: "#101827", fontFamily: "'IBM Plex Sans', sans-serif", borderRadius: "0.375rem" },
      }}
      routerPush={(to: string) => navigate(to)}
      routerReplace={(to: string) => navigate(to, { replace: true })}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/membership"
      afterSignOutUrl="/"
    >
      <AuthBridge>{children}</AuthBridge>
    </ClerkProvider>
  );
}
