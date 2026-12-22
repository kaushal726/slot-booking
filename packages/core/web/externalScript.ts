const loading = new Map<string, Promise<void>>();

/** Adds a third-party script once. Only addresses allowed by the Content-Security-Policy will run. */
export function loadScript(src: string): Promise<void> {
  const existing = loading.get(src);
  if (existing) return existing;
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => { loading.delete(src); script.remove(); reject(new Error("Script failed to load")); };
    document.head.appendChild(script);
  });
  loading.set(src, promise);
  return promise;
}
