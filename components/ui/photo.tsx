import type { ReactElement } from "react";

/**
 * A photo (DEC-068): one plain image element, a file in public/photos/ with its alternative text from the catalog; Next's image
 * service is not used. `wide` is 16:9 and `classic` is 3:2; it fills its column's width, crops to the shape and has the 8px
 * radius. A browser that cannot show AVIF shows the alternative text where the photo is, and the page is otherwise unaffected.
 */
export function Photo({ src, alt, shape }: { src: string; alt: string; shape: "wide" | "classic" }): ReactElement {
  return <img src={src} alt={alt} className={`w-full rounded-md object-cover ${shape === "wide" ? "aspect-video" : "aspect-3/2"}`} />;
}
