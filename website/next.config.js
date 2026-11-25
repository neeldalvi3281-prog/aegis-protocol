/** @type {import('next').NextConfig} */
const nextConfig = {
  // ponytail: strict type check stays on; only relax if a toolchain issue blocks the demo build
  async redirects() {
    // The root page is a static prerender that calls redirect(); on Vercel that
    // ships without a Location header, so "/" shows the error page. Handle it
    // at the routing layer instead so a hard load gets a real 307.
    return [{ source: "/", destination: "/heatmap", permanent: false }];
  },
};
module.exports = nextConfig;
