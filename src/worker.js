export default {
    async fetch(request, env) {
        // 0. Redirect /live-transcript (no trailing slash) to /live-transcript/
        const url = new URL(request.url);
        if (url.pathname === "/live-transcript") {
            url.pathname = "/live-transcript/";
            return Response.redirect(url.toString(), 301);
        }

        // 1. Attempt to fetch the requested asset
        const response = await env.ASSETS.fetch(request);

        // 2. Handle 404s
        if (response.status === 404) {
            const url = new URL(request.url);

            // Check if the URL path ends with a file extension (e.g., .css, .js, .png)
            const hasFileExtension = url.pathname.match(/\.[a-z0-9]+$/i);

            if (hasFileExtension) {
                // It's a missing static asset. During a deploy that can be a new file that hasn't reached this
                // location yet, so browsers must not keep the 404 for a year like the files in dist/_headers.
                return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
            }

            // It's a navigation route (no extension). Fallback to the SPA's root.
            url.pathname = "/live-transcript/";
            return env.ASSETS.fetch(new Request(url, request));
        }

        // 3. Return the successfully found asset
        return response;
    },
};
