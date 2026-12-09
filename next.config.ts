import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Private ticket credentials are URL path segments. Next dev otherwise logs
  // incoming paths verbatim; hosting access-log redaction still needs review.
  logging: { incomingRequests: { ignore: [/\/api\/tickets\//] } },
};
export default nextConfig;
