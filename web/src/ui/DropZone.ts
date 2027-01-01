// Hooks file-drop and click-to-pick onto a DOM element. The host owns the
// rendering and just receives the picked or dropped File objects.

export type DropZoneOptions = {
  onFiles: (files: File[]) => void;
};

export function attachDropZone(el: HTMLElement, opts: DropZoneOptions): () => void {
  const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;

  const onClick = () => input.click();
  const onChange = () => {
    // Copy before clearing: resetting value empties the live FileList.
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length) opts.onFiles(files);
  };
  const onDragOver = (e: DragEvent) => {
    e.preventDefault();
    el.classList.add("is-hover");
  };
  const onDragLeave = () => el.classList.remove("is-hover");
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    el.classList.remove("is-hover");
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) opts.onFiles(files);
  };

  el.addEventListener("click", onClick);
  input.addEventListener("change", onChange);
  el.addEventListener("dragover", onDragOver);
  el.addEventListener("dragleave", onDragLeave);
  el.addEventListener("drop", onDrop);

  return () => {
    el.removeEventListener("click", onClick);
    input.removeEventListener("change", onChange);
    el.removeEventListener("dragover", onDragOver);
    el.removeEventListener("dragleave", onDragLeave);
    el.removeEventListener("drop", onDrop);
  };
}
