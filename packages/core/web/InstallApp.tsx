/* Puts the site on the home screen. Browsers that can ask do; the rest (iPhone, mostly) get the steps. */
import { useState, useSyncExternalStore } from "react";
import { PiDownloadSimpleBold } from "react-icons/pi";
import { Button, IconButton, Sheet } from "../../ui/src/index.tsx";

interface InstallPrompt extends Event { prompt(): Promise<unknown> }

let ready: InstallPrompt | null = null;
let installed = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

// The browser offers this once, often before React has drawn anything, so it is caught here.
window.addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); ready = event as InstallPrompt; changed(); });
window.addEventListener("appinstalled", () => { ready = null; installed = true; changed(); });

const STEPS = [
  { device: "iPhone or iPad", text: "Open this page in Safari, tap Share, then Add to Home Screen." },
  { device: "Android", text: "Open this page in Chrome, tap the three dots, then Add to Home screen or Install app." },
  { device: "Computer", text: "Open this page in Chrome or Edge and click the install icon at the end of the address bar." },
];

export function InstallApp({ name, compact }: { name: string; compact?: boolean }) {
  const isInstalled = useSyncExternalStore(subscribe, () => installed);
  const [showSteps, setShowSteps] = useState(false);
  if (isInstalled) return null;
  const install = () => {
    if (!ready) return setShowSteps(true);
    const prompt = ready;
    ready = null; // A prompt can be used only once.
    prompt.prompt().catch(() => setShowSteps(true));
  };
  return (
    <>
      {compact ? <IconButton label="Install app" onClick={install}><PiDownloadSimpleBold /></IconButton> : <Button onClick={install}><PiDownloadSimpleBold /> Install app</Button>}
      {showSteps && (
        <Sheet title={`Install ${name}`} onClose={() => setShowSteps(false)} footer={<Button block onClick={() => setShowSteps(false)}>Done</Button>}>
          <div className="stack">{STEPS.map((step) => <div key={step.device}><p className="strong">{step.device}</p><p className="muted">{step.text}</p></div>)}</div>
        </Sheet>
      )}
    </>
  );
}
