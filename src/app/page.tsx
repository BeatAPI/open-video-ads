import { hasBeatApiKey } from "@/lib/beatapi-client";
import { StudioShell } from "@/components/StudioShell";

export const dynamic = "force-dynamic";

export default function HomePage() {
  // Never expose BEATAPI_API_KEY to the browser — pass only the boolean mode flag.
  const serverMode = hasBeatApiKey() ? "live" : "demo";
  return <StudioShell initialMode={serverMode} />;
}
