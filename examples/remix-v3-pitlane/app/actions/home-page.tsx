import { Document } from "./document.tsx"
import { galleryHrefs, Gallery } from "./gallery.tsx"
import { LazyStar } from "./public/lazy-star.tsx"
import { plusHref, PlusButton, starHref } from "./public/plus-button.tsx"

export function HomePage() {
  return () => (
    <Document current="home" hrefs={[...galleryHrefs, plusHref, starHref]}>
      <main class="gallery">
        <Gallery />
        <LazyStar />
        <section class="panel star-demo" aria-labelledby="star-demo">
          <h2 id="star-demo">Color playground</h2>
          <p>Add a star, then select it to remove it.</p>
          <PlusButton />
        </section>
      </main>
    </Document>
  )
}
