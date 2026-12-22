import { useEffect, useRef } from "react";
import { useConfig } from "./context.tsx";
import { loadScript } from "./externalScript.ts";

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
interface TurnstileApi { render(node: HTMLElement, options: { sitekey: string; callback: (token: string) => void; "expired-callback": () => void }): string; remove(id: string): void }
declare global { interface Window { turnstile?: TurnstileApi } }

/** Cloudflare's bot check. Shows nothing until a site key is configured. */
export function Turnstile({ onToken }: { onToken: (token: string | undefined) => void }) {
  const { turnstileSiteKey } = useConfig();
  const box = useRef<HTMLDivElement>(null);
  const handler = useRef(onToken);
  handler.current = onToken;
  useEffect(() => {
    if (!turnstileSiteKey) return;
    let widget: string | undefined;
    let active = true;
    loadScript(SCRIPT).then(() => {
      if (active && box.current) widget = window.turnstile?.render(box.current, { sitekey: turnstileSiteKey, callback: (token) => handler.current(token), "expired-callback": () => handler.current(undefined) });
    }).catch(() => undefined);
    return () => { active = false; if (widget) window.turnstile?.remove(widget); };
  }, [turnstileSiteKey]);
  return turnstileSiteKey ? <div ref={box} /> : null;
}
