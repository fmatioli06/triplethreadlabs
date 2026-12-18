// Sitewide Google Analytics 4 tag injection.
// Adds the GA4 snippet to every HTML page response so no individual page
// needs the tag in its markup. API routes and non-HTML responses pass through.
const GA4_MEASUREMENT_ID = "G-MDN9JZTLYR";

const SNIPPET = `<!-- Google Analytics 4 -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '${GA4_MEASUREMENT_ID}');
</script>`;

export async function onRequest(context) {
  const { request, next } = context;
  const url = new URL(request.url);

  // Never touch API routes or non-GET requests.
  if (url.pathname.startsWith("/insiders/api/") || request.method !== "GET") {
    return next();
  }

  const response = await next();
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {
    return response;
  }

  return new HTMLRewriter()
    .on("head", {
      element(element) {
        element.append(SNIPPET, { html: true });
      },
    })
    .transform(response);
}
