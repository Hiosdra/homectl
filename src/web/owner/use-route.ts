import { useEffect, useState } from "react";
import { type Route, parseRoute } from "./route";

export function useRoute(): [Route, (hash: string) => void] {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(location.hash));
      window.scrollTo({ top: 0, behavior: "instant" });
    };
    addEventListener("hashchange", onChange);
    return () => removeEventListener("hashchange", onChange);
  }, []);
  return [route, (hash) => (location.hash = hash)];
}
