import { toRemix } from "@sdxc/markdown/remix"
import { createSeo } from "@sdxc/seo"
import { createController } from "remix/router"

import { agentIndex, fullDocs, pages, repository } from "../content.ts"
import { routes } from "../routes.ts"
import { Document, siteName } from "./document.tsx"

export const controller = createController(routes, {
  actions: {
    llm() {
      return new Response(agentIndex, {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    },

    llmFull() {
      return new Response(fullDocs, {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    },

    doc(context) {
      let url = new URL(context.request.url)

      let doc = pages.find(
        (page) => page.path === url.pathname || page.markdownPath === url.pathname,
      )

      if (!doc) {
        return context.render(
          <Document>
            <main className="missing-page">
              <h1>Page not found</h1>
              <a href="/">Back to the docs</a>
            </main>
          </Document>,
          { status: 404 },
        )
      }

      if (url.pathname === doc.markdownPath) {
        return new Response(doc.source, {
          headers: { "Content-Type": "text/markdown; charset=utf-8" },
        })
      }

      let seo = createSeo({
        baseUrl: import.meta.env.VITE_DOCS_ORIGIN || url.origin,
        siteName,
        defaultDescription: doc.summary,
        twitter: { card: "summary" },
      })

      let pageSeo = {
        title: `${doc.title} · ${siteName}`,
        description: doc.summary,
        canonical: seo.canonical(doc.path),
        site: seo.site,
        schema: seo.schema.webPage({
          name: doc.title,
          description: doc.summary,
          url: doc.path,
          inLanguage: "en",
        }),
      }

      let outline = (
        <ul className="outline-links">
          {doc.headings.map(({ id, text }) => (
            <li key={id}>
              <a href={`#${id}`}>{text}</a>
            </li>
          ))}
        </ul>
      )

      return context.render(
        <Document page={{ seo: pageSeo, markdownPath: doc.markdownPath }}>
          <a className="skip-link" href="#content">
            Skip to content
          </a>
          <header className="topbar">
            <div className="masthead">
              <a className="wordmark" href="/">
                {siteName}
              </a>
              <nav className="chapters" aria-label="Documentation">
                {pages.map((item) => (
                  <a
                    key={item.path}
                    href={item.path}
                    aria-current={item.path === doc.path ? "page" : undefined}
                  >
                    {item.title}
                  </a>
                ))}
              </nav>
              <a className="repo-link" href={repository}>
                GitHub
              </a>
            </div>
          </header>
          <div className="layout">
            {doc.headings.length > 0 ? (
              <details className="mobile-outline">
                <summary>On this page</summary>
                <nav aria-label="On this page">{outline}</nav>
              </details>
            ) : null}
            <main id="content" tabIndex={-1}>
              <article className={doc.path === "/" ? "quickstart" : undefined}>
                {toRemix(doc.document, { unstyled: true })}
              </article>
            </main>
            <aside className="margin">
              {doc.headings.length > 0 ? (
                <nav className="outline" aria-label="On this page">
                  <p>On this page</p>
                  {outline}
                </nav>
              ) : null}
              <nav className="agent-links" aria-label="Machine-readable documentation">
                <a href={doc.markdownPath}>View Markdown</a>
                <a href="/llms.txt">Agent index</a>
              </nav>
            </aside>
          </div>
        </Document>,
        {
          headers: {
            Link: `<${doc.markdownPath}>; rel="alternate"; type="text/markdown", </llms.txt>; rel="describedby"`,
          },
        },
      )
    },
  },
})
