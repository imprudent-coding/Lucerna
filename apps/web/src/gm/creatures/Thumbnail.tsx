import { useEffect, useRef, useState } from "react";
import { toInitials } from "../../rendering/initials.ts";
import { useGm } from "../gm-context.ts";

/** A picture as on its token, or the initials of the name. What is beside it says whose it is. */
export function Thumbnail({
  imageId,
  name,
  kind,
}: {
  imageId: string | undefined;
  name: string;
  kind: "character" | "monster";
}) {
  const { imageSource } = useGm();
  const source = imageId === undefined ? undefined : imageSource(imageId);
  return (
    <span className="thumbnail" data-kind={kind} aria-hidden="true">
      {toInitials(name)}
      {source !== undefined && <Picture key={imageId} source={source} />}
    </span>
  );
}

/** Over the initials of its parent, which stay if it cannot be loaded. */
export function Picture({ source }: { source: string | Blob }) {
  const image = useRef<HTMLImageElement>(null);
  const [hasFailed, setHasFailed] = useState(false);
  useEffect(() => {
    if (typeof source === "string" || !image.current) return;
    const address = URL.createObjectURL(source);
    image.current.src = address;
    return () => URL.revokeObjectURL(address);
  }, [source]);
  if (hasFailed) return null;
  return (
    <img
      ref={image}
      src={typeof source === "string" ? source : undefined}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setHasFailed(true)}
    />
  );
}
