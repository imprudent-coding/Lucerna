import { useRef, type ReactNode } from "react";
import { Button } from "../../components/buttons.tsx";
import { ACCEPTED_IMAGES } from "./image-file.ts";

/** Asks the system for an image, or for more than one with `isMultiple`. */
export function FileButton({
  onFile,
  isMultiple = false,
  kind = "primary",
  children,
}: {
  /** Called for each file. */
  onFile: (file: File) => void;
  isMultiple?: boolean;
  kind?: "primary" | "secondary";
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button kind={kind} onClick={() => input.current?.click()}>
        {children}
      </Button>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_IMAGES}
        multiple={isMultiple}
        hidden
        onChange={({ target }) => {
          const files = [...(target.files ?? [])];
          // So that the same file can be chosen again.
          target.value = "";
          files.forEach(onFile);
        }}
      />
    </>
  );
}
