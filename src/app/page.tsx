import { isAccessTokenConfigured } from "@/lib/access-guard";
import { hasBeatApiKey } from "@/lib/beatapi-client";
import { StudioShell } from "@/components/StudioShell";

export const dynamic = "force-dynamic";

export default function HomePage() {
  // Never expose BEATAPI_API_KEY or OPEN_VIDEO_ADS_ACCESS_TOKEN to the browser — pass only boolean flags.
  const serverMode = hasBeatApiKey() ? "live" : "demo";
  const accessTokenRequired = serverMode === "live" && isAccessTokenConfigured();
  return (
    <StudioShell
      initialMode={serverMode}
      initialAccessTokenRequired={accessTokenRequired}
    />
  );
}
