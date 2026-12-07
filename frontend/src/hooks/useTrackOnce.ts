import { useEffect, useRef } from "react";
import { useShop } from "@/context/ShopContext";

/** Fire an analytics event exactly once per mount, as soon as params and config are ready. */
export function useTrackOnce(name: string, params: Record<string, unknown> | null) {
  const { track, config } = useShop();
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current || !params || !config?.configured) return;
    fired.current = true;
    track(name, params);
  }, [name, params, config, track]);
}

export { idr } from "@/lib/products";
