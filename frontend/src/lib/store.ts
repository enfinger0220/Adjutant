import { useSyncExternalStore } from "react";
import { useAuth } from "@clerk/react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "./api";
import type { DocumentIn, Me, Membership, Profile } from "./types";

// ---------- display preferences (local only) ----------
export interface Prefs { theme: "dark" | "light" | "hc"; textSize: "md" | "lg" | "xl"; reducedMotion: boolean; mode: "beginner" | "expert" }
const PREF_KEY = "adjutant.prefs";
const DEFAULT_PREFS: Prefs = { theme: "dark", textSize: "md", reducedMotion: false, mode: "beginner" };
let prefs: Prefs = { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREF_KEY) || "{}") };
const listeners = new Set<() => void>();

export function applyPrefs() {
  const h = document.documentElement;
  h.classList.toggle("dark", prefs.theme !== "light");
  h.classList.toggle("hc", prefs.theme === "hc");
  h.classList.toggle("reduce-motion", prefs.reducedMotion);
  h.style.fontSize = { md: "16px", lg: "18px", xl: "20px" }[prefs.textSize];
}
export function setPrefs(p: Partial<Prefs>) {
  prefs = { ...prefs, ...p };
  localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  applyPrefs();
  listeners.forEach((l) => l());
}
export function usePrefs(): Prefs {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => prefs);
}

// ---------- local working draft (guest preview / unsaved work) ----------
const DRAFT_KEY = "adjutant.draft";
export const loadDraft = (): DocumentIn | null => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); } catch { return null; } };
export const saveDraft = (d: DocumentIn) => localStorage.setItem(DRAFT_KEY, JSON.stringify(d));

// ---------- account / membership ----------
export function useAccess() {
  const { isSignedIn, isLoaded } = useAuth();
  const me = useQuery({ queryKey: ["me"], queryFn: () => apiGet<Me>("/me"), enabled: !!isSignedIn, retry: 1 });
  return {
    loaded: isLoaded && (!isSignedIn || !me.isLoading),
    signedIn: !!isSignedIn,
    paid: !!me.data?.paid && !me.isError,
    isAdmin: me.data?.role === "admin" && !me.isError,
    me: me.data,
  };
}
export function useMembership(enabled: boolean) {
  return useQuery({ queryKey: ["membership"], queryFn: () => apiGet<Membership>("/billing/membership"), enabled, retry: 1 });
}
export function useProfile(enabled: boolean) {
  return useQuery({ queryKey: ["profile"], queryFn: () => apiGet<Profile>("/me/profile"), enabled, retry: 1 });
}
