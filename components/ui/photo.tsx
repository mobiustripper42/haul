import type { ReactElement } from "react";

/** What importing a photo file gives a page: its address, and its width and height in pixels, read from the file by the build. */
export type PhotoFile = { src: string; width: number; height: number };

/**
 * A photo (DEC-068): one plain image element for a file in public/photos/ that the page imports, with its alternative text
 * from the catalog; Next's image service is not used. The photo is shown whole, at the file's own proportions, whatever they
 * are: it fills its column's width, its height follows, and nothing crops it. The file's width and height go on the element,
 * so the browser holds the photo's space before the file arrives and the text under it does not move. It has the 8px radius.
 * A browser that cannot show AVIF shows the alternative text where the photo is, and the page is otherwise unaffected.
 */
export function Photo({ file, alt }: { file: PhotoFile; alt: string }): ReactElement {
  return <img src={file.src} alt={alt} width={file.width} height={file.height} className="h-auto w-full rounded-md" />;
}
